/**
 * /notifications routes must require login and only ever touch the caller's own data
 * (or the impersonated user's, for admins) — never a userId sent by the client.
 */
import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import { createNotificationsRoutes } from '../routes/notifications';
import { FirestoreDAO } from '../dao/firestore';
import * as notificationService from '../services/notificationService';

jest.mock('../services/notificationService');
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));
// Fake auth: "Bearer <uid>" logs in as <uid>; "x-impersonate" sets effectiveUserId like the real middleware.
jest.mock('../middleware/auth', () => ({
  requireAuth: (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      res.status(401).json({ code: 'AUTH_REQUIRED' });
      return;
    }
    const uid = header.slice(7);
    Object.assign(req, { user: { uid }, effectiveUserId: (req.headers['x-impersonate'] as string) || uid });
    next();
  },
}));

const service = notificationService as jest.Mocked<typeof notificationService>;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/notifications', createNotificationsRoutes({} as FirestoreDAO));
  return app;
}

describe('notifications routes auth', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    service.getNotificationPreferences.mockResolvedValue({} as notificationService.NotificationPreferences);
    service.getNotifications.mockResolvedValue([]);
  });

  it.each([
    ['get', '/notifications/preferences?userId=victim'],
    ['put', '/notifications/preferences'],
    ['get', '/notifications?userId=victim'],
    ['post', '/notifications/read'],
    ['delete', '/notifications/abc?userId=victim'],
    ['delete', '/notifications?userId=victim'],
    ['post', '/notifications/fcm/register'],
    ['post', '/notifications/fcm/unregister'],
  ])('%s %s rejects requests without login', async (method, path) => {
    const res = await (request(makeApp()) as unknown as Record<string, (p: string) => request.Test>)[method](path)
      .send({ userId: 'victim', token: 't', preferences: {}, notificationIds: ['n1'] });

    expect(res.status).toBe(401);
    expect(service.updateNotificationPreferences).not.toHaveBeenCalled();
    expect(service.clearAllNotifications).not.toHaveBeenCalled();
  });

  it('ignores a userId from the client and uses the logged-in user', async () => {
    await request(makeApp()).get('/notifications/preferences?userId=victim').set('Authorization', 'Bearer alice');
    await request(makeApp())
      .put('/notifications/preferences')
      .set('Authorization', 'Bearer alice')
      .send({ userId: 'victim', preferences: { emailAlerts: false } });
    await request(makeApp()).delete('/notifications?userId=victim').set('Authorization', 'Bearer alice');

    expect(service.getNotificationPreferences).toHaveBeenCalledWith('alice');
    expect(service.updateNotificationPreferences).toHaveBeenCalledWith('alice', { emailAlerts: false });
    expect(service.clearAllNotifications).toHaveBeenCalledWith('alice');
  });

  it('uses the impersonated user for admins', async () => {
    await request(makeApp())
      .get('/notifications')
      .set('Authorization', 'Bearer admin')
      .set('x-impersonate', 'target');

    expect(service.getNotifications).toHaveBeenCalledWith('target', expect.anything(), expect.anything());
  });
});
