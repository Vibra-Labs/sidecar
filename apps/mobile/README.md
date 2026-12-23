# Mobile app

An Expo and React Native app for iOS and Android. It uses the same backend as the web app, so follow the [setup guide](../../docs/SETUP.md) first.

```bash
npm install
cp .env.example .env
npm run ios      # or: npm run android
```

The app uses native modules, so run a development build rather than Expo Go. Before you publish it, change the bundle ID and the EAS project ID in `app.json`.

```bash
npm test
```
