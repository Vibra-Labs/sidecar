/**
 * notificationService: email consent rules (no consent → no emails),
 * per-type in-app opt-out, email gating per preference, and FCM token cleanup.
 */

import {
  getNotificationPreferences,
  createNotification,
  sendPushNotification,
  notifyPostFailure,
  notifyAccountIssue,
  notifyEngagementMilestone,
  NO_CONSENT_PREFERENCES,
  DEFAULT_PREFERENCES,
} from '../notificationService';
import { sendPostFailureAlert, sendAccountAlert, sendMilestoneAlert } from '../emailService';

// ---------------------------------------------------------------------------
// In-memory Firestore fake
// ---------------------------------------------------------------------------

type DocData = Record<string, unknown>;
interface FakeDocRef {
  id: string;
  path: string;
  get: () => Promise<{ exists: boolean; data: () => DocData | undefined }>;
  update: (data: DocData) => Promise<void>;
  delete: () => Promise<void>;
  collection: (name: string) => FakeCollection;
}
interface FakeCollection {
  doc: (id: string) => FakeDocRef;
  add: (data: DocData) => Promise<FakeDocRef>;
  get: () => Promise<{ empty: boolean; docs: Array<{ id: string; data: () => DocData }> }>;
}

const mockStore = new Map<string, DocData>();
let mockAutoId = 0;

function mockDocRef(path: string): FakeDocRef {
  return {
    id: path.split('/').pop() as string,
    path,
    get: async () => ({ exists: mockStore.has(path), data: () => mockStore.get(path) }),
    update: async (data: DocData) => { mockStore.set(path, { ...mockStore.get(path), ...data }); },
    delete: async () => { mockStore.delete(path); },
    collection: (name: string) => mockCollection(`${path}/${name}`),
  };
}

function mockCollection(path: string): FakeCollection {
  return {
    doc: (id: string) => mockDocRef(`${path}/${id}`),
    add: async (data: DocData) => {
      const ref = mockDocRef(`${path}/n${++mockAutoId}`);
      mockStore.set(ref.path, data);
      return ref;
    },
    get: async () => {
      const docs = [...mockStore.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
        .map(([p, d]) => ({ id: p.split('/').pop() as string, data: () => d }));
      return { empty: docs.length === 0, docs };
    },
  };
}

const mockSendEachForMulticast = jest.fn();

jest.mock('firebase-admin', () => {
  const firestore = Object.assign(
    jest.fn(() => ({ collection: (name: string) => mockCollection(name) })),
    { Timestamp: { now: () => 'NOW' } },
  );
  return { firestore, messaging: () => ({ sendEachForMulticast: mockSendEachForMulticast }) };
});
jest.mock('../emailService', () => ({
  sendWelcomeEmail: jest.fn(),
  sendWeeklyDigest: jest.fn(),
  sendMilestoneAlert: jest.fn(),
  sendAccountAlert: jest.fn(),
  sendPostFailureAlert: jest.fn(),
}));
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const USER = 'u1';
const notifications = (): DocData[] =>
  [...mockStore.entries()].filter(([p]) => p.startsWith(`users/${USER}/notifications/`)).map(([, d]) => d);

beforeEach(() => {
  mockStore.clear();
  mockAutoId = 0;
  jest.clearAllMocks();
});

// ---------------------------------------------------------------------------

describe('getNotificationPreferences (email consent)', () => {
  it('no-consent defaults never enable any email channel but keep in-app alerts', () => {
    expect(NO_CONSENT_PREFERENCES).toMatchObject({
      emailAlerts: false,
      emailMilestones: false,
      emailDigestFrequency: 'never',
      marketingEmails: false,
      accountIssues: true,
      postPublished: true,
    });
  });

  it.each([
    ['user doc missing and no legacy settings', (): void => undefined],
    ['user never asked about email', (): void => { mockStore.set(`users/${USER}`, { email: 'a@b.c' }); }],
    ['user explicitly not asked yet', (): void => { mockStore.set(`users/${USER}`, { emailNotificationsAsked: false }); }],
  ])('returns no-consent preferences when %s', async (_label: string, setup: () => void) => {
    setup();
    await expect(getNotificationPreferences(USER)).resolves.toEqual(NO_CONSENT_PREFERENCES);
  });

  it('does not fall back to legacy settings for a user who was never asked', async () => {
    mockStore.set(`users/${USER}`, {});
    mockStore.set(`users/${USER}/settings/notifications`, { emailAlerts: true });

    await expect(getNotificationPreferences(USER)).resolves.toEqual(NO_CONSENT_PREFERENCES);
  });

  it('merges saved preferences over no-consent defaults (unset email fields stay off)', async () => {
    mockStore.set(`users/${USER}`, { emailNotificationsAsked: true, notificationPreferences: { emailAlerts: true } });

    await expect(getNotificationPreferences(USER)).resolves.toEqual({ ...NO_CONSENT_PREFERENCES, emailAlerts: true });
  });

  it('uses legacy settings subcollection for consented users without the new field', async () => {
    mockStore.set(`users/${USER}`, { emailNotificationsAsked: true });
    mockStore.set(`users/${USER}/settings/notifications`, { emailDigestFrequency: 'daily' });

    await expect(getNotificationPreferences(USER)).resolves.toEqual({ ...DEFAULT_PREFERENCES, emailDigestFrequency: 'daily' });
  });
});

describe('createNotification', () => {
  it('does not store a notification for a type the user turned off', async () => {
    mockStore.set(`users/${USER}`, { emailNotificationsAsked: true, notificationPreferences: { postPublished: false } });

    await expect(createNotification(USER, 'postPublished', 'T', 'M')).resolves.toBeNull();
    expect(notifications()).toHaveLength(0);
  });

  it('stores an unread notification and pushes only when push is enabled', async () => {
    mockStore.set(`users/${USER}`, { emailNotificationsAsked: true, notificationPreferences: { pushEnabled: false } });

    const id = await createNotification(USER, 'accountIssues', 'Title', 'Msg', { k: 1 });

    expect(id).toBeTruthy();
    expect(notifications()).toEqual([expect.objectContaining({ type: 'accountIssues', read: false, title: 'Title' })]);
    expect(mockSendEachForMulticast).not.toHaveBeenCalled();
  });
});

describe('sendPushNotification', () => {
  it('removes only tokens FCM reports as invalid/unregistered', async () => {
    for (const t of ['good', 'invalid', 'gone', 'flaky']) {
      mockStore.set(`users/${USER}/fcmTokens/${t}`, { token: t });
    }
    mockSendEachForMulticast.mockResolvedValue({
      successCount: 1,
      failureCount: 3,
      responses: [
        { success: true },
        { success: false, error: { code: 'messaging/invalid-registration-token' } },
        { success: false, error: { code: 'messaging/registration-token-not-registered' } },
        { success: false, error: { code: 'messaging/internal-error' } },
      ],
    });

    await sendPushNotification(USER, 'T', 'B', { n: 5 });

    expect(mockSendEachForMulticast).toHaveBeenCalledWith(expect.objectContaining({
      tokens: ['good', 'invalid', 'gone', 'flaky'],
      data: { n: '5' }, // FCM requires string values
    }));
    const remaining = [...mockStore.keys()].filter((p: string) => p.includes('/fcmTokens/')).map((p: string) => p.split('/').pop());
    expect(remaining).toEqual(['good', 'flaky']);
  });
});

describe('email gating for notification triggers', () => {
  const triggers = [
    ['notifyPostFailure', 'emailAlerts', sendPostFailureAlert, (): Promise<void> => notifyPostFailure(USER, 'Threads', 'post', 'err')],
    ['notifyAccountIssue', 'emailAlerts', sendAccountAlert, (): Promise<void> => notifyAccountIssue(USER, 'Threads', 'me', 'token_expired')],
    ['notifyEngagementMilestone', 'emailMilestones', sendMilestoneAlert, (): Promise<void> => notifyEngagementMilestone(USER, 'followers', 1000)],
  ] as const;

  it.each(triggers)('%s emails when %s is on', async (_name, pref, emailFn, trigger) => {
    mockStore.set(`users/${USER}`, { email: 'a@b.c', emailNotificationsAsked: true, notificationPreferences: { [pref]: true } });

    await trigger();

    expect(emailFn).toHaveBeenCalledWith('a@b.c', USER, expect.objectContaining({ userName: 'there' }));
    expect(notifications()).toHaveLength(1);
  });

  it.each(triggers)('%s does not email when %s is off (in-app still created)', async (_name, pref, emailFn, trigger) => {
    mockStore.set(`users/${USER}`, { email: 'a@b.c', emailNotificationsAsked: true, notificationPreferences: { [pref]: false } });

    await trigger();

    expect(emailFn).not.toHaveBeenCalled();
    expect(notifications()).toHaveLength(1);
  });

  it.each(triggers)('%s does not email a user who never consented', async (_name, _pref, emailFn, trigger) => {
    mockStore.set(`users/${USER}`, { email: 'a@b.c' });

    await trigger();

    expect(emailFn).not.toHaveBeenCalled();
  });
});
