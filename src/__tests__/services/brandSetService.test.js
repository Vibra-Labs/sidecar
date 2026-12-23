import brandSetService from '../../services/brandSetService';
import { getApiBaseUrl } from '../../services/api';
import { auth } from '../../firebase';

const response = (ok, body) => ({ ok, json: jest.fn().mockResolvedValue(body) });

describe('brandSetService', () => {
  beforeEach(() => {
    auth.currentUser = { getIdToken: jest.fn().mockResolvedValue('token') };
    global.fetch = jest.fn();
  });

  afterEach(() => {
    auth.currentUser = null;
  });

  test('refuses to call the API when signed out', async () => {
    auth.currentUser = null;
    await expect(brandSetService.getBrandSets()).rejects.toThrow('User not authenticated');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('surfaces the server message, e.g. the brand set limit', async () => {
    global.fetch.mockResolvedValue(response(false, { message: 'Cannot create more brand sets' }));
    await expect(brandSetService.createBrandSet({ name: 'Test' })).rejects.toThrow('Cannot create more brand sets');
  });

  test('falls back to a generic message when the error body is not JSON', async () => {
    global.fetch.mockResolvedValue({ ok: false, json: jest.fn().mockRejectedValue(new Error('bad json')) });
    await expect(brandSetService.deleteBrandSet('set-1')).rejects.toThrow('Failed to delete brand set');
  });

  test('assignAccount posts the channel type to the account slot', async () => {
    global.fetch.mockResolvedValue(response(true, { success: true }));

    await brandSetService.assignAccount('set-1', 'acc-9', 'bluesky');

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toMatch(/\/brand-sets\/set-1\/assign\/acc-9$/);
    expect(options).toMatchObject({ method: 'POST', body: JSON.stringify({ channelType: 'bluesky' }) });
    expect(options.headers.Authorization).toBe('Bearer token');
  });

  test('uses the shared API base URL', async () => {
    global.fetch.mockResolvedValue(response(true, { brandSets: [] }));

    await brandSetService.getBrandSets();

    expect(global.fetch.mock.calls[0][0]).toBe(`${getApiBaseUrl()}/brand-sets`);
  });

  test('sends the impersonation header when an admin session is active', async () => {
    window.sessionStorage.getItem.mockImplementation((key) =>
      key === 'impersonation' ? JSON.stringify({ sessionId: 'session-42' }) : null
    );
    global.fetch.mockResolvedValue(response(true, { brandSets: [] }));

    await brandSetService.getBrandSets();

    expect(global.fetch.mock.calls[0][1].headers['x-impersonation-session']).toBe('session-42');
  });
});
