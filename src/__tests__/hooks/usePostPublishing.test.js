import { renderHook, act } from '@testing-library/react';
import { notifications } from '@mantine/notifications';
import { usePostPublishing } from '../../hooks/usePostPublishing';
import aiAnalysisService from '../../services/aiAnalysisService';
import analyticsService from '../../services/analyticsService';
import progressTrackingService from '../../services/progressTracking';

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn(), hide: jest.fn(), update: jest.fn() },
}));
jest.mock('../../services/aiAnalysisService', () => ({
  __esModule: true,
  default: { scheduleGeneratedPosts: jest.fn() },
}));
jest.mock('../../services/mediaUploadService', () => ({ __esModule: true, default: {} }));
jest.mock('../../services/progressTracking', () => ({
  __esModule: true,
  default: { hasScheduledAnyPost: jest.fn(), trackMilestone: jest.fn(), trackAppUsage: jest.fn() },
}));

function buildParams(overrides = {}) {
  return {
    t: (key, opts) => opts?.defaultValue || key,
    currentUser: { uid: 'u1' },
    postData: { text: 'Hello world', images: [], video: null },
    setPostData: jest.fn(),
    selectedAccountIds: new Set(['acc1']),
    threadsAccounts: [{ accountId: 'acc1', channelType: 'threads' }],
    scheduleMode: 'now',
    scheduledFor: null,
    customizationMode: false,
    getTextForPlatform: () => 'Hello world',
    platformIncludesMedia: () => true,
    engagementPrediction: null,
    showCelebration: jest.fn(),
    onClose: jest.fn(),
    onPostCreated: jest.fn(),
    CHANNEL_TYPES: { THREADS: 'threads' },
    CHANNEL_CONFIG: { threads: { maxLength: 500, name: 'Threads' } },
    ...overrides,
  };
}

async function publish(overrides) {
  const hook = renderHook(() => usePostPublishing(buildParams(overrides)));
  await act(async () => {
    await hook.result.current.handlePublish();
  });
  return hook;
}

describe('usePostPublishing', () => {
  beforeEach(() => {
    aiAnalysisService.scheduleGeneratedPosts.mockResolvedValue({ success: true });
  });

  describe('free plan schedule limit', () => {
    test('exposes limitReached instead of a generic failure toast', async () => {
      const limitError = Object.assign(new Error('Free plan allows 5 scheduled posts at a time'), {
        code: 'FREE_TIER_SCHEDULE_LIMIT',
      });
      aiAnalysisService.scheduleGeneratedPosts.mockRejectedValue(limitError);

      const { result } = await publish({ scheduleMode: 'schedule', scheduledFor: new Date(Date.now() + 86400000) });

      expect(result.current.limitReached).toBe('scheduledPosts');
      expect(notifications.show).not.toHaveBeenCalledWith(expect.objectContaining({ color: 'red' }));

      act(() => result.current.clearLimitReached());
      expect(result.current.limitReached).toBeNull();
    });
  });

  describe('email verification gate', () => {
    test('blocks publishing and offers a resend when verification is required', async () => {
      const resendVerificationEmail = jest.fn().mockResolvedValue(true);

      await publish({ emailVerificationRequired: true, resendVerificationEmail });

      expect(aiAnalysisService.scheduleGeneratedPosts).not.toHaveBeenCalled();
      const shown = notifications.show.mock.calls[0][0];
      expect(shown.title).toBe('Verify your email to publish');
      await act(async () => {
        await shown.onClick();
      });
      expect(resendVerificationEmail).toHaveBeenCalledTimes(1);
    });

    test('verified users publish without the prompt', async () => {
      await publish({ emailVerificationRequired: false });

      expect(aiAnalysisService.scheduleGeneratedPosts).toHaveBeenCalledTimes(1);
      expect(notifications.show).not.toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Verify your email to publish' })
      );
    });
  });

  describe('first post activation event', () => {
    test.each([
      ['no posts before', false, 1],
      ['earlier posts', true, 0],
    ])('with %s (had posts: %p) it fires %p time(s)', async (_label, hadPosts, expectedCalls) => {
      progressTrackingService.hasScheduledAnyPost.mockResolvedValue(hadPosts);
      await publish();
      expect(analyticsService.trackFirstPostCreated).toHaveBeenCalledTimes(expectedCalls);
    });

    test('does not fire when post history cannot be read', async () => {
      progressTrackingService.hasScheduledAnyPost.mockRejectedValue(new Error('offline'));
      await publish();
      expect(analyticsService.trackFirstPostCreated).not.toHaveBeenCalled();
    });
  });
});
