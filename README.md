# Sidecar

> **Vibra Labs doesn't support this project.** We shared the code as a reference and don't plan to fix bugs or add features. You are welcome to fork it, or to [help maintain it](#maintainers-wanted).
>
> We rebased the original private codebase into this new repo, so the history starts here.

Sidecar was a social media scheduler with analytics and AI writing tools. It published to Threads, Instagram, Facebook, Bluesky, Mastodon and Telegram. It never found an audience, so we stopped working on it and released the code.

**[Read what we learned](LESSONS.md)**

We now work on [Atrium](https://github.com/Vibra-Labs/Atrium), a self-hosted client portal for agencies and freelancers.

![Sidecar home page with engagement stats and upcoming posts](docs/images/dashboard.png)

| Queue | Analytics | New post |
| --- | --- | --- |
| ![Weekly calendar of scheduled posts](docs/images/queue.png) | ![Chart of engagement over 30 days](docs/images/analytics.png) | ![Post editor](docs/images/composer.png) |

*Screenshots use made-up demo data.*

## What might be useful to you

| If you need | Look at |
| --- | --- |
| API clients for each network | [`functions/src/clients`](functions/src/clients) |
| OAuth for Meta's Threads API | [`functions/src/routes/auth.ts`](functions/src/routes/auth.ts) |
| A scheduled publisher | [`functions/src/scheduler/publisher.ts`](functions/src/scheduler/publisher.ts) |
| Token refresh | [`functions/src/scheduler/tokenRefresher.ts`](functions/src/scheduler/tokenRefresher.ts) |
| Encrypting stored credentials | [`functions/src/utils/crypto.ts`](functions/src/utils/crypto.ts) |
| Rate limiting on Firebase | [`functions/src/middleware/rateLimiter.ts`](functions/src/middleware/rateLimiter.ts) |

## Stack

- **Web:** React 18, TypeScript, Mantine
- **Mobile:** Expo and React Native, in `apps/mobile`
- **Backend:** Express on Firebase Functions, Firestore
- **Services:** Stripe, Resend, Gemini and OpenAI

## Setup

1. **[Setup guide](docs/SETUP.md):** run it locally and deploy it to your own Firebase project.
2. **[Connecting social networks](docs/PROVIDERS.md):** set up Threads, Instagram, Facebook, Bluesky, Mastodon and Telegram.

## Tests

```bash
npm run typecheck
CI=true npm test
cd functions && npm test
```

## Maintainers wanted

If you'd like to take Sidecar further, we're happy to add maintainers and collaborators as needed. [Open an issue](https://github.com/Vibra-Labs/sidecar/issues/new) and tell us a bit about yourself and what you'd like to work on.

## Security

We don't provide security updates. Read [what to fix first](docs/SETUP.md#before-you-let-other-people-use-it) before you let other people use it.

## License

Sidecar is open source under the [MIT License](LICENSE). You can use, change, sell and host it, commercially or not. Just keep the copyright notice.
