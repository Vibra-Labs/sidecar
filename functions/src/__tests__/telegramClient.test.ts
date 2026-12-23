/**
 * TelegramClient tests: error-code mapping, request payloads (sanitization,
 * media URL validation), admin detection, and publish() partial-failure handling.
 */

import { TelegramClient } from '../clients/telegramClient';
import { TelegramCredentials } from '../types/channel';

// Client arms a 30s abort timer per request; fake timers keep Jest from hanging on them.
jest.useFakeTimers();

const mockFetch: jest.Mock = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

const BOT_TOKEN = 'test_bot_token_123';
const CHAT_ID = '@testchannel';
const credentials: TelegramCredentials = { type: 'telegram', botToken: BOT_TOKEN, channelId: CHAT_ID };

function okResponse(result: Record<string, unknown>): { ok: true; json: () => Promise<unknown> } {
  return { ok: true, json: () => Promise.resolve({ ok: true, result }) };
}

function errorResponse(status: number): { ok: false; status: number } {
  return { ok: false, status };
}

interface SentRequest {
  url: string;
  body: Record<string, unknown>;
}

function sentRequest(callIndex: number): SentRequest {
  const [url, options] = mockFetch.mock.calls[callIndex] as [string, { body: string }];
  return { url, body: JSON.parse(options.body) as Record<string, unknown> };
}

describe('TelegramClient', () => {
  let client: TelegramClient;

  beforeEach(() => {
    client = new TelegramClient();
    mockFetch.mockReset();
  });

  describe('error mapping', () => {
    it.each([
      [401, 'TELEGRAM_INVALID_TOKEN'],
      [500, 'TELEGRAM_API_ERROR'],
    ])('getBotInfo maps HTTP %i to %s', async (status: number, code: string) => {
      mockFetch.mockResolvedValueOnce(errorResponse(status));
      await expect(client.getBotInfo(BOT_TOKEN)).rejects.toThrow(code);
    });

    it('getChat maps HTTP 400 to TELEGRAM_CHAT_NOT_FOUND', async () => {
      mockFetch.mockResolvedValueOnce(errorResponse(400));
      await expect(client.getChat(BOT_TOKEN, '@nonexistent')).rejects.toThrow('TELEGRAM_CHAT_NOT_FOUND');
    });

    it.each([
      ['sendMessage', 'TELEGRAM_SEND_FAILED', (c: TelegramClient) => c.sendMessage(BOT_TOKEN, CHAT_ID, 'hi')],
      ['sendPhoto', 'TELEGRAM_SEND_PHOTO_FAILED', (c: TelegramClient) => c.sendPhoto(BOT_TOKEN, CHAT_ID, 'https://example.com/p.jpg')],
      ['sendVideo', 'TELEGRAM_SEND_VIDEO_FAILED', (c: TelegramClient) => c.sendVideo(BOT_TOKEN, CHAT_ID, 'https://example.com/v.mp4')],
    ])('%s throws %s on API error', async (_name: string, code: string, call: (c: TelegramClient) => Promise<unknown>) => {
      mockFetch.mockResolvedValueOnce(errorResponse(400));
      await expect(call(client)).rejects.toThrow(code);
    });

    it('throws when Telegram returns ok:false inside a 200 response', async () => {
      mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ ok: false }) });
      await expect(client.sendMessage(BOT_TOKEN, CHAT_ID, 'hi')).rejects.toThrow('TELEGRAM_SEND_FAILED');
    });
  });

  describe('sendMessage', () => {
    it('posts sanitized text and maps options to Bot API fields', async () => {
      mockFetch.mockResolvedValueOnce(okResponse({ message_id: 123 }));

      await client.sendMessage(BOT_TOKEN, CHAT_ID, '  Hello\0 \x07world  ', {
        parseMode: 'MarkdownV2',
        disableWebPagePreview: true,
        disableNotification: true,
      });

      const { url, body } = sentRequest(0);
      expect(url).toBe(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`);
      expect(body).toEqual({
        chat_id: CHAT_ID,
        text: 'Hello world',
        parse_mode: 'MarkdownV2',
        disable_web_page_preview: true,
        disable_notification: true,
      });
    });

    it('truncates text to Telegram 4096-char limit', async () => {
      mockFetch.mockResolvedValueOnce(okResponse({ message_id: 1 }));
      await client.sendMessage(BOT_TOKEN, CHAT_ID, 'a'.repeat(5000));
      expect((sentRequest(0).body.text as string).length).toBe(4096);
    });
  });

  describe('media', () => {
    it.each([
      ['sendPhoto', 'photo'],
      ['sendVideo', 'video'],
    ] as const)('%s sends media URL and truncates caption to 1024 chars', async (method, field) => {
      mockFetch.mockResolvedValueOnce(okResponse({ message_id: 7 }));
      const mediaUrl = `https://example.com/${field}`;

      await client[method](BOT_TOKEN, CHAT_ID, mediaUrl, 'c'.repeat(2000));

      const { url, body } = sentRequest(0);
      expect(url).toContain(`/${method}`);
      expect(body[field]).toBe(mediaUrl);
      expect((body.caption as string).length).toBe(1024);
    });

    it.each([
      'file:///etc/passwd',
      'http://localhost/a.jpg',
      'http://127.0.0.1/a.jpg',
      'javascript:alert(1)',
      'not a url',
    ])('rejects unsafe media URL %s without calling Telegram', async (badUrl: string) => {
      await expect(client.sendPhoto(BOT_TOKEN, CHAT_ID, badUrl)).rejects.toThrow('INVALID_MEDIA_URL');
      await expect(client.sendVideo(BOT_TOKEN, CHAT_ID, badUrl)).rejects.toThrow('INVALID_MEDIA_URL');
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('testConnection', () => {
    it.each([
      ['administrator', true],
      ['creator', true],
      ['member', false],
      ['left', false],
    ])('bot with status %s → canPost=%s', async (status: string, canPost: boolean) => {
      mockFetch
        .mockResolvedValueOnce(okResponse({ id: 123456789, is_bot: true, first_name: 'Bot', username: 'test_bot' }))
        .mockResolvedValueOnce(okResponse({ id: -1001234567890, type: 'channel', title: 'Test Channel' }))
        .mockResolvedValueOnce(okResponse({ user: { id: 123456789 }, status }));

      const result = await client.testConnection(BOT_TOKEN, CHAT_ID);

      expect(result.canPost).toBe(canPost);
      expect(result.botInfo.username).toBe('test_bot');
      // Membership must be checked for the bot's own id in the target channel
      expect(sentRequest(2).body).toEqual({ chat_id: CHAT_ID, user_id: 123456789 });
    });
  });

  describe('publishText', () => {
    it('returns post id and a t.me permalink on success', async () => {
      mockFetch.mockResolvedValueOnce(okResponse({ message_id: 123 }));

      const result = await client.publishText(credentials, 'user-123', 'Test post');

      expect(result).toEqual({ success: true, postId: '123', permalink: 'https://t.me/testchannel/123' });
    });

    it('returns success:false instead of throwing when Telegram rejects the post', async () => {
      mockFetch.mockResolvedValueOnce(errorResponse(400));

      const result = await client.publishText(credentials, 'user-123', 'Test post');

      expect(result.success).toBe(false);
      expect(result.error).toContain('TELEGRAM_SEND_FAILED');
    });
  });

  describe('publish with media', () => {
    it('captions only the first media item and reports failed extras as warnings', async () => {
      mockFetch
        .mockResolvedValueOnce(okResponse({ message_id: 10 }))
        .mockResolvedValueOnce(errorResponse(400))
        .mockResolvedValueOnce(okResponse({ message_id: 12 }));

      const result = await client.publish(credentials, 'Caption', [
        { url: 'https://example.com/1.jpg', type: 'photo' },
        { url: 'https://example.com/2.mp4', type: 'video' },
        { url: 'https://example.com/3.jpg', type: 'photo' },
      ]);

      expect(result.success).toBe(true);
      expect(result.postId).toBe('10');
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings?.[0]).toContain('Media item 1 (video)');
      expect(sentRequest(0).body.caption).toBe('Caption');
      expect(sentRequest(1).body.caption).toBeUndefined();
    });

    it('fails the publish when the first (captioned) media item fails', async () => {
      mockFetch.mockResolvedValueOnce(errorResponse(400));

      const result = await client.publish(credentials, 'Caption', [{ url: 'https://example.com/1.jpg', type: 'photo' }]);

      expect(result.success).toBe(false);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('static validators', () => {
    it.each([
      ['1234567890:ABCdefGHIjklMNOpqrsTUVwxyz_1234567890', true],
      ['invalid_token', false],
      ['', false],
      ['123:short', false],
    ])('validateBotToken(%p) → %s', (token: string, expected: boolean) => {
      expect(TelegramClient.validateBotToken(token)).toBe(expected);
    });

    it.each([
      ['@mychannel', true],
      ['-1001234567890', true],
      ['1234567890', true],
      ['@ab', false],
      ['@', false],
      ['', false],
    ])('validateChannelId(%p) → %s', (channelId: string, expected: boolean) => {
      expect(TelegramClient.validateChannelId(channelId)).toBe(expected);
    });
  });
});
