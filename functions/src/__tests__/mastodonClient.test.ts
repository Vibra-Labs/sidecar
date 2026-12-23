import { MastodonClient } from '../clients/mastodonClient';

jest.mock('../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

global.fetch = jest.fn();
const mockFetch = fetch as jest.MockedFunction<typeof fetch>;

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }) as Response;
const fail = (status: number): Response =>
  ({ ok: false, status, text: async () => 'error' }) as Response;

const headersOf = (callIndex: number): Record<string, string> =>
  (mockFetch.mock.calls[callIndex][1] as { headers: Record<string, string> }).headers;

describe('MastodonClient.postStatus', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends the same Idempotency-Key on every retry so a retry cannot double-post', async () => {
    mockFetch
      .mockResolvedValueOnce(fail(503))
      .mockResolvedValueOnce(ok({ id: '1', url: 'https://mastodon.social/@me/1' }));

    const promise = new MastodonClient().postStatus('mastodon.social', 'token', { status: 'Hello' });
    await jest.runAllTimersAsync();
    const status = await promise;

    expect(status.id).toBe('1');
    expect(mockFetch).toHaveBeenCalledTimes(2);
    const firstKey = headersOf(0)['Idempotency-Key'];
    expect(firstKey).toEqual(expect.any(String));
    expect(firstKey.length).toBeGreaterThan(0);
    expect(headersOf(1)['Idempotency-Key']).toBe(firstKey);
  });

  it('uses a different key for separate publish calls', async () => {
    mockFetch.mockResolvedValue(ok({ id: '1' }));
    const client = new MastodonClient();

    await client.postStatus('mastodon.social', 'token', { status: 'One' });
    await client.postStatus('mastodon.social', 'token', { status: 'Two' });

    expect(headersOf(0)['Idempotency-Key']).not.toBe(headersOf(1)['Idempotency-Key']);
  });
});
