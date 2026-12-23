import { getCountFromServer, setDoc, updateDoc, limit, increment } from 'firebase/firestore';
import progressTrackingService from '../../services/progressTracking';

describe('progressTrackingService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    increment.mockImplementation((n) => ({ increment: n }));
  });

  describe('hasScheduledAnyPost', () => {
    test.each([
      [0, false],
      [1, true],
    ])('with %p posts on record returns %p', async (count, expected) => {
      getCountFromServer.mockResolvedValue({ data: () => ({ count }) });
      await expect(progressTrackingService.hasScheduledAnyPost('user-1')).resolves.toBe(expected);
      // Only needs to know whether one exists
      expect(limit).toHaveBeenCalledWith(1);
    });
  });

  test('trackAppUsage creates the progress record if missing and increments atomically', async () => {
    await progressTrackingService.trackAppUsage('user-1', 'totalScheduledPosts', 3);

    expect(updateDoc).not.toHaveBeenCalled();
    const [, data, options] = setDoc.mock.calls[0];
    expect(options).toEqual({ merge: true });
    expect(data.appUsageStats.totalScheduledPosts).toEqual({ increment: 3 });
  });

  test('trackMilestone creates the progress record if missing', async () => {
    await progressTrackingService.trackMilestone('user-1', 'firstScheduledPost');

    expect(updateDoc).not.toHaveBeenCalled();
    const [, data, options] = setDoc.mock.calls[0];
    expect(options).toEqual({ merge: true });
    expect(data.milestones.firstScheduledPost).toBe(true);
  });
});
