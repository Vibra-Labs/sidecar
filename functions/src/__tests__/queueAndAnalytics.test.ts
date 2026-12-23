/**
 * Scheduled publisher: a paused queue never publishes, and a post is only
 * published by the run that claims it (no double publishing).
 * Exercises the real publishScheduledPosts handler in scheduler/publisher.ts.
 */
import { publishScheduledPosts } from '../scheduler/publisher';

interface FakeTx {
  get: jest.Mock;
  update: jest.Mock;
}

interface PublisherDao {
  queryDueScheduledPosts: jest.Mock;
  getUserQueueSettings: jest.Mock;
  runTransaction: jest.Mock;
  getThreadsAccount: jest.Mock;
}

const mockDao: PublisherDao = {
  queryDueScheduledPosts: jest.fn(),
  getUserQueueSettings: jest.fn(),
  runTransaction: jest.fn(),
  getThreadsAccount: jest.fn(),
};

jest.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_options: unknown, handler: () => Promise<void>) => handler,
}));
jest.mock('firebase-functions/params', () => ({ defineSecret: () => ({ value: () => '' }) }));
jest.mock('firebase-admin', () => ({ firestore: () => ({}) }));
jest.mock('../dao/firestore', () => ({ FirestoreDAO: jest.fn(() => mockDao) }));
jest.mock('../clients/threadsClient');
jest.mock('../clients/blueskyClient');
jest.mock('../clients/facebookClient');
jest.mock('../clients/instagramClient');
jest.mock('../clients/mastodonClient');
jest.mock('../services/slackAlerts', () => ({ alertPublishFailed: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../services/notificationService', () => ({ notifyPostFailure: jest.fn().mockResolvedValue(undefined) }));


// onSchedule is mocked to return the raw handler
const runPublisher = publishScheduledPosts as unknown as () => Promise<void>;

interface FakePostDoc {
  ref: { id: string; parent: { parent: { id: string } }; update: jest.Mock };
  data: () => Record<string, unknown>;
}

function duePost(id: string, uid: string): FakePostDoc {
  return {
    ref: { id, parent: { parent: { id: uid } }, update: jest.fn().mockResolvedValue(undefined) },
    data: () => ({ channelType: 'threads', accountId: `${uid}_acc`, content: 'hello', status: 'scheduled' }),
  };
}

/** Runs the claim callback against a stored post with the given status. */
function useStoredStatus(status: string, scheduledFor: Date = new Date(Date.now() - 60_000)): FakeTx {
  const tx: FakeTx = {
    get: jest.fn().mockResolvedValue({ data: () => ({ status, scheduledFor: { toDate: () => scheduledFor } }) }),
    update: jest.fn(),
  };
  mockDao.runTransaction.mockImplementation(async (fn: (t: FakeTx) => Promise<boolean>) => fn(tx));
  return tx;
}

describe('publishScheduledPosts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Account lookup fails so a claimed post stops right after claiming (marked failed)
    mockDao.getThreadsAccount.mockResolvedValue(null);
  });

  it('skips every post of a user whose queue is paused, reading the setting once', async () => {
    mockDao.queryDueScheduledPosts.mockResolvedValue([duePost('p1', 'paused-user'), duePost('p2', 'paused-user'), duePost('p3', 'active-user')]);
    mockDao.getUserQueueSettings.mockImplementation(async (uid: string) => ({ paused: uid === 'paused-user' }));
    useStoredStatus('scheduled');

    await runPublisher();

    expect(mockDao.getUserQueueSettings).toHaveBeenCalledTimes(2);
    expect(mockDao.runTransaction).toHaveBeenCalledTimes(1);
    expect(mockDao.getThreadsAccount).toHaveBeenCalledTimes(1);
    expect(mockDao.getThreadsAccount).toHaveBeenCalledWith('active-user_acc');
  });

  it('claims a due scheduled post by marking it publishing before publishing', async () => {
    const post = duePost('p1', 'u1');
    mockDao.queryDueScheduledPosts.mockResolvedValue([post]);
    mockDao.getUserQueueSettings.mockResolvedValue(null);
    const tx = useStoredStatus('scheduled');

    await runPublisher();

    expect(tx.update).toHaveBeenCalledWith(post.ref, expect.objectContaining({ status: 'publishing' }));
    expect(mockDao.getThreadsAccount).toHaveBeenCalledWith('u1_acc');
    expect(post.ref.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', failureReason: 'ACCOUNT_NOT_FOUND' }));
  });

  it.each([
    ['already being published by another run', 'publishing', new Date(Date.now() - 60_000)],
    ['already published', 'published', new Date(Date.now() - 60_000)],
    ['rescheduled into the future', 'scheduled', new Date(Date.now() + 3_600_000)],
  ])('does not publish a post that is %s', async (_label: string, status: string, scheduledFor: Date) => {
    mockDao.queryDueScheduledPosts.mockResolvedValue([duePost('p1', 'u1')]);
    mockDao.getUserQueueSettings.mockResolvedValue({ paused: false });
    const tx = useStoredStatus(status, scheduledFor);

    await runPublisher();

    expect(tx.update).not.toHaveBeenCalled();
    expect(mockDao.getThreadsAccount).not.toHaveBeenCalled();
  });
});
