import followerTrackingService from '../../services/followerTracking';

jest.mock('firebase/auth', () => ({ getAuth: jest.fn() }));
jest.mock('../../services/api', () => ({ getApiBaseUrl: () => 'http://localhost' }));

describe('followerTrackingService.calculateGrowthMetrics', () => {
  it('measures change from the oldest snapshot in the period, not the newest', () => {
    const history = [
      { date: '2024-01-07T00:00:00.000Z', count: 118 },
      { date: '2024-01-01T00:00:00.000Z', count: 100 },
      { date: '2024-01-04T00:00:00.000Z', count: 110 },
    ];

    const result = followerTrackingService.calculateGrowthMetrics(history, 120);

    expect(result.change).toBe(20);
    expect(result.percentChange).toBe(20);
    expect(result.trend).toBe('up');
  });
});
