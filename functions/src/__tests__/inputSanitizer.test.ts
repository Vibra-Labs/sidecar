/**
 * Sanitizers applied to Telegram input (bot tokens/channel IDs from users, bot/channel
 * info from the Telegram API that we store and render, and outgoing message content).
 */
import {
  sanitizeTelegramBotInfo,
  sanitizeTelegramChannelId,
  sanitizeTelegramChannelInfo,
  sanitizeTelegramContent,
  validateBotTokenFormat,
  validateMediaUrl,
} from '../utils/inputSanitizer';

const VALID_HASH = 'ABCdefGHIjklMNOpqrsTUVwxyz-123456789'; // 36 chars

describe('validateBotTokenFormat', () => {
  test.each([
    [`123456789:${VALID_HASH}`, true],
    [`1234567:${VALID_HASH}`, false], // bot id too short
    ['123456789:ABC', false], // hash too short
    [`123456789:${VALID_HASH}<script>`, false],
    [`123456789:${VALID_HASH} extra`, false],
    ['', false],
    [null, false],
  ])('%s -> %s', (token, expected) => {
    expect(validateBotTokenFormat(token)).toBe(expected);
  });
});

describe('sanitizeTelegramChannelId', () => {
  test.each([
    ['@my_channel_123', '@my_channel_123'],
    ['-1001234567890', '-1001234567890'],
    ['@channel<script>', '@channelscript'],
    ['@' + 'a'.repeat(100), '@' + 'a'.repeat(32)],
    ['12-34', '1234'], // minus only allowed as a leading sign
    ['@', ''],
    ['plainname', ''],
    [undefined, ''],
  ])('%s -> %s', (input, expected) => {
    expect(sanitizeTelegramChannelId(input)).toBe(expected);
  });
});

describe('Telegram API data stored for display', () => {
  test('channel title has tags stripped and HTML special chars encoded', () => {
    const channel = sanitizeTelegramChannelInfo({
      id: -100123,
      title: '<img src=x onerror=alert(1)>Tom & "Jerry\'s"<script>alert(1)</script>',
      username: 'chan<b>nel',
    });

    expect(channel).toEqual({
      id: '-100123',
      title: 'Tom &amp; &quot;Jerry&#x27;s&quot;alert(1)',
      username: '@chanbnel',
    });
  });

  test('bot info keeps only a numeric id and a safe username', () => {
    expect(sanitizeTelegramBotInfo({ id: '42abc', username: '@my_bot"><' })).toEqual({ id: 42, username: '@my_bot' });
    expect(sanitizeTelegramBotInfo({ id: -5 })).toEqual({ id: 0, username: '' });
  });
});

describe('sanitizeTelegramContent', () => {
  test('keeps user formatting and newlines but strips control characters', () => {
    expect(sanitizeTelegramContent('  *Bold* _it_\nline 2\x00\x07  ')).toBe('*Bold* _it_\nline 2');
  });

  test.each([
    [undefined, 4096],
    [1024, 1024], // photo/video captions
  ])('truncates to the Telegram limit (maxLength=%s)', (maxLength, expected) => {
    expect(sanitizeTelegramContent('a'.repeat(5000), maxLength)).toHaveLength(expected);
  });
});

describe('validateMediaUrl', () => {
  test.each([
    ['https://cdn.example.com/a.png', true],
    ['http://example.com/a.jpg', true],
    ['https://localhost/a.jpg', false],
    ['https://127.0.0.1/a.jpg', false],
    ['file:///etc/passwd', false],
    ['javascript:alert(1)', false],
    ['not-a-url', false],
    [null, false],
  ])('%s -> %s', (url, expected) => {
    expect(validateMediaUrl(url)).toBe(expected);
  });
});
