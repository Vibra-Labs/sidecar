import { getAuth } from 'firebase/auth';
import { threadsApiService } from '../../services/threadsApi';

jest.mock('firebase/auth', () => ({
  getAuth: jest.fn(),
}));

jest.mock('../../services/api', () => ({
  getApiBaseUrl: () => 'http://api.test',
}));

describe('threadsApiService error handling', () => {
  beforeEach(() => {
    getAuth.mockReturnValue({ currentUser: { getIdToken: jest.fn().mockResolvedValue('token') } });
  });

  afterEach(() => {
    delete global.fetch;
  });

  test('keeps the server error code on the thrown error', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ code: 'TOKEN_EXPIRED', message: 'Access token expired and refresh failed.' }),
    });

    await expect(threadsApiService.syncPosts('acc1', 90)).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
      status: 401,
      message: 'Access token expired and refresh failed.',
    });
  });
});
