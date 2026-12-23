import express, { Express, NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { createAccountsRoutes } from '../routes/accounts';
import { FirestoreDAO } from '../dao/firestore';

jest.mock('../middleware/auth', () => ({
  // Admin impersonating customer-1: all data access must use effectiveUserId
  requireAuth: (req: Request & { user?: unknown; effectiveUserId?: string }, _res: Response, next: NextFunction) => {
    req.user = { uid: 'admin-1' };
    req.effectiveUserId = 'customer-1';
    next();
  },
}));
jest.mock('../clients/threadsClient', () => ({
  ThreadsAPIClient: jest.fn().mockImplementation(() => ({
    validateInsightsPermission: jest.fn().mockResolvedValue(true),
  })),
}));
jest.mock('../utils/imageStorage', () => ({
  deleteThreadsProfilePicture: jest.fn().mockResolvedValue(undefined),
}));

const USER_ID = 'customer-1';
const ACCOUNT_ID = `${USER_ID}_threads-123`;

interface AccountsDao {
  getUserThreadsAccounts: jest.Mock;
  getThreadsAccount: jest.Mock;
  getAccountLimits: jest.Mock;
  setPrimaryThreadsAccount: jest.Mock;
  removeThreadsAccount: jest.Mock;
  cleanupBrandSetSlotForDeletedAccount: jest.Mock;
  getValidTokenForAccount: jest.Mock;
}

function storedAccount(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    userId: USER_ID,
    threadsUserId: 'threads-123',
    handle: 'testuser',
    status: 'active',
    isPrimary: false,
    connectedAt: new Date(),
    ...overrides,
  };
}

describe('Accounts Routes', () => {
  let app: Express;
  let dao: AccountsDao;

  beforeEach(() => {
    dao = {
      getUserThreadsAccounts: jest.fn().mockResolvedValue([]),
      getThreadsAccount: jest.fn().mockResolvedValue(storedAccount()),
      getAccountLimits: jest.fn().mockResolvedValue({ current: 1, limit: 3, canAddMore: true }),
      setPrimaryThreadsAccount: jest.fn().mockResolvedValue(undefined),
      removeThreadsAccount: jest.fn().mockResolvedValue(undefined),
      cleanupBrandSetSlotForDeletedAccount: jest.fn().mockResolvedValue(undefined),
      getValidTokenForAccount: jest.fn().mockResolvedValue('valid-token'),
    };
    app = express();
    app.use(express.json());
    app.use('/accounts', createAccountsRoutes(dao as unknown as FirestoreDAO));
  });

  it('GET /accounts lists only connected accounts for the effective user, without secrets', async () => {
    dao.getUserThreadsAccounts.mockResolvedValue([
      storedAccount({ handle: 'activeuser', accessToken: 'secret-token', encryptedToken: 'enc' }),
      storedAccount({ threadsUserId: 'threads-456', handle: 'gone', status: 'disconnected' }),
    ]);

    const res = await request(app).get('/accounts');

    expect(res.status).toBe(200);
    expect(dao.getUserThreadsAccounts).toHaveBeenCalledWith(USER_ID);
    expect(res.body.accounts.map((a: { handle: string }) => a.handle)).toEqual(['activeuser']);
    expect(res.body.accounts[0].accountId).toBe(ACCOUNT_ID);
    expect(JSON.stringify(res.body)).not.toMatch(/secret-token|encryptedToken/);
    expect(res.body.limits).toEqual({ current: 1, max: 3, canAddMore: true });
  });

  describe('ownership', () => {
    it.each([
      ['put', `/accounts/other-user_threads-123/primary`],
      ['get', `/accounts/other-user_threads-123/permissions`],
    ])('%s %s returns 403 for an account owned by someone else', async (method: string, path: string) => {
      dao.getThreadsAccount.mockResolvedValue(storedAccount({ userId: 'other-user' }));

      const res = method === 'put' ? await request(app).put(path).send({}) : await request(app).get(path);

      expect(res.status).toBe(403);
      expect(dao.setPrimaryThreadsAccount).not.toHaveBeenCalled();
      expect(dao.getValidTokenForAccount).not.toHaveBeenCalled();
    });

    it('DELETE passes the effective user so the DAO can reject accounts they do not own', async () => {
      dao.removeThreadsAccount.mockRejectedValue(new Error('Account not found or access denied'));

      const res = await request(app).delete('/accounts/other-user_threads-123');

      expect(res.status).toBe(404);
      expect(dao.removeThreadsAccount).toHaveBeenCalledWith(USER_ID, 'other-user_threads-123');
      expect(dao.cleanupBrandSetSlotForDeletedAccount).not.toHaveBeenCalled();
    });
  });

  describe('PUT /accounts/:accountId/primary', () => {
    it('sets an owned active account as primary', async () => {
      const res = await request(app).put(`/accounts/${ACCOUNT_ID}/primary`).send({});

      expect(res.status).toBe(200);
      expect(dao.setPrimaryThreadsAccount).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID);
    });

    it('refuses an inactive account', async () => {
      dao.getThreadsAccount.mockResolvedValue(storedAccount({ status: 'disconnected' }));

      const res = await request(app).put(`/accounts/${ACCOUNT_ID}/primary`).send({});

      expect(res.status).toBe(400);
      expect(dao.setPrimaryThreadsAccount).not.toHaveBeenCalled();
    });
  });

  it('DELETE disconnects the account and frees its brand set slot', async () => {
    const res = await request(app).delete(`/accounts/${ACCOUNT_ID}`);

    expect(res.status).toBe(200);
    expect(dao.removeThreadsAccount).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID);
    expect(dao.cleanupBrandSetSlotForDeletedAccount).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID, 'threads');
  });

  it('GET permissions asks the user to reconnect when the token is expired', async () => {
    dao.getValidTokenForAccount.mockResolvedValue(null);

    const res = await request(app).get(`/accounts/${ACCOUNT_ID}/permissions`);

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
  });
});
