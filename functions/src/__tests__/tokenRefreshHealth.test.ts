import { flagExpiredAccounts, buildRefreshAlert, TokenRefreshStats } from '../services/tokenRefreshHealth';
import type { FirestoreDAO } from '../dao/firestore';

interface TokenDoc {
  id: string;
  ref: { parent: { parent: { id: string } | null } };
}

const tokenDoc = (userId: string, accountId: string): TokenDoc => ({
  id: accountId,
  ref: { parent: { parent: { id: userId } } },
});

describe('flagExpiredAccounts', () => {
  test('marks the account behind every already-expired token as needing reauth', async () => {
    const dao = {
      queryExpiringTokens: jest.fn().mockResolvedValue([tokenDoc('u1', 'u1_10'), tokenDoc('u2', 'u2_20')]),
      markAccountNeedsReauth: jest.fn().mockResolvedValue(undefined),
    };

    const flagged = await flagExpiredAccounts(dao as unknown as FirestoreDAO, 'threadsTokens', 'threadsAccounts');

    expect(flagged).toBe(2);
    expect(dao.queryExpiringTokens).toHaveBeenCalledWith('threadsTokens', expect.any(Date), new Date(0));
    expect(dao.markAccountNeedsReauth).toHaveBeenCalledWith('u1', 'threadsAccounts', 'u1_10', expect.stringMatching(/expired/i));
    expect(dao.markAccountNeedsReauth).toHaveBeenCalledWith('u2', 'threadsAccounts', 'u2_20', expect.stringMatching(/expired/i));
  });

  test('keeps going when one account cannot be updated', async () => {
    const dao = {
      queryExpiringTokens: jest.fn().mockResolvedValue([tokenDoc('u1', 'gone'), tokenDoc('u2', 'u2_20')]),
      markAccountNeedsReauth: jest.fn()
        .mockRejectedValueOnce(new Error('NOT_FOUND'))
        .mockResolvedValueOnce(undefined),
    };

    await expect(flagExpiredAccounts(dao as unknown as FirestoreDAO, 'threadsTokens', 'threadsAccounts')).resolves.toBe(1);
  });
});

describe('buildRefreshAlert', () => {
  const stats: TokenRefreshStats = {
    threadsChecked: 0, threadsRefreshed: 0, threadsFailed: 0,
    instagramChecked: 0, instagramRefreshed: 0, instagramFailed: 0,
  };

  test('returns null when everything worked', () => {
    expect(buildRefreshAlert(stats, [], 0)).toBeNull();
  });

  test('reports a failed query so a broken job cannot go unnoticed', () => {
    const alert = buildRefreshAlert(stats, ['Threads: 9 FAILED_PRECONDITION: missing index'], 0);

    expect(alert).toContain('FAILED_PRECONDITION');
  });

  test('reports failed refreshes and newly expired accounts', () => {
    const alert = buildRefreshAlert({ ...stats, threadsFailed: 2, instagramFailed: 1 }, [], 4);

    expect(alert).toContain('3 token refreshes failed');
    expect(alert).toContain('4 accounts');
  });
});
