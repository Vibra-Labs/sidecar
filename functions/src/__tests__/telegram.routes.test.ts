/**
 * Telegram route tests: input validation, plan limits, ownership checks,
 * and publish flow (media fan-out, partial failure, permalink).
 */

import { Request, Response, Router } from 'express';
import { createTelegramRoutes } from '../routes/telegram';
import { FirestoreDAO } from '../dao/firestore';
import { TelegramClient } from '../clients/telegramClient';

jest.mock('../dao/firestore');
jest.mock('../clients/telegramClient');
jest.mock('../middleware/auth', () => ({ requireAuth: jest.fn() }));
jest.mock('../middleware/rateLimiter', () => ({
  strictRateLimit: jest.fn(),
  standardRateLimit: jest.fn(),
  lenientRateLimit: jest.fn(),
}));
jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

type Handler = (req: Request, res: Response) => Promise<void>;
interface RouteLayer {
  route?: { path: string; stack: Array<{ handle: Handler }> };
}
interface MockResponse {
  status: jest.Mock;
  json: jest.Mock;
}

const USER_ID = 'testUser1234567890123456'; // >= 20 chars like a Firebase UID
const OTHER_USER_ID = 'otherUser123456789012345';
const VALID_TOKEN = '123456789:ABCdefGHIjklMNOpqrsTUVwxyz-1234567890';
const ACCOUNT_ID = `${USER_ID}_123456789_@testchannel`;

const mockDAO = {
  addTelegramAccount: jest.fn(),
  removeTelegramAccount: jest.fn(),
  getTelegramAccount: jest.fn(),
  getUserTelegramAccounts: jest.fn(),
  getTelegramToken: jest.fn(),
  setPrimaryTelegramAccount: jest.fn(),
  updateTelegramAccountSyncTime: jest.fn(),
  getChannelAccountLimits: jest.fn(),
};

const mockClient = {
  testConnection: jest.fn(),
  sendMessage: jest.fn(),
  sendPhoto: jest.fn(),
  sendVideo: jest.fn(),
};

const connectionResult = (canPost: boolean): Record<string, unknown> => ({
  botInfo: { id: 123456789, username: 'test_bot' },
  chatInfo: { id: -1001234567890, type: 'channel', title: 'Test Channel', username: 'testchannel' },
  canPost,
});

let router: Router;

async function call(
  path: string,
  body: Record<string, unknown> = {},
  uid: string = USER_ID,
  effectiveUserId: string = uid,
): Promise<MockResponse> {
  const layer = (router.stack as unknown as RouteLayer[]).find((l: RouteLayer) => l.route?.path === path);
  if (!layer?.route) throw new Error(`route ${path} not found`);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const res: MockResponse = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const req = { body, user: { uid }, effectiveUserId } as unknown as Request;
  await handler(req, res as unknown as Response);
  return res;
}

function activeAccount(accountId: string, connectedAt: string): Record<string, unknown> {
  return {
    userId: USER_ID,
    accountId,
    botId: '123456789',
    channelId: '@testchannel',
    channelUsername: 'testchannel',
    status: 'active',
    connectedAt: new Date(connectedAt),
  };
}

describe('Telegram routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (TelegramClient as unknown as jest.Mock).mockImplementation(() => mockClient);
    router = createTelegramRoutes(mockDAO as unknown as FirestoreDAO);
    mockDAO.getChannelAccountLimits.mockResolvedValue({ current: 0, limit: 5, canAddMore: true });
  });

  describe('POST /connect', () => {
    it('saves the verified bot/channel and returns the account', async () => {
      mockClient.testConnection.mockResolvedValue(connectionResult(true));
      mockDAO.addTelegramAccount.mockResolvedValue('account-id-123');

      const res = await call('/connect', { botToken: VALID_TOKEN, channelId: '@testchannel', isPrimary: true });

      expect(mockClient.testConnection).toHaveBeenCalledWith(VALID_TOKEN, '@testchannel');
      expect(mockDAO.addTelegramAccount).toHaveBeenCalledWith(
        USER_ID,
        { id: 123456789, username: 'test_bot' },
        expect.objectContaining({ id: '@testchannel', title: 'Test Channel' }),
        { botToken: VALID_TOKEN },
        { isPrimary: true },
      );
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          account: expect.objectContaining({ id: 'account-id-123', botUsername: 'test_bot', channelType: 'telegram' }),
        }),
      );
    });

    it.each([
      [{ channelId: '@testchannel' }, 'MISSING_CREDENTIALS'],
      [{ botToken: 'invalid-token', channelId: '@testchannel' }, 'INVALID_BOT_TOKEN'],
    ])('rejects bad input %p with %s before contacting Telegram', async (body: Record<string, unknown>, code: string) => {
      const res = await call('/connect', body);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code }));
      expect(mockClient.testConnection).not.toHaveBeenCalled();
    });

    it('enforces the plan account limit', async () => {
      mockDAO.getChannelAccountLimits.mockResolvedValue({ current: 1, limit: 1, canAddMore: false });

      const res = await call('/connect', { botToken: VALID_TOKEN, channelId: '@testchannel' });

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ACCOUNT_LIMIT_REACHED' }));
      expect(mockDAO.addTelegramAccount).not.toHaveBeenCalled();
    });

    it('refuses to save a bot that is not a channel admin', async () => {
      mockClient.testConnection.mockResolvedValue(connectionResult(false));

      const res = await call('/connect', { botToken: VALID_TOKEN, channelId: '@testchannel' });

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'BOT_NOT_ADMIN' }));
      expect(mockDAO.addTelegramAccount).not.toHaveBeenCalled();
    });

    it('maps a Telegram invalid-token error to 401 INVALID_TOKEN', async () => {
      mockClient.testConnection.mockRejectedValue(new Error('TELEGRAM_INVALID_TOKEN'));

      const res = await call('/connect', { botToken: VALID_TOKEN, channelId: '@testchannel' });

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'INVALID_TOKEN' }));
    });
  });

  describe('POST /disconnect', () => {
    it('removes the account when it belongs to the caller', async () => {
      const res = await call('/disconnect', { accountId: ACCOUNT_ID });

      expect(mockDAO.removeTelegramAccount).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID);
      expect(res.json).toHaveBeenCalledWith({ success: true });
    });

    it.each([
      [`${OTHER_USER_ID}_123456789_@testchannel`, 403, 'ACCESS_DENIED'],
      ['invalid-format', 400, 'INVALID_ACCOUNT_ID'],
      ['short_123_@chan', 400, 'INVALID_ACCOUNT_ID'],
    ])('rejects accountId %s with %i %s', async (accountId: string, status: number, code: string) => {
      const res = await call('/disconnect', { accountId });

      expect(res.status).toHaveBeenCalledWith(status);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code }));
      expect(mockDAO.removeTelegramAccount).not.toHaveBeenCalled();
    });
  });

  describe('GET /accounts', () => {
    it('hides disconnected accounts and returns limits', async () => {
      mockDAO.getUserTelegramAccounts.mockResolvedValue([
        { botId: '111', botUsername: 'active_bot', channelId: '@active', status: 'active' },
        { botId: '222', botUsername: 'gone_bot', channelId: '@gone', status: 'disconnected' },
      ]);

      const res = await call('/accounts');

      const payload = res.json.mock.calls[0][0] as { accounts: Array<Record<string, unknown>>; limits: unknown };
      expect(payload.accounts).toHaveLength(1);
      expect(payload.accounts[0]).toMatchObject({ botUsername: 'active_bot', id: `${USER_ID}_111_@active` });
      expect(payload.limits).toEqual({ current: 0, limit: 5, canAddMore: true });
    });
  });

  describe('POST /publish', () => {
    beforeEach(() => {
      mockDAO.getTelegramAccount.mockResolvedValue(activeAccount(ACCOUNT_ID, '2024-01-01'));
      mockDAO.getUserTelegramAccounts.mockResolvedValue([activeAccount(ACCOUNT_ID, '2024-01-01')]);
      mockDAO.getTelegramToken.mockResolvedValue('bot-token-123');
    });

    it('sends text, updates sync time, and returns the t.me permalink', async () => {
      mockClient.sendMessage.mockResolvedValue({ message_id: 1001, date: 1700000000 });

      const res = await call('/publish', { accountId: ACCOUNT_ID, text: 'Hello Telegram!' });

      expect(mockClient.sendMessage).toHaveBeenCalledWith(
        'bot-token-123',
        '@testchannel',
        'Hello Telegram!',
        expect.objectContaining({ parseMode: 'Markdown' }),
      );
      expect(mockDAO.updateTelegramAccountSyncTime).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          message: expect.objectContaining({ id: '1001', url: 'https://t.me/testchannel/1001' }),
        }),
      );
    });

    it('captions the first media item and reports failed extra media as warnings', async () => {
      mockClient.sendPhoto.mockResolvedValueOnce({ message_id: 1003, date: 1700000000 });
      mockClient.sendVideo.mockRejectedValueOnce(new Error('upload failed'));

      const res = await call('/publish', {
        accountId: ACCOUNT_ID,
        text: 'Multiple media',
        media: [
          { url: 'https://example.com/1.jpg', type: 'photo' },
          { url: 'https://example.com/2.mp4', type: 'video' },
        ],
      });

      expect(mockClient.sendPhoto).toHaveBeenCalledWith(
        'bot-token-123', '@testchannel', 'https://example.com/1.jpg', 'Multiple media', expect.any(Object),
      );
      expect(mockClient.sendMessage).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, warnings: expect.objectContaining({ failedMedia: 1 }) }),
      );
    });

    it.each([
      ['missing', null],
      ["owned by another user", { ...activeAccount(ACCOUNT_ID, '2024-01-01'), userId: OTHER_USER_ID }],
    ])('returns 404 when the account is %s', async (_label: string, account: Record<string, unknown> | null) => {
      mockDAO.getTelegramAccount.mockResolvedValue(account);

      const res = await call('/publish', { accountId: ACCOUNT_ID, text: 'Hello' });

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'ACCOUNT_NOT_FOUND' }));
      expect(mockClient.sendMessage).not.toHaveBeenCalled();
    });

    it('blocks publishing from accounts beyond the plan limit (newest connected first to be blocked)', async () => {
      const olderId = `${USER_ID}_111_@older`;
      const newerId = ACCOUNT_ID;
      mockDAO.getChannelAccountLimits.mockResolvedValue({ current: 2, limit: 1, canAddMore: false });
      mockDAO.getUserTelegramAccounts.mockResolvedValue([
        activeAccount(newerId, '2024-06-01'),
        activeAccount(olderId, '2024-01-01'),
      ]);

      const blocked = await call('/publish', { accountId: newerId, text: 'Hello' });
      expect(blocked.status).toHaveBeenCalledWith(403);
      expect(blocked.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'QUOTA_EXCEEDED' }));
      expect(mockClient.sendMessage).not.toHaveBeenCalled();

      mockDAO.getTelegramAccount.mockResolvedValue(activeAccount(olderId, '2024-01-01'));
      mockClient.sendMessage.mockResolvedValue({ message_id: 5, date: 1700000000 });
      const allowed = await call('/publish', { accountId: olderId, text: 'Hello' });
      expect(allowed.status).not.toHaveBeenCalled();
      expect(mockClient.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('asks the user to reconnect when the bot token is missing', async () => {
      mockDAO.getTelegramToken.mockResolvedValue(null);

      const res = await call('/publish', { accountId: ACCOUNT_ID, text: 'Hello' });

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'TOKEN_NOT_FOUND' }));
    });
  });

  describe('POST /set-primary', () => {
    it('sets primary only for the owner', async () => {
      mockDAO.getTelegramAccount.mockResolvedValue({ userId: OTHER_USER_ID });
      const denied = await call('/set-primary', { accountId: ACCOUNT_ID });
      expect(denied.status).toHaveBeenCalledWith(404);
      expect(mockDAO.setPrimaryTelegramAccount).not.toHaveBeenCalled();

      mockDAO.getTelegramAccount.mockResolvedValue({ userId: USER_ID });
      const ok = await call('/set-primary', { accountId: ACCOUNT_ID });
      expect(mockDAO.setPrimaryTelegramAccount).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID);
      expect(ok.json).toHaveBeenCalledWith({ success: true });
    });
  });

  describe('admin impersonation', () => {
    const ADMIN_ID = 'adminUser12345678901234';

    it('lists, publishes and disconnects as the impersonated user', async () => {
      mockDAO.getUserTelegramAccounts.mockResolvedValue([activeAccount(ACCOUNT_ID, '2024-01-01')]);
      mockDAO.getTelegramAccount.mockResolvedValue(activeAccount(ACCOUNT_ID, '2024-01-01'));
      mockDAO.getTelegramToken.mockResolvedValue('bot-token-123');
      mockClient.sendMessage.mockResolvedValue({ message_id: 7, date: 1700000000 });

      await call('/accounts', {}, ADMIN_ID, USER_ID);
      expect(mockDAO.getUserTelegramAccounts).toHaveBeenCalledWith(USER_ID);

      const published = await call('/publish', { accountId: ACCOUNT_ID, text: 'Hi' }, ADMIN_ID, USER_ID);
      expect(published.status).not.toHaveBeenCalled();
      expect(mockDAO.getTelegramToken).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID);

      const removed = await call('/disconnect', { accountId: ACCOUNT_ID }, ADMIN_ID, USER_ID);
      expect(removed.status).not.toHaveBeenCalled();
      expect(mockDAO.removeTelegramAccount).toHaveBeenCalledWith(USER_ID, ACCOUNT_ID);
    });
  });

  describe('message links', () => {
    beforeEach(() => {
      mockDAO.getUserTelegramAccounts.mockResolvedValue([activeAccount(ACCOUNT_ID, '2024-01-01')]);
      mockDAO.getTelegramToken.mockResolvedValue('bot-token-123');
      mockClient.sendMessage.mockResolvedValue({ message_id: 42, date: 1700000000 });
    });

    it('links to a private channel with the /c/ form and without -100', async () => {
      mockDAO.getTelegramAccount.mockResolvedValue({
        ...activeAccount(ACCOUNT_ID, '2024-01-01'), channelId: '-1001234567890', channelUsername: undefined,
      });

      const res = await call('/publish', { accountId: ACCOUNT_ID, text: 'Hi' });

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.objectContaining({ url: 'https://t.me/c/1234567890/42' }),
      }));
    });
  });
});
