import { getDocs, updateDoc } from 'firebase/firestore';
import { apiService } from '../../services/api';
import { auth } from '../../firebase';

const jsonResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: 'status text',
  headers: new Headers({ 'content-type': 'application/json' }),
  json: jest.fn().mockResolvedValue(body),
});

const setImpersonation = (sessionId) => {
  window.sessionStorage.getItem.mockImplementation((key) =>
    key === 'impersonation' && sessionId ? JSON.stringify({ sessionId }) : null
  );
};

describe('apiService', () => {
  beforeEach(() => {
    auth.currentUser = { uid: 'user-1', getIdToken: jest.fn().mockResolvedValue('token') };
    getDocs.mockResolvedValue({ docs: [] });
    global.fetch = jest.fn();
    setImpersonation(null);
  });

  afterEach(() => {
    auth.currentUser = null;
  });

  describe('getBrandProfile', () => {
    test('calls /brand/profile once, without a doubled /api', async () => {
      global.fetch.mockResolvedValue(jsonResponse(200, { success: true, data: { voice: 'friendly' } }));

      const profile = await apiService.getBrandProfile('user-1', 'set 1');

      const [url] = global.fetch.mock.calls[0];
      expect(url).toMatch(/\/brand\/profile\/user-1\?brandSetId=set%201&t=\d+$/);
      expect(url).not.toContain('/api/api/');
      expect(profile).toEqual({ voice: 'friendly' });
    });

    test('returns null when the user has no profile yet', async () => {
      global.fetch.mockResolvedValue(jsonResponse(404, { error: 'Brand profile not found' }));
      await expect(apiService.getBrandProfile('user-1')).resolves.toBeNull();
    });
  });

  describe('impersonation header', () => {
    test('is sent when an admin impersonation session is active', async () => {
      setImpersonation('session-42');
      global.fetch.mockResolvedValue(jsonResponse(200, { success: true }));

      await apiService.saveBrandProfile({ voice: 'friendly' });

      const [, options] = global.fetch.mock.calls[0];
      expect(options.headers['x-impersonation-session']).toBe('session-42');
      expect(options.headers.Authorization).toBe('Bearer token');
    });

    test('is omitted without an impersonation session', async () => {
      global.fetch.mockResolvedValue(jsonResponse(200, { success: true }));

      await apiService.saveBrandProfile({ voice: 'friendly' });

      expect(global.fetch.mock.calls[0][1].headers).not.toHaveProperty('x-impersonation-session');
    });
  });

  describe('error handling', () => {
    test('saveBrandProfile surfaces the server error with its status', async () => {
      global.fetch.mockResolvedValue(jsonResponse(403, { error: 'Brand sets require Pro' }));
      await expect(apiService.saveBrandProfile({})).rejects.toThrow('HTTP 403: Brand sets require Pro');
    });

    test('saveBrandProfile rejects when signed out without calling the API', async () => {
      auth.currentUser = null;
      await expect(apiService.saveBrandProfile({})).rejects.toThrow('Not authenticated');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test('deleteGeneratedPost falls back to a soft delete when the API returns 404', async () => {
      global.fetch.mockResolvedValue(jsonResponse(404, { message: 'Not found' }));
      updateDoc.mockResolvedValue();

      const result = await apiService.deleteGeneratedPost('post-1', { userId: 'user-1' });

      expect(result).toEqual({ success: true, fallback: true });
      expect(updateDoc).toHaveBeenCalledWith(undefined, { status: 'deleted' });
    });

    test.each([403, 500])('deleteGeneratedPost surfaces HTTP %p without a local soft delete', async (status) => {
      global.fetch.mockResolvedValue(jsonResponse(status, { message: 'Server said no' }));

      await expect(apiService.deleteGeneratedPost('post-1', { userId: 'user-1' })).rejects.toThrow('Server said no');
      expect(updateDoc).not.toHaveBeenCalled();
    });

    test('deleteGeneratedPost surfaces network errors without a local soft delete', async () => {
      global.fetch.mockRejectedValue(new Error('Network down'));

      await expect(apiService.deleteGeneratedPost('post-1', { userId: 'user-1' })).rejects.toThrow('Network down');
      expect(updateDoc).not.toHaveBeenCalled();
    });

    test('deleteGeneratedPost rethrows the API error when no fallback is possible', async () => {
      global.fetch.mockResolvedValue(jsonResponse(500, { message: 'Delete exploded' }));
      await expect(apiService.deleteGeneratedPost('post-1')).rejects.toThrow('Delete exploded');
    });
  });

  test('calculateEngagementScore weights replies x2, reposts x3 and boosts by engagement rate', () => {
    // (10 + 2*2 + 1*3) * (1 + 13/100) = 19.21
    expect(apiService.calculateEngagementScore({ likes: 10, replies: 2, reposts: 1, views: 100 })).toBe(19.21);
    expect(apiService.calculateEngagementScore({})).toBe(0);
  });
});
