/**
 * OAuth PKCE helpers and token encryption (OAuth tokens are stored encrypted at rest).
 */
import { createHash } from 'crypto';
import { generatePKCE, generateState, buildAuthorizationUrl } from '../utils/oauth';
import { encrypt, decrypt, EncryptedData } from '../utils/crypto';

// AES-256-GCM key: exactly 32 bytes
process.env.SESSION_KEY = Buffer.from('12345678901234567890123456789012').toString('base64');

describe('OAuth PKCE', () => {
  test('code challenge is the S256 hash of the verifier', () => {
    const { codeVerifier, codeChallenge } = generatePKCE();

    expect(codeVerifier.length).toBeGreaterThanOrEqual(43); // RFC 7636 minimum
    expect(codeChallenge).toBe(createHash('sha256').update(codeVerifier).digest('base64url'));
  });

  test('state is 256-bit random and unique per call', () => {
    const states = new Set(Array.from({ length: 20 }, () => generateState()));

    expect(states.size).toBe(20);
    expect([...states][0]).toHaveLength(43);
  });

  test('authorization URL carries the PKCE challenge, state and comma-joined scopes', () => {
    const url = new URL(buildAuthorizationUrl({
      clientId: 'client',
      redirectUri: 'https://example.com/callback',
      codeChallenge: 'challenge',
      state: 'state',
      scopes: ['threads_basic', 'threads_content_publish'],
    }));

    expect(url.origin + url.pathname).toBe('https://threads.net/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client',
      redirect_uri: 'https://example.com/callback',
      scope: 'threads_basic,threads_content_publish',
      response_type: 'code',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
      state: 'state',
    });
  });
});

describe('token encryption', () => {
  test('round-trips strings and objects without storing plaintext', () => {
    const token = { accessToken: 'secret-access-token', expires: 3600 };
    const encrypted = encrypt(token);

    expect(JSON.stringify(encrypted)).not.toContain('secret-access-token');
    expect(JSON.parse(decrypt(encrypted))).toEqual(token);
    expect(decrypt(encrypt('plain-token'))).toBe('plain-token');
  });

  test('uses a fresh IV per encryption', () => {
    expect(encrypt('same').iv).not.toBe(encrypt('same').iv);
  });

  test('rejects tampered ciphertext or auth tag', () => {
    const encrypted = encrypt('secret-access-token');
    const flip = (b64: string): string => {
      const bytes = Buffer.from(b64, 'base64');
      bytes[0] ^= 0xff;
      return bytes.toString('base64');
    };
    const tamperedData: EncryptedData = { ...encrypted, data: flip(encrypted.data) };
    const tamperedTag: EncryptedData = { ...encrypted, tag: flip(encrypted.tag) };

    expect(() => decrypt(tamperedData)).toThrow();
    expect(() => decrypt(tamperedTag)).toThrow();
  });

  test('refuses to run in production without SESSION_KEY', () => {
    const saved = { ...process.env };
    delete process.env.SESSION_KEY;
    delete process.env.FUNCTIONS_EMULATOR;
    process.env.NODE_ENV = 'production';
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const freshCrypto: typeof import('../utils/crypto') = require('../utils/crypto');
        expect(() => freshCrypto.encrypt('token')).toThrow(/SESSION_KEY/);
      });
    } finally {
      process.env = saved;
    }
  });
});
