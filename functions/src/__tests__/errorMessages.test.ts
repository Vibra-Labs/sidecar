/**
 * Friendly publish-failure messages stored on failed posts (failureReason) and shown to users.
 * We assert the guidance category (retry / reconnect / shorten / upgrade), not exact copy.
 */
import { formatFriendlyError, getFriendlyErrorMessage } from '../utils/errorMessages';

describe('getFriendlyErrorMessage', () => {
  test.each([
    ['MASTODON_POST_FAILED: 503', true, /temporarily unavailable/],
    ['Error: 502', true, /connectivity/],
    ['Error: 429', true, /Too many requests/],
    ['RATE_LIMITED', true, /limited/],
    ['ECONNRESET', true, /Network/],
    ['MASTODON_MEDIA_UPLOAD_FAILED', true, /upload media/],
    ['MASTODON_TOKEN_INVALID', false, /expired/],
    ['NO_MASTODON_TOKEN', false, /reconnect/],
    ['ACCOUNT_NOT_FOUND', false, /could not be found/],
    ['MASTODON_POST_TOO_LONG', false, /character limit/],
    ['QUOTA_EXCEEDED', false, /account limit/],
    ['Some random error', false, /Failed to publish/],
  ])('%s -> retryable=%s', (error, retryable, messagePattern) => {
    const friendly = getFriendlyErrorMessage(error);

    expect(friendly.shouldRetry).toBe(retryable);
    expect(friendly.message).toMatch(messagePattern);
  });

  test('a status code wins over the error type (upload failing with 500 is a server error)', () => {
    expect(getFriendlyErrorMessage('MASTODON_MEDIA_UPLOAD_FAILED: 500').message).toMatch(/internal error/);
  });
});

describe('formatFriendlyError', () => {
  test('names the platform and includes the next step', () => {
    expect(formatFriendlyError(new Error('MASTODON_POST_FAILED: 503'), 'mastodon'))
      .toMatch(/^Mastodon is temporarily unavailable\..*retry automatically/);
    expect(formatFriendlyError('NO_MASTODON_TOKEN', 'mastodon')).toMatch(/Settings/);
  });
});
