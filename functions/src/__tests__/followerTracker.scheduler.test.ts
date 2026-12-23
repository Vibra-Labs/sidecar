/**
 * Daily follower tracker: snapshots every account that has a count,
 * skips never-synced accounts, isolates per-account failures, and
 * alerts + rethrows when the account query itself fails.
 */

const mockSaveFollowerSnapshot = jest.fn();
const mockAccountsGet = jest.fn();
const mockSendSlackAlert = jest.fn();

jest.mock('../dao/firestore', () => ({
  FirestoreDAO: jest.fn().mockImplementation(() => ({ saveFollowerSnapshot: mockSaveFollowerSnapshot })),
}));
jest.mock('firebase-admin', () => ({
  firestore: jest.fn(() => ({ collectionGroup: jest.fn(() => ({ get: mockAccountsGet })) })),
}));
jest.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: jest.fn((_config: unknown, handler: () => Promise<void>) => handler),
}));
jest.mock('../services/slackAlerts', () => ({ sendSlackAlert: mockSendSlackAlert }));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import { trackFollowersDaily } from '../scheduler/followerTracker';

const runJob = trackFollowersDaily as unknown as () => Promise<void>;

interface AccountDoc {
  id: string;
  data: () => Record<string, unknown>;
}

function account(id: string, followersCount: number | null | undefined): AccountDoc {
  return { id, data: () => ({ userId: id.split('_')[0], followersCount }) };
}

function accounts(docs: AccountDoc[]): { docs: AccountDoc[]; size: number } {
  return { docs, size: docs.length };
}

describe('trackFollowersDaily', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSaveFollowerSnapshot.mockResolvedValue('snapshot-id');
  });

  it('snapshots accounts with a count (including 0) and skips never-synced ones', async () => {
    mockAccountsGet.mockResolvedValueOnce(accounts([
      account('u1_a1', 100),
      account('u2_a2', undefined),
      account('u3_a3', null),
      account('u4_a4', 0),
    ]));

    await runJob();

    expect(mockSaveFollowerSnapshot.mock.calls).toEqual([
      ['u1_a1', 100],
      ['u4_a4', 0],
    ]);
  });

  it('keeps processing remaining accounts when one snapshot fails', async () => {
    mockAccountsGet.mockResolvedValueOnce(accounts([
      account('u1_a1', 100),
      account('u2_a2', 200),
      account('u3_a3', 300),
    ]));
    mockSaveFollowerSnapshot
      .mockResolvedValueOnce('s1')
      .mockRejectedValueOnce(new Error('Firestore error'))
      .mockResolvedValueOnce('s3');

    await expect(runJob()).resolves.toBeUndefined();

    expect(mockSaveFollowerSnapshot).toHaveBeenLastCalledWith('u3_a3', 300);
    expect(mockSaveFollowerSnapshot).toHaveBeenCalledTimes(3);
    expect(mockSendSlackAlert).not.toHaveBeenCalled();
  });

  it('alerts Slack and rethrows when the account query fails', async () => {
    mockAccountsGet.mockRejectedValueOnce(new Error('Firestore query failed'));

    await expect(runJob()).rejects.toThrow('Firestore query failed');

    expect(mockSendSlackAlert).toHaveBeenCalledWith('SYSTEM_ERROR', expect.objectContaining({
      errorCode: 'FOLLOWER_TRACKER_FATAL',
    }));
    expect(mockSaveFollowerSnapshot).not.toHaveBeenCalled();
  });
});
