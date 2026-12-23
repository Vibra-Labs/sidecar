# Connecting social networks

Finish the [setup guide](SETUP.md) first. Then set up only the networks you want.

| Network | Developer app needed? | Effort |
| --- | --- | --- |
| [Bluesky](#bluesky) | No | A few minutes |
| [Telegram](#telegram) | No, just a bot | A few minutes |
| [Mastodon](#mastodon) | No, Sidecar registers itself | None |
| [Threads](#threads) | Meta app | Longer |
| [Instagram](#instagram) | Meta app | Longer |
| [Facebook Pages](#facebook-pages) | Meta app | Longer |

`your-site` below means the address of your deployed app, such as `your-project-id.web.app`.

## Bluesky

Nothing to configure on the server. In Bluesky, create an app password under **Settings > Privacy and Security > App Passwords**. Connect in Sidecar with your handle and that app password. Don't use your main password.

## Telegram

Nothing to configure on the server. Each user brings their own bot:

1. Message [@BotFather](https://t.me/BotFather), send `/newbot` and copy the token.
2. Add the bot to your channel as an administrator who can post messages.
3. Connect in Sidecar with the token and the channel's `@username` or numeric ID.

## Mastodon

Nothing to configure by hand. Enter your server, such as `mastodon.social`. Sidecar registers itself with that server the first time and then sends you there to approve access.

## Before you start with Meta

Threads, Instagram and Facebook all need an app from [Meta for Developers](https://developers.facebook.com/apps).

- **Use separate apps.** Sidecar expects separate credentials for each network.
- **Deploy first.** Use your deployed HTTPS address for sign-in. Meta may reject plain `http://localhost` redirect URLs.
- **Start with your own accounts.** Give them a role on the app and you can test before App Review.
- **Other people's accounts need App Review.** Meta requires it when your app uses data you don't own or manage. Allow time for it, and expect to need a privacy policy, data deletion instructions and possibly business verification.

Meta renames its dashboard pages often. If a label here doesn't match, check the linked Meta guide.

## Threads

1. Create a Meta app with the **Access the Threads API** use case.
2. Add these permissions:
   - `threads_basic`
   - `threads_content_publish`
   - `threads_manage_insights`
   - `threads_manage_replies`
   - `threads_keyword_search`
3. In the use case **Settings**, add this redirect URL:

   ```
   https://your-site/api/auth/threads/callback
   ```

4. Add your account as a **Threads Tester** under **App roles > Roles**, then accept the invitation from your Threads account.
5. Copy the **Threads app ID** and **Threads app secret** from the use case settings. They differ from the main Meta app ID and secret.

```bash
firebase functions:secrets:set THREADS_CLIENT_ID
firebase functions:secrets:set THREADS_CLIENT_SECRET
firebase deploy --only functions
```

Meta's guide: [Customize the Threads API use case](https://developers.facebook.com/documentation/development/create-an-app/threads-use-case)

## Instagram

You need a professional account (Business or Creator). A Facebook Page is not required.

1. Create a Meta app with the **Manage messaging and content on Instagram** use case.
2. Choose **API setup with Instagram login**, not Facebook login.
3. Add these permissions:
   - `instagram_business_basic`
   - `instagram_business_content_publish`
4. Under **Set up Instagram business login**, add this redirect URL:

   ```
   https://your-site/auth/instagram/callback
   ```

   It has no `/api`, unlike the others.
5. Add your Instagram account to the app so you can test with it.
6. Copy the **Instagram app ID** and **Instagram app secret**.

```bash
firebase functions:secrets:set INSTAGRAM_APP_ID
firebase functions:secrets:set INSTAGRAM_APP_SECRET
```

Put the same app ID in `.env` as `REACT_APP_INSTAGRAM_APP_ID`, because the browser starts this sign-in. Then rebuild and deploy everything:

```bash
npm run build
firebase deploy
```

Meta's guide: [Customize the Instagram use case](https://developers.facebook.com/documentation/development/create-an-app/instagram-use-case)

## Facebook Pages

Sidecar posts to Pages, not personal profiles.

1. Create a Meta app with the **Manage everything on your Page** use case, and add **Facebook Login for Business**.
2. Add these permissions:
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_manage_posts`
   - `pages_read_user_content`
3. Under **Facebook Login for Business > Settings**, add this redirect URL:

   ```
   https://your-site/api/facebook/callback
   ```

4. Under **Facebook Login for Business > Configurations**, create a configuration. Choose a **User access token**, select Pages as the asset and include the permissions above. Copy its **Configuration ID**.
5. Copy the app ID and secret from **App settings > Basic**.

```bash
firebase functions:secrets:set FACEBOOK_APP_ID
firebase functions:secrets:set FACEBOOK_APP_SECRET
firebase functions:secrets:set FACEBOOK_CONFIG_ID
firebase deploy --only functions
```

Meta's guide: [Create an app for the Pages API](https://developers.facebook.com/documentation/pages-api/create-an-app)

## Adding another network

Each network has a client in [`functions/src/clients`](../functions/src/clients) and routes in [`functions/src/routes`](../functions/src/routes). Telegram is a good one to copy because it has no OAuth step. You also need to add the network to the [publisher](../functions/src/scheduler/publisher.ts) and to the account screens in `src`.
