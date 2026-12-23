/**
 * Welcome email sequence (services/emailSequence + unsubscribe link route).
 * Covers who gets which email when: schedule, unsubscribe, idempotency,
 * day-14 upgrade-prompt suppression, retry limits, and completion tracking.
 */

import * as crypto from 'crypto';
import { Request, Response, Router } from 'express';
import {
  enqueueWelcomeSequence,
  processEmailQueueEntry,
  unsubscribeFromSequence,
  hasCompletedSequence,
  EmailSequenceEntry,
  EmailSequenceDay,
} from '../services/emailSequence';
import { createEmailPreferencesRoutes } from '../routes/emailPreferences';
import { sendTemplatedEmail } from '../services/emailService';
import { FirestoreDAO } from '../dao/firestore';

// ---------------------------------------------------------------------------
// In-memory Firestore fake (just enough for emailSequence)
// ---------------------------------------------------------------------------

type DocData = Record<string, unknown>;
interface Filter {
  field: string;
  value: unknown;
}
interface FakeDocRef {
  path: string;
  get: () => Promise<{ exists: boolean; data: () => DocData | undefined }>;
  set: (data: DocData) => Promise<void>;
  update: (data: DocData) => Promise<void>;
  collection: (name: string) => FakeCollection;
}
interface FakeCollection {
  doc: (id?: string) => FakeDocRef;
  where: (field: string, op: string, value: unknown) => FakeQuery;
}
interface FakeQuery {
  where: (field: string, op: string, value: unknown) => FakeQuery;
  get: () => Promise<{ docs: Array<{ id: string; ref: FakeDocRef; data: () => DocData }>; size: number }>;
}

const mockStore = new Map<string, DocData>();
let mockAutoId = 0;

function mockDocRef(path: string): FakeDocRef {
  return {
    path,
    get: async () => ({ exists: mockStore.has(path), data: () => mockStore.get(path) }),
    set: async (data: DocData) => { mockStore.set(path, { ...data }); },
    update: async (data: DocData) => {
      const existing = mockStore.get(path);
      if (!existing) throw new Error(`NOT_FOUND: ${path}`);
      const next: DocData = { ...existing };
      for (const [key, value] of Object.entries(data)) {
        const union = (value as { arrayUnion?: unknown[] } | null)?.arrayUnion;
        next[key] = union ? [...((existing[key] as unknown[]) ?? []), ...union] : value;
      }
      mockStore.set(path, next);
    },
    collection: (name: string) => mockCollection(`${path}/${name}`),
  };
}

function mockCollection(path: string, filters: Filter[] = []): FakeCollection & FakeQuery {
  return {
    doc: (id?: string) => mockDocRef(`${path}/${id ?? `auto${++mockAutoId}`}`),
    where: (field: string, _op: string, value: unknown) => mockCollection(path, [...filters, { field, value }]),
    get: async () => {
      const docs = [...mockStore.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
        .filter(([, d]) => filters.every((f: Filter) => d[f.field] === f.value))
        .map(([p, d]) => ({ id: p.split('/').pop() as string, ref: mockDocRef(p), data: () => d }));
      return { docs, size: docs.length };
    },
  };
}

const mockDb = {
  collection: (name: string) => mockCollection(name),
  batch: () => {
    const ops: Array<() => Promise<void>> = [];
    return {
      set: (ref: FakeDocRef, data: DocData) => { ops.push(() => ref.set(data)); },
      update: (ref: FakeDocRef, data: DocData) => { ops.push(() => ref.update(data)); },
      commit: async () => { for (const op of ops) await op(); },
    };
  },
};

jest.mock('firebase-admin', () => {
  const firestore = Object.assign(jest.fn(() => mockDb), {
    FieldValue: {
      serverTimestamp: () => 'SERVER_TS',
      arrayUnion: (...values: unknown[]) => ({ arrayUnion: values }),
    },
  });
  return { firestore };
});
jest.mock('../services/emailService', () => ({ sendTemplatedEmail: jest.fn() }));
jest.mock('../middleware/auth', () => ({ requireAuth: jest.fn() }));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const mockSend = sendTemplatedEmail as jest.MockedFunction<typeof sendTemplatedEmail>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

process.env.SESSION_KEY = 'test-session-key';

const USER_ID = 'user-1';
const QUEUE_ID = 'q1';

function seedState(overrides: DocData = {}): void {
  mockStore.set(`emailSequences/${USER_ID}`, {
    userId: USER_ID,
    sequenceType: 'welcome',
    emailsSent: [],
    emailsSkipped: [],
    unsubscribed: false,
    ...overrides,
  });
}

function seedUser(data: DocData): void {
  mockStore.set(`users/${USER_ID}`, data);
}

function queueEntry(day: EmailSequenceDay, retryCount: number = 0): EmailSequenceEntry {
  const entry: EmailSequenceEntry = {
    userId: USER_ID,
    email: 'jane@example.com',
    sequenceType: 'welcome',
    day,
    scheduledFor: new Date(),
    status: 'pending',
    retryCount,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  mockStore.set(`emailQueue/${QUEUE_ID}`, { ...entry });
  return entry;
}

const queued = (): DocData => mockStore.get(`emailQueue/${QUEUE_ID}`) as DocData;
const state = (): DocData => mockStore.get(`emailSequences/${USER_ID}`) as DocData;

beforeEach(() => {
  mockStore.clear();
  mockAutoId = 0;
  mockSend.mockReset();
  mockSend.mockResolvedValue({ success: true });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('enqueueWelcomeSequence', () => {
  it('creates sequence state and one pending 9am email for days 0, 1, 3, 7, 14', async () => {
    const signup = new Date(2024, 0, 1, 15, 30);

    await enqueueWelcomeSequence(USER_ID, 'jane@example.com', 'Jane', signup);

    expect(state()).toMatchObject({ userId: USER_ID, unsubscribed: false, emailsSent: [] });
    const entries = [...mockStore.entries()].filter(([p]) => p.startsWith('emailQueue/')).map(([, d]) => d);
    expect(entries.map((e: DocData) => e.day)).toEqual([0, 1, 3, 7, 14]);
    for (const entry of entries) {
      const scheduled = entry.scheduledFor as Date;
      expect(entry).toMatchObject({ status: 'pending', retryCount: 0, email: 'jane@example.com' });
      expect(scheduled.getHours()).toBe(9);
      expect(scheduled.getDate()).toBe(1 + (entry.day as number));
    }
  });
});

describe('enqueueWelcomeSequence when the trigger fires twice', () => {
  it('never re-subscribes a user who already unsubscribed', async () => {
    seedState({ unsubscribed: true });

    await enqueueWelcomeSequence(USER_ID, 'jane@example.com', 'Jane');

    expect(state().unsubscribed).toBe(true);
    expect([...mockStore.keys()].filter((p: string) => p.startsWith('emailQueue/'))).toEqual([]);
  });
});

describe('processEmailQueueEntry', () => {
  it('sends the day template, marks the queue entry sent and records the day in state', async () => {
    seedState();
    seedUser({ email: 'jane@example.com' });

    const sent = await processEmailQueueEntry(QUEUE_ID, queueEntry(3));

    expect(sent).toBe(true);
    expect(mockSend).toHaveBeenCalledWith('welcomeSequenceDay3', 'jane@example.com', expect.objectContaining({
      userId: USER_ID,
      userName: 'jane', // falls back to email local-part when no displayName
    }));
    expect(queued().status).toBe('sent');
    expect(state().emailsSent).toEqual([3]);
  });

  it.each([
    ['no sequence state exists', (): void => undefined, 1],
    ['the user unsubscribed', (): void => seedState({ unsubscribed: true }), 1],
    ['that day was already sent', (): void => seedState({ emailsSent: [0, 1] }), 1],
    ['day 14 and user has an active subscription', (): void => { seedState(); seedUser({ subscription: { status: 'active' } }); }, 14],
    ['day 14 and user is trialing', (): void => { seedState(); seedUser({ subscription: { status: 'trialing' } }); }, 14],
  ] as Array<[string, () => void, EmailSequenceDay]>)('skips without sending when %s', async (_label, setup, day) => {
    setup();

    const sent = await processEmailQueueEntry(QUEUE_ID, queueEntry(day));

    expect(sent).toBe(false);
    expect(mockSend).not.toHaveBeenCalled();
    expect(queued().status).toBe('skipped');
  });

  it.each(['canceled', 'incomplete', undefined])(
    'sends the day-14 upgrade email to a user with subscription status %p, flagged as free tier',
    async (status: string | undefined) => {
      seedState();
      seedUser({ displayName: 'Jane', subscription: status ? { status } : undefined });

      await processEmailQueueEntry(QUEUE_ID, queueEntry(14));

      expect(mockSend).toHaveBeenCalledWith('welcomeSequenceDay14', 'jane@example.com', expect.objectContaining({
        userName: 'Jane',
        isFreeTier: true,
      }));
    },
  );

  it.each([
    [0, 'pending', 1],
    [1, 'pending', 2],
    [2, 'failed', 3],
  ])('after a send failure with retryCount %i the entry becomes %s (retryCount %i)', async (
    retryCount: number, status: string, nextRetryCount: number,
  ) => {
    seedState();
    seedUser({ email: 'jane@example.com' });
    mockSend.mockResolvedValue({ success: false, error: 'Resend 500' });

    const sent = await processEmailQueueEntry(QUEUE_ID, queueEntry(1, retryCount));

    expect(sent).toBe(false);
    expect(queued()).toMatchObject({ status, retryCount: nextRetryCount, error: 'Resend 500' });
    expect(state().emailsSent).toEqual([]);
  });

  it('marks the entry failed (not left pending) when processing throws', async () => {
    seedState();
    seedUser({ email: 'jane@example.com' });
    mockSend.mockRejectedValue(new Error('boom'));

    await expect(processEmailQueueEntry(QUEUE_ID, queueEntry(1))).resolves.toBe(false);

    expect(queued()).toMatchObject({ status: 'failed', error: 'boom' });
  });
});

describe('unsubscribeFromSequence', () => {
  it('flags the user unsubscribed and skips only their pending welcome emails', async () => {
    seedState();
    mockStore.set('emailQueue/a', { userId: USER_ID, sequenceType: 'welcome', status: 'pending' });
    mockStore.set('emailQueue/b', { userId: USER_ID, sequenceType: 'welcome', status: 'sent' });
    mockStore.set('emailQueue/c', { userId: 'other-user', sequenceType: 'welcome', status: 'pending' });

    await unsubscribeFromSequence(USER_ID);

    expect(state().unsubscribed).toBe(true);
    expect(mockStore.get('emailQueue/a')?.status).toBe('skipped');
    expect(mockStore.get('emailQueue/b')?.status).toBe('sent');
    expect(mockStore.get('emailQueue/c')?.status).toBe('pending');
  });
});

describe('hasCompletedSequence', () => {
  it('is complete only when every day was sent or skipped, and stamps completedAt once', async () => {
    seedState({ emailsSent: [0, 1, 3, 7] });
    await expect(hasCompletedSequence(USER_ID)).resolves.toBe(false);
    expect(state().completedAt).toBeUndefined();

    seedState({ emailsSent: [0, 1, 3, 7], emailsSkipped: [14] });
    await expect(hasCompletedSequence(USER_ID)).resolves.toBe(true);
    expect(state().completedAt).toBe('SERVER_TS');
  });
});

describe('GET /unsubscribe/:userId/:token', () => {
  type Handler = (req: Request, res: Response) => Promise<void>;
  interface RouteLayer {
    route?: { path: string; stack: Array<{ handle: Handler }> };
  }
  interface MockResponse {
    status: jest.Mock;
    send: jest.Mock;
  }

  const validToken = (userId: string): string =>
    crypto.createHash('sha256').update(`${userId}:${process.env.SESSION_KEY}`).digest('hex').substring(0, 16);

  async function hitUnsubscribe(userId: string, token: string): Promise<MockResponse> {
    const router: Router = createEmailPreferencesRoutes({} as FirestoreDAO);
    const layer = (router.stack as unknown as RouteLayer[]).find((l: RouteLayer) => l.route?.path === '/unsubscribe/:userId/:token');
    if (!layer?.route) throw new Error('unsubscribe route missing');
    const res: MockResponse = { status: jest.fn(), send: jest.fn() };
    res.status.mockReturnValue(res);
    await layer.route.stack[0].handle({ params: { userId, token } } as unknown as Request, res as unknown as Response);
    return res;
  }

  it('unsubscribes the user and turns off welcome emails with a valid token', async () => {
    seedState();
    seedUser({ email: 'jane@example.com' });
    mockStore.set('emailQueue/a', { userId: USER_ID, sequenceType: 'welcome', status: 'pending' });

    const res = await hitUnsubscribe(USER_ID, validToken(USER_ID));

    expect(res.status).not.toHaveBeenCalled();
    expect(state().unsubscribed).toBe(true);
    expect(mockStore.get('emailQueue/a')?.status).toBe('skipped');
    expect(mockStore.get(`users/${USER_ID}`)?.['notificationPreferences.welcomeEmails']).toBe(false);
  });

  it('rejects a token issued for a different user and changes nothing', async () => {
    seedState();

    const res = await hitUnsubscribe(USER_ID, validToken('someone-else'));

    expect(res.status).toHaveBeenCalledWith(400);
    expect(state().unsubscribed).toBe(false);
  });
});
