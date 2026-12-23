import { getAuth } from 'firebase/auth';
import telegramApiService from '../../services/telegramApi';

jest.mock('firebase/auth', () => ({ getAuth: jest.fn() }));

// Like a real fetch Response, the body can only be read once
const bodyResponse = (status, text, contentType) => {
  let used = false;
  const read = async () => {
    if (used) throw new TypeError('Body has already been consumed.');
    used = true;
    return text;
  };
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'status text',
    headers: new Headers({ 'content-type': contentType }),
    text: read,
    json: async () => JSON.parse(await read()),
  };
};

const jsonResponse = (status, body) => bodyResponse(status, JSON.stringify(body), 'application/json');

describe('telegramApiService', () => {
  let user;

  beforeEach(() => {
    user = { getIdToken: jest.fn().mockResolvedValue('token') };
    getAuth.mockReturnValue({ currentUser: user });
    global.fetch = jest.fn().mockResolvedValue(jsonResponse(200, { success: true }));
    window.sessionStorage.getItem.mockReturnValue(null);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  test('sends the impersonation session header when an admin is impersonating', async () => {
    window.sessionStorage.getItem.mockImplementation((key) =>
      key === 'impersonation' ? JSON.stringify({ sessionId: 'session-7' }) : null
    );

    await telegramApiService.setPrimaryAccount('tg1');

    const { headers } = global.fetch.mock.calls[0][1];
    expect(headers['x-impersonation-session']).toBe('session-7');
    expect(headers.Authorization).toBe('Bearer token');
  });

  test('omits the impersonation header otherwise', async () => {
    await telegramApiService.setPrimaryAccount('tg1');
    expect(global.fetch.mock.calls[0][1].headers).not.toHaveProperty('x-impersonation-session');
  });

  test('rejects when signed out', async () => {
    getAuth.mockReturnValue({ currentUser: null });
    await expect(telegramApiService.connectAccount('t', '@c')).rejects.toThrow('User not authenticated');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('tells the user to refresh when the ID token cannot be refreshed', async () => {
    user.getIdToken.mockRejectedValue(new Error('Token expired'));
    await expect(telegramApiService.connectAccount('t', '@c')).rejects.toThrow(
      'Authentication token expired. Please refresh the page.'
    );
  });

  test('connect failures surface the server message', async () => {
    global.fetch.mockResolvedValue(jsonResponse(400, { error: 'Invalid bot token' }));
    await expect(telegramApiService.connectAccount('bad', '@c', true)).rejects.toThrow('Invalid bot token');
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ botToken: 'bad', channelId: '@c', isPrimary: true });
  });

  test('a non-JSON error page is read once and reported as a network error', async () => {
    global.fetch.mockResolvedValue(bodyResponse(502, '<!DOCTYPE html><html>Bad gateway</html>', 'text/html'));
    await expect(telegramApiService.setPrimaryAccount('tg1')).rejects.toThrow('Network error - could not parse response');
    expect(console.error).toHaveBeenCalledWith('Non-JSON error response:', expect.stringContaining('Bad gateway'));
  });

  test('a 404 means the Telegram API is not deployed', async () => {
    global.fetch.mockResolvedValue(jsonResponse(404, {}));
    await expect(telegramApiService.setPrimaryAccount('tg1')).rejects.toThrow('Telegram API not available');
  });

  describe('getAccounts', () => {
    test('derives canAddMore from the account limit', async () => {
      global.fetch.mockResolvedValue(jsonResponse(200, { accounts: [{ id: 'a' }, { id: 'b' }], limits: { limit: 2 } }));
      expect((await telegramApiService.getAccounts()).limits).toEqual({ current: 2, limit: 2, canAddMore: false });
    });

    test('degrades to an empty list so the channel list still renders', async () => {
      global.fetch.mockResolvedValue(jsonResponse(500, { error: 'boom' }));
      expect(await telegramApiService.getAccounts()).toEqual({
        accounts: [],
        limits: { current: 0, limit: 1, canAddMore: true },
      });
    });
  });
});
