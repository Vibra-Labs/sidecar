import aiAnalysisService from '../../services/aiAnalysisService';
import { auth } from '../../firebase';

describe('aiAnalysisService.scheduleGeneratedPosts errors', () => {
  beforeEach(() => {
    auth.currentUser = { getIdToken: jest.fn().mockResolvedValue('token') };
    global.fetch = jest.fn();
  });

  afterEach(() => {
    auth.currentUser = null;
  });

  test('keeps the API error code and limit fields on the thrown error', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      json: async () => ({
        success: false,
        code: 'FREE_TIER_SCHEDULE_LIMIT',
        error: 'Free plan allows 5 scheduled posts at a time',
        limit: 5,
        current: 5,
      }),
    });

    await expect(aiAnalysisService.scheduleGeneratedPosts([{ id: 'p1' }])).rejects.toMatchObject({
      code: 'FREE_TIER_SCHEDULE_LIMIT',
      limit: 5,
      current: 5,
      message: 'Free plan allows 5 scheduled posts at a time',
    });
  });
});
