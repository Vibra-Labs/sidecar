# Setup guide

This takes you from a fresh clone to your own running copy. Set up Firebase first, then add only the [social networks](PROVIDERS.md) you want.

## What you need

- Node.js 20
- Java 21, for the Firebase emulators
- The Firebase CLI: `npm install -g firebase-tools`
- A Firebase project on the **Blaze** (pay as you go) plan. Cloud Functions can't be deployed without it.

Wherever you see `your-project-id`, use your Firebase project ID.

## 1. Create the Firebase project

1. Create a project in the [Firebase console](https://console.firebase.google.com).
2. **Authentication:** turn on Google and Email/Password sign-in.
3. **Firestore:** create a database in production mode.
4. **Storage:** create the default bucket.
5. **Project settings > Your apps:** add a web app and keep its config values for step 3.

## 2. Install

```bash
git clone https://github.com/Vibra-Labs/sidecar.git
cd sidecar
npm install
npm --prefix functions install
firebase login
firebase use --add
```

## 3. Add your settings

```bash
cp .env.example .env
cp functions/.env.example functions/.env
cp functions/.secret.local.example functions/.secret.local
```

| File | What goes in it |
| --- | --- |
| `.env` | Web app settings, including the Firebase config from step 1. These are visible in the browser, so never put secrets here. |
| `functions/.env` | Backend settings such as your site's address |
| `functions/.secret.local` | API keys for the local emulator. Git ignores this file. |

`REACT_APP_GOOGLE_CLIENT_ID` is the OAuth web client that Firebase creates when you turn on Google sign-in. Find it in the Google Cloud console under **APIs & Services > Credentials**.

Create the key that encrypts stored credentials and set it as `SESSION_KEY`:

```bash
openssl rand -base64 32
```

Keep this key safe. It encrypts every connected account's credentials, so if you lose or change it, people have to reconnect their accounts.

Leave any secret you don't need as `unset`. The app treats that service as not configured.

## 4. Run it locally

```bash
npm --prefix functions run build
npm run dev:emu
```

- App: http://localhost:3000
- Emulator dashboard: http://localhost:4000

Rebuild the functions after you change backend code. Sign-in uses your real Firebase project even in this mode, while Firestore, Storage and the API run locally. Emulator data is lost when you stop it.

Bluesky and Telegram are the easiest networks to try first, because they need no developer app.

## 5. Add your secrets to Firebase

Every secret must exist before you can deploy. Set the ones you use:

```bash
firebase functions:secrets:set SESSION_KEY
```

Then set the rest to `unset`. Remove any name you have already set from this list first, or it will be overwritten:

```bash
for name in GEMINI_API_KEY OPENAI_API_KEY \
  THREADS_CLIENT_ID THREADS_CLIENT_SECRET \
  INSTAGRAM_APP_ID INSTAGRAM_APP_SECRET \
  FACEBOOK_APP_ID FACEBOOK_APP_SECRET FACEBOOK_CONFIG_ID \
  STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET \
  TEST_STRIPE_SECRET_KEY TEST_STRIPE_WEBHOOK_SECRET \
  SLACK_ALERT_WEBHOOK_URL RESEND_API_KEY; do
  printf unset | firebase functions:secrets:set "$name" --data-file -
done
```

After you change a secret, deploy the functions again so they pick it up.

## 6. Deploy

```bash
npm run build
firebase deploy
```

This publishes the site, API, scheduled jobs, database rules and indexes. Check that it worked:

```bash
curl https://your-project-id.web.app/api/health
```

You should see `"status":"ok"`.

If you add your own domain, update `APP_URL` and `ALLOWED_ORIGINS` in `functions/.env`, and `REACT_APP_HOSTING_ORIGIN` and `REACT_APP_PUBLIC_URL` in `.env`. Add the domain under **Authentication > Settings > Authorized domains**, update your providers' redirect URLs, then build and deploy again.

## 7. Make yourself an admin

Sign in once, then open Firestore in the Firebase console. Find your document in `users` and add a field named `isAdmin` with the boolean value `true`. That opens the admin pages and raises your limit from 1 to 10 accounts per network.

## Optional services

| Service | What it adds | What to set |
| --- | --- | --- |
| [Gemini](https://aistudio.google.com/apikey) | AI writing and analysis. Used first when both AI keys are set. | `GEMINI_API_KEY` |
| [OpenAI](https://platform.openai.com/api-keys) | AI writing and analysis, plus the embeddings used to group similar posts | `OPENAI_API_KEY` |
| [Resend](https://resend.com) | Email. Verify your sending domain first. | `RESEND_API_KEY`, and `EMAIL_FROM` in `functions/.env` |
| [Slack](https://api.slack.com/messaging/webhooks) | Error alerts | `SLACK_ALERT_WEBHOOK_URL` |
| [Stripe](https://dashboard.stripe.com) | Paid plans | See below |

### Stripe

1. Create a product with a monthly and an annual price. Put the price IDs in `functions/.env`.
2. Set `STRIPE_SECRET_KEY`. For test mode, set `TEST_STRIPE_SECRET_KEY`. Local development always uses test mode.
3. Add a webhook endpoint for each mode you use:
   - Live: `https://us-central1-your-project-id.cloudfunctions.net/stripeWebhook`
   - Test: `https://us-central1-your-project-id.cloudfunctions.net/stripewebhooktest`
4. Subscribe it to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `charge.refunded` and `charge.dispute.created`.
5. Save each signing secret as `STRIPE_WEBHOOK_SECRET` or `TEST_STRIPE_WEBHOOK_SECRET`.

## Before you let other people use it

- **Update the dependencies.** This project gets no security updates.
- **Replace our content.** The privacy policy, terms, blog, page metadata, sitemap and social links still describe Sidecar. Search for `sidecar.bz`, `example.com`, `your-` and `Your Company`.
- **Replace the tracking IDs** in `public/index.html` and `src/services/analyticsService.ts`, or remove them.
- **Set a budget alert** in Google Cloud. The publisher runs every 2 minutes, and other jobs run through the day.

## Mobile app

The Expo app in `apps/mobile` has its own [README](../apps/mobile/README.md). Copy its `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to `https://your-project-id.web.app/api` and `EXPO_PUBLIC_WEB_URL` to your site's address. We didn't retest the mobile app for this release.

## Troubleshooting

| Problem | Try this |
| --- | --- |
| The emulator says the functions can't be loaded | Run `npm --prefix functions run build` |
| `Threads client ID not configured`, or similar | That secret is missing or still `unset` |
| `No AI provider is configured` | Set `GEMINI_API_KEY` or `OPENAI_API_KEY` |
| A provider rejects the redirect URL | It must match the one in [PROVIDERS.md](PROVIDERS.md) exactly, including `https` and any trailing slash |
| The browser reports a CORS error | Add your site's address to `ALLOWED_ORIGINS` and deploy the functions |
| Firestore says a query needs an index | Run `firebase deploy --only firestore`, then wait for the index to finish building |
