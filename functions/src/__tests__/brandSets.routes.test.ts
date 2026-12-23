import request from 'supertest';
import express, { Express, NextFunction, Request, Response } from 'express';
import { createBrandSetsRoutes } from '../routes/brandSets';
import { FirestoreDAO, BrandSet } from '../dao/firestore';
import { deleteBrandSetLogo } from '../utils/imageStorage';

jest.mock('../middleware/auth', () => ({
  // Admin impersonating customer-1: all data access must use effectiveUserId
  requireAuth: (req: Request & { user?: unknown; effectiveUserId?: string }, _res: Response, next: NextFunction) => {
    req.user = { uid: 'admin-1' };
    req.effectiveUserId = 'customer-1';
    next();
  },
}));
jest.mock('../utils/imageStorage', () => ({
  deleteBrandSetLogo: jest.fn().mockResolvedValue(undefined),
}));

const USER_ID = 'customer-1';

interface BrandSetsDao {
  getBrandSets: jest.Mock;
  getBrandSet: jest.Mock;
  canCreateBrandSet: jest.Mock;
  createBrandSet: jest.Mock;
  updateBrandSet: jest.Mock;
  deleteBrandSet: jest.Mock;
  assignAccountToBrandSet: jest.Mock;
  removeAccountFromBrandSet: jest.Mock;
}

const brandSet: BrandSet = {
  id: 'set-1',
  userId: USER_ID,
  name: 'Test Brand',
  description: null,
  color: '#6366f1',
  logoUrl: null,
  slots: { threads: null, bluesky: null, instagram: null, facebook: null, mastodon: null, twitter: null, linkedin: null },
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('Brand Sets Routes', () => {
  let app: Express;
  let dao: BrandSetsDao;

  beforeEach(() => {
    jest.clearAllMocks();
    dao = {
      getBrandSets: jest.fn().mockResolvedValue([]),
      getBrandSet: jest.fn().mockResolvedValue(brandSet),
      canCreateBrandSet: jest.fn().mockResolvedValue({ allowed: true, current: 0, max: 1 }),
      createBrandSet: jest.fn().mockResolvedValue('set-1'),
      updateBrandSet: jest.fn().mockResolvedValue(undefined),
      deleteBrandSet: jest.fn().mockResolvedValue(undefined),
      assignAccountToBrandSet: jest.fn().mockResolvedValue(undefined),
      removeAccountFromBrandSet: jest.fn().mockResolvedValue(undefined),
    };
    app = express();
    app.use(express.json());
    app.use('/brand-sets', createBrandSetsRoutes(dao as unknown as FirestoreDAO));
  });

  describe('POST /brand-sets', () => {
    it.each([[{}], [{ name: '   ' }], [{ name: 42 }]])('rejects an invalid name %p', async (body: Record<string, unknown>) => {
      const res = await request(app).post('/brand-sets').send(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_NAME');
      expect(dao.createBrandSet).not.toHaveBeenCalled();
    });

    it('enforces the plan limit and creates nothing', async () => {
      dao.canCreateBrandSet.mockResolvedValue({ allowed: false, current: 1, max: 1, reason: 'Limit reached' });

      const res = await request(app).post('/brand-sets').send({ name: 'New Brand' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('LIMIT_REACHED');
      expect(dao.canCreateBrandSet).toHaveBeenCalledWith(USER_ID);
      expect(dao.createBrandSet).not.toHaveBeenCalled();
    });

    it('creates a set for the effective user with a trimmed name', async () => {
      const res = await request(app).post('/brand-sets').send({ name: '  New Brand ', color: '#ff0000' });

      expect(res.status).toBe(201);
      expect(dao.createBrandSet).toHaveBeenCalledWith(USER_ID, expect.objectContaining({ name: 'New Brand', color: '#ff0000' }));
    });
  });

  describe('sets the user does not own (getBrandSet returns null)', () => {
    it.each([
      ['get', '/brand-sets/other-set', {}, 'NOT_FOUND'],
      ['put', '/brand-sets/other-set', { name: 'x' }, 'NOT_FOUND'],
      ['delete', '/brand-sets/other-set', {}, 'NOT_FOUND'],
      ['post', '/brand-sets/other-set/assign/acc-1', { channelType: 'threads' }, 'SET_NOT_FOUND'],
      ['delete', '/brand-sets/other-set/accounts/acc-1', {}, 'SET_NOT_FOUND'],
    ])('%s %s returns 404 and changes nothing', async (method: string, path: string, body: Record<string, unknown>, code: string) => {
      dao.getBrandSet.mockResolvedValue(null);
      const agent = request(app);
      const req = method === 'get' ? agent.get(path)
        : method === 'put' ? agent.put(path)
          : method === 'post' ? agent.post(path)
            : agent.delete(path);

      const res = await req.send(body);

      expect(res.status).toBe(404);
      expect(res.body.code).toBe(code);
      expect(dao.getBrandSet).toHaveBeenCalledWith(USER_ID, 'other-set');
      for (const mutation of [dao.updateBrandSet, dao.deleteBrandSet, dao.assignAccountToBrandSet, dao.removeAccountFromBrandSet]) {
        expect(mutation).not.toHaveBeenCalled();
      }
    });
  });

  it('PUT only updates the fields that were sent', async () => {
    const res = await request(app).put('/brand-sets/set-1').send({ name: 'Updated Name' });

    expect(res.status).toBe(200);
    expect(dao.updateBrandSet).toHaveBeenCalledWith(USER_ID, 'set-1', { name: 'Updated Name' });
  });

  it('DELETE removes the set and its stored logo', async () => {
    dao.getBrandSet.mockResolvedValue({ ...brandSet, logoUrl: 'https://storage.example.com/logo.png' });

    const res = await request(app).delete('/brand-sets/set-1');

    expect(res.status).toBe(200);
    expect(dao.deleteBrandSet).toHaveBeenCalledWith(USER_ID, 'set-1');
    expect(deleteBrandSetLogo).toHaveBeenCalledWith('https://storage.example.com/logo.png');
  });

  describe('POST /brand-sets/:setId/assign/:accountId', () => {
    it('requires a channel type', async () => {
      const res = await request(app).post('/brand-sets/set-1/assign/acc-1').send({});
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('MISSING_CHANNEL_TYPE');
      expect(dao.assignAccountToBrandSet).not.toHaveBeenCalled();
    });

    it('assigns the account for the effective user', async () => {
      const res = await request(app).post('/brand-sets/set-1/assign/acc-1').send({ channelType: 'threads' });
      expect(res.status).toBe(200);
      expect(dao.assignAccountToBrandSet).toHaveBeenCalledWith(USER_ID, 'set-1', 'acc-1', 'threads');
    });

    it('returns 409 when the slot already holds another account', async () => {
      dao.assignAccountToBrandSet.mockRejectedValue(new Error('Slot for threads is already occupied'));
      const res = await request(app).post('/brand-sets/set-1/assign/acc-1').send({ channelType: 'threads' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SLOT_OCCUPIED');
    });
  });
});
