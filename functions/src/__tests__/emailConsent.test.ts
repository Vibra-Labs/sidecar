/**
 * Email consent: unsubscribing or saving one setting must never opt a user into
 * emails they did not choose, and unsubscribe links must be signed with a real secret.
 */
import { Request, Response, Router } from 'express';
import { FakeFirestore, FakeTimestamp } from './helpers/fakeFirestore';
import {
  getNotificationPreferences,
  updateNotificationPreferences,
  NotificationPreferences,
} from '../services/notificationService';
import { createEmailPreferencesRoutes } from '../routes/emailPreferences';
import { generateUnsubscribeToken } from '../utils/unsubscribeToken';
import { FirestoreDAO } from '../dao/firestore';

let mockDb: FakeFirestore;

jest.mock('firebase-admin', () => {
  const helpers = require('./helpers/fakeFirestore');
  const firestore = Object.assign(() => mockDb.asFirestore(), {
    Timestamp: helpers.FakeTimestamp,
    FieldValue: helpers.fakeFieldValue,
  });
  return { firestore };
});
jest.mock('../services/emailService', () => ({}));
jest.mock('../middleware/auth', () => ({ requireAuth: jest.fn() }));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const USER_ID = 'user-1';
const SECRET = 'test-session-key';

type Handler = (req: Request, res: Response) => Promise<void>;
interface RouteLayer {
  route?: { path: string; stack: Array<{ handle: Handler }> };
}
interface MockResponse {
  status: jest.Mock;
  send: jest.Mock;
  json: jest.Mock;
}

function routeHandler(path: string): Handler {
  const router: Router = createEmailPreferencesRoutes({} as FirestoreDAO);
  const layer = (router.stack as unknown as RouteLayer[]).find((l: RouteLayer) => l.route?.path === path);
  if (!layer?.route) throw new Error(`route ${path} missing`);
  // Last handler in the stack is the route itself (auth middleware comes first)
  return layer.route.stack[layer.route.stack.length - 1].handle;
}

async function call(path: string, req: Partial<Request> & Record<string, unknown>): Promise<MockResponse> {
  const res: MockResponse = { status: jest.fn(), send: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  await routeHandler(path)(req as unknown as Request, res as unknown as Response);
  return res;
}

const emailFields = (prefs: NotificationPreferences): Partial<NotificationPreferences> => ({
  emailAlerts: prefs.emailAlerts,
  emailMilestones: prefs.emailMilestones,
  emailDigestFrequency: prefs.emailDigestFrequency,
  marketingEmails: prefs.marketingEmails,
});

const NO_EMAILS: Partial<NotificationPreferences> = {
  emailAlerts: false,
  emailMilestones: false,
  emailDigestFrequency: 'never',
  marketingEmails: false,
};

beforeEach(() => {
  mockDb = new FakeFirestore();
  process.env.SESSION_KEY = SECRET;
  mockDb.seed(`users/${USER_ID}`, { email: 'jane@example.com' });
  mockDb.seed(`emailSequences/${USER_ID}`, { userId: USER_ID, sequenceType: 'welcome', unsubscribed: false });
});

describe('users who never opted in', () => {
  test('clicking unsubscribe does not switch on alert, milestone or digest emails', async () => {
    const res = await call('/unsubscribe/:userId/:token', { params: { userId: USER_ID, token: generateUnsubscribeToken(USER_ID) } });

    expect(res.status).not.toHaveBeenCalled();
    expect(emailFields(await getNotificationPreferences(USER_ID))).toEqual(NO_EMAILS);
  });

  test('saving a single email setting does not opt them into the others', async () => {
    await call('/update/:userId', {
      params: { userId: USER_ID },
      body: { welcomeEmails: false },
      effectiveUserId: USER_ID,
      user: { uid: USER_ID },
    });

    expect(emailFields(await getNotificationPreferences(USER_ID))).toEqual(NO_EMAILS);
  });

  test('updateNotificationPreferences with one field leaves the other email fields off', async () => {
    await updateNotificationPreferences(USER_ID, { emailAlerts: true });

    expect(emailFields(await getNotificationPreferences(USER_ID))).toEqual({ ...NO_EMAILS, emailAlerts: true });
  });
});

describe('users who opted in', () => {
  test('a partial update keeps their other choices instead of wiping them', async () => {
    mockDb.seed(`users/${USER_ID}`, {
      emailNotificationsAsked: true,
      notificationPreferences: { emailAlerts: true, emailMilestones: true, emailDigestFrequency: 'weekly', marketingEmails: false },
    });

    await updateNotificationPreferences(USER_ID, { lastDigestSent: FakeTimestamp.now() as unknown as NotificationPreferences['lastDigestSent'] });

    expect(emailFields(await getNotificationPreferences(USER_ID))).toEqual({
      emailAlerts: true, emailMilestones: true, emailDigestFrequency: 'weekly', marketingEmails: false,
    });
  });

  test('turning digests off via /update actually stops the digest', async () => {
    mockDb.seed(`users/${USER_ID}`, {
      emailNotificationsAsked: true,
      notificationPreferences: { emailAlerts: true, emailMilestones: true, emailDigestFrequency: 'weekly' },
    });

    await call('/update/:userId', {
      params: { userId: USER_ID }, body: { digestEmails: false }, effectiveUserId: USER_ID, user: { uid: USER_ID },
    });

    expect((await getNotificationPreferences(USER_ID)).emailDigestFrequency).toBe('never');
  });
});

describe('unsubscribe token secret', () => {
  test('refuses to sign tokens when SESSION_KEY is unset', () => {
    delete process.env.SESSION_KEY;

    expect(() => generateUnsubscribeToken(USER_ID)).toThrow(/SESSION_KEY/);
  });

  test('a token forged with the old hard-coded secret is rejected and nothing changes', async () => {
    delete process.env.SESSION_KEY;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const crypto = require('crypto');
    const forged: string = crypto.createHash('sha256').update(`${USER_ID}:default-secret-change-me`).digest('hex').substring(0, 16);

    const res = await call('/unsubscribe/:userId/:token', { params: { userId: USER_ID, token: forged } });

    expect(res.status).toHaveBeenCalledWith(expect.any(Number));
    expect(res.status.mock.calls[0][0]).toBeGreaterThanOrEqual(400);
    expect(mockDb.read(`emailSequences/${USER_ID}`)?.unsubscribed).toBe(false);
  });
});
