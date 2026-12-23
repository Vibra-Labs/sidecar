/**
 * requireAuth: token verification, demo-token bypass guard, and admin impersonation
 * (effectiveUserId is what every route uses for data access).
 */
import { Request, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FakeFirestore, FakeTimestamp, DocData } from './helpers/fakeFirestore';

const mockVerifyIdToken = jest.fn();
const mockState: { db: FakeFirestore } = { db: new FakeFirestore() };

jest.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifyIdToken: mockVerifyIdToken }),
}));
jest.mock('firebase-admin/firestore', () => ({
  getFirestore: () => mockState.db,
}));

interface AuthOutcome {
  status?: number;
  body?: { code: string };
  nextCalled: boolean;
  req: AuthenticatedRequest;
}

const runAuth = (headers: Record<string, string>): Promise<AuthOutcome> =>
  new Promise(resolve => {
    const req = { headers } as unknown as AuthenticatedRequest;
    const outcome: AuthOutcome = { nextCalled: false, req };
    const res = {
      status(code: number) { outcome.status = code; return this; },
      json(body: { code: string }) { outcome.body = body; resolve(outcome); return this; },
    } as unknown as Response;
    requireAuth(req as Request, res, () => { outcome.nextCalled = true; resolve(outcome); });
  });

const originalEnv = { ...process.env };

beforeEach(() => {
  mockVerifyIdToken.mockReset();
  mockState.db = new FakeFirestore();
  process.env = { ...originalEnv };
});

afterAll(() => {
  process.env = originalEnv;
});

describe('token verification', () => {
  test.each([
    ['missing header', {}],
    ['non-Bearer header', { authorization: 'Basic abc' }],
  ])('rejects %s with 401 AUTH_REQUIRED', async (_label, headers) => {
    const outcome = await runAuth(headers);

    expect(outcome.status).toBe(401);
    expect(outcome.body?.code).toBe('AUTH_REQUIRED');
    expect(outcome.nextCalled).toBe(false);
  });

  test('rejects a token Firebase cannot verify', async () => {
    mockVerifyIdToken.mockRejectedValue(new Error('bad signature'));

    const outcome = await runAuth({ authorization: 'Bearer forged' });

    expect(mockVerifyIdToken).toHaveBeenCalledWith('forged');
    expect(outcome.status).toBe(401);
    expect(outcome.body?.code).toBe('AUTH_INVALID');
  });

  test('accepts a verified token and scopes data access to that user', async () => {
    mockVerifyIdToken.mockResolvedValue({ uid: 'alice' });

    const outcome = await runAuth({ authorization: 'Bearer good' });

    expect(outcome.nextCalled).toBe(true);
    expect(outcome.req.user.uid).toBe('alice');
    expect(outcome.req.effectiveUserId).toBe('alice');
  });
});

describe('demo-token bypass', () => {
  test.each([
    ['production', 'true'],
    ['development', undefined],
    ['staging', 'true'],
  ])('is rejected when NODE_ENV=%s and ALLOW_DEMO_TOKEN=%s', async (nodeEnv, allow) => {
    process.env.NODE_ENV = nodeEnv;
    if (allow === undefined) delete process.env.ALLOW_DEMO_TOKEN; else process.env.ALLOW_DEMO_TOKEN = allow;

    const outcome = await runAuth({ authorization: 'Bearer demo-token' });

    expect(outcome.status).toBe(401);
    expect(outcome.nextCalled).toBe(false);
    expect(mockVerifyIdToken).not.toHaveBeenCalled();
  });

  test('works only in development with the explicit flag', async () => {
    process.env.NODE_ENV = 'development';
    process.env.ALLOW_DEMO_TOKEN = 'true';

    const outcome = await runAuth({ authorization: 'Bearer demo-token' });

    expect(outcome.nextCalled).toBe(true);
    expect(outcome.req.user.uid).toBe('demo-user-123');
  });
});

describe('admin impersonation', () => {
  const inOneHour = (): FakeTimestamp => FakeTimestamp.fromDate(new Date(Date.now() + 60 * 60 * 1000));
  const validSession: DocData = { active: true, adminUserId: 'admin', targetUserId: 'alice' };

  const impersonate = async (session: DocData | null): Promise<AuthOutcome> => {
    if (session) mockState.db.seed('impersonationSessions/s1', session);
    mockVerifyIdToken.mockResolvedValue({ uid: 'admin' });
    return runAuth({ authorization: 'Bearer admin-token', 'x-impersonation-session': 's1' });
  };

  test('a valid session switches data access to the target user', async () => {
    const outcome = await impersonate({ ...validSession, expiresAt: inOneHour() });

    expect(outcome.req.effectiveUserId).toBe('alice');
    expect(outcome.req.isImpersonating).toBe(true);
    expect(outcome.req.user.uid).toBe('admin');
  });

  test.each([
    ['session does not exist', null],
    ['session is inactive', { ...validSession, active: false, expiresAt: 'future' }],
    ['session has expired', { ...validSession, expiresAt: FakeTimestamp.fromDate(new Date(Date.now() - 1000)) }],
    ['session belongs to another admin', { ...validSession, adminUserId: 'someone-else', expiresAt: 'future' }],
  ])('falls back to the caller\'s own data when the %s', async (_label, session) => {
    const resolved = session && session.expiresAt === 'future' ? { ...session, expiresAt: inOneHour() } : session;

    const outcome = await impersonate(resolved);

    expect(outcome.nextCalled).toBe(true);
    expect(outcome.req.effectiveUserId).toBe('admin');
    expect(outcome.req.isImpersonating).toBeUndefined();
  });
});
