import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import express from 'express';
import request from 'supertest';

process.env.SESSION_KEY = crypto.randomBytes(32).toString('base64');
process.env.FACEBOOK_APP_ID = 'app-id';
process.env.FACEBOOK_APP_SECRET = 'app-secret';

import { FacebookAPIClient } from '../clients/facebookClient';
import { FirestoreDAO } from '../dao/firestore';
import { createFacebookRoutes } from '../routes/facebook';
import { encrypt, readCredential } from '../utils/crypto';
import { FakeFirestore } from './helpers/fakeFirestore';

jest.mock('firebase-admin/firestore', () => require('./helpers/fakeFirestore').firestoreModuleMock);

const SECRET = 'plain-secret';
const EXPIRES = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

let db: FakeFirestore;
let dao: FirestoreDAO;

const stored = (): string =>
  JSON.stringify([...(db as unknown as { docs: Map<string, unknown> }).docs.entries()]);

beforeEach(() => {
  db = new FakeFirestore();
  db.seed('users/u1', { email: 'u1@example.com' });
  dao = new FirestoreDAO(db.asFirestore());
});

afterEach(() => {
  // Whatever a test saved, no credential may be readable in the database
  expect(stored()).not.toContain(SECRET);
  jest.restoreAllMocks();
});

describe('saved credentials are encrypted and still usable', () => {
  test('Threads', async () => {
    await dao.saveThreadsToken('u1', 'a', `${SECRET}-1`, [], EXPIRES);
    expect(await dao.getTokenForRefresh('u1', 'a')).toEqual({ tokenId: 'a', accessToken: `${SECRET}-1` });
    await dao.updateTokenAfterRefresh('u1', 'a', `${SECRET}-2`, EXPIRES);
    expect((await dao.getTokenForRefresh('u1', 'a'))?.accessToken).toBe(`${SECRET}-2`);
  });

  test('Threads refresh replaces an older plain text token', async () => {
    db.seed('users/u1/threadsTokens/a', { accessToken: `${SECRET}-old` });
    expect((await dao.getTokenForRefresh('u1', 'a'))?.accessToken).toBe(`${SECRET}-old`);
    await dao.updateTokenAfterRefresh('u1', 'a', `${SECRET}-new`, EXPIRES);
    expect((await dao.getTokenForRefresh('u1', 'a'))?.accessToken).toBe(`${SECRET}-new`);
  });

  test('Bluesky', async () => {
    const credentials = { appPassword: `${SECRET}-p`, accessJwt: `${SECRET}-a`, refreshJwt: `${SECRET}-r` };
    await dao.saveBlueskyToken('u1', 'a', credentials);
    expect(await dao.getBlueskyToken('u1', 'a')).toEqual(credentials);
    const session = { accessJwt: `${SECRET}-a2`, refreshJwt: `${SECRET}-r2` };
    await dao.updateBlueskySession('u1', 'a', session);
    expect(await dao.getBlueskyToken('u1', 'a')).toEqual({ ...credentials, ...session });
  });

  test('Instagram', async () => {
    db.seed('users/u1/instagramAccounts/a', {});
    await dao.saveInstagramToken('u1', 'a', `${SECRET}-1`, [], EXPIRES);
    expect((await dao.getInstagramToken('u1', 'a'))?.accessToken).toBe(`${SECRET}-1`);
    await dao.updateInstagramToken('u1', 'a', `${SECRET}-2`, EXPIRES);
    expect((await dao.getInstagramToken('u1', 'a'))?.accessToken).toBe(`${SECRET}-2`);
  });

  test('Facebook pages', async () => {
    await dao.addFacebookPage('u1', { pageId: 'p', name: 'Page', accessToken: `${SECRET}-1` });
    expect((await dao.getFacebookPage('u1', 'p'))?.accessToken).toBe(`${SECRET}-1`);
    await dao.updateFacebookPageToken('u1', 'p', `${SECRET}-2`);
    expect((await dao.getUserFacebookPages('u1'))[0].accessToken).toBe(`${SECRET}-2`);
    expect(await dao.getValidFacebookPageToken('u1', 'p')).toBe(`${SECRET}-2`);
  });

  test('Telegram', async () => {
    const id = await dao.addTelegramAccount(
      'u1', { id: 1, username: 'bot' }, { id: '-100', title: 'Channel' }, { botToken: SECRET });
    expect(await dao.getTelegramToken('u1', id)).toBe(SECRET);
  });

  test('Mastodon client secret during login', async () => {
    await dao.saveMastodonOAuthState({
      state: 's', uid: 'u1', redirectUri: 'https://example.com', instance: 'https://mastodon.social',
      clientId: 'id', clientSecret: SECRET, createdAt: new Date(),
    });
    expect((await dao.getMastodonOAuthState('s'))?.clientSecret).toBe(SECRET);
  });

  test('Facebook login route', async () => {
    await dao.saveOAuthState({
      state: 's', codeVerifier: '', uid: 'u1', redirectUri: 'https://example.com', createdAt: new Date(),
    }, 'facebook');
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ access_token: 'short' })));
    const client = FacebookAPIClient.prototype;
    jest.spyOn(client, 'exchangeForLongLivedToken').mockResolvedValue({ accessToken: `${SECRET}-user`, expiresIn: 3600 } as never);
    jest.spyOn(client, 'getMe').mockResolvedValue({ id: 'fb', name: 'User' } as never);
    jest.spyOn(client, 'getGrantedPermissions').mockResolvedValue(['pages_show_list', 'pages_manage_posts']);
    jest.spyOn(client, 'getUserPages').mockResolvedValue([
      { id: 'p', name: 'Page', accessToken: `${SECRET}-page`, category: '', pictureUrl: '' },
    ] as never);

    const app = express().use('/facebook', createFacebookRoutes(dao));
    await request(app).get('/facebook/callback?code=c&state=s').expect(200);

    expect((await dao.getFacebookPage('u1', 'p'))?.accessToken).toBe(`${SECRET}-page`);
    expect((await dao.getFacebookUserToken('u1'))?.accessToken).toBe(`${SECRET}-user`);
  });
});

test('a credential that cannot be decrypted reads as empty', () => {
  const broken = { ...encrypt('x'), tag: Buffer.alloc(16).toString('base64') };
  expect(readCredential(broken)).toBe('');
});

// Without the key these jobs can't read stored credentials or sign unsubscribe links
test.each(['publisher', 'tokenRefresher', 'weeklyWrapup', 'emailSequenceProcessor'])(
  'the %s job is given SESSION_KEY',
  (job: string) => {
    const source: string = fs.readFileSync(path.join(__dirname, `../scheduler/${job}.ts`), 'utf8');
    expect(source).toMatch(/secrets:\s*\[[^\]]*sessionKey/);
  },
);
