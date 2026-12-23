import React, { ReactElement } from 'react';
import { render, RenderOptions } from '@testing-library/react-native';

import { DashboardStats, Post, ScheduledPost, ThreadsAccount } from '../../types';

// Custom render function (add providers to the wrapper here when components need them)
function customRender(
  ui: ReactElement,
  options?: Omit<RenderOptions, 'wrapper'>
): ReturnType<typeof render> {
  return render(ui, options);
}

// Re-export everything from testing-library
export * from '@testing-library/react-native';

// Override render with custom render
export { customRender as render };

// Mock data factories
export const mockPost = (overrides: Partial<Post> = {}): Post => ({
  id: 'test-post-1',
  text: 'This is a test post',
  status: 'published' as const,
  publishedAt: new Date().toISOString(),
  platform: 'threads',
  metrics: {
    likes: 10,
    replies: 2,
    reposts: 1,
    views: 100,
  },
  ...overrides,
});

export const mockScheduledPost = (overrides: Partial<ScheduledPost> = {}): ScheduledPost => ({
  id: 'test-scheduled-1',
  content: 'This is a scheduled post',
  status: 'pending' as const,
  scheduledFor: new Date(Date.now() + 86400000).toISOString(), // Tomorrow
  accountId: 'test-account-1',
  platform: 'threads',
  createdAt: new Date().toISOString(),
  ...overrides,
});

export const mockAccount = (overrides: Partial<ThreadsAccount> = {}): ThreadsAccount => ({
  id: 'test-account-1',
  username: 'testuser',
  platform: 'threads' as const,
  status: 'active' as const,
  profilePictureUrl: 'https://example.com/avatar.jpg',
  followersCount: 1000,
  ...overrides,
});

export const mockDashboardStats = (overrides: Partial<DashboardStats> = {}): DashboardStats => ({
  totalFollowers: 1000,
  followerGrowth: 5.5,
  totalPosts: 25,
  totalEngagement: 500,
  engagementRate: 2.5,
  followerHistory: [
    { date: '2026-10-01T00:00:00.000Z', count: 950 },
    { date: '2026-10-15T00:00:00.000Z', count: 1000 },
  ],
  followerChange: 50,
  followerPercentChange: 5.5,
  followerNeedsSync: false,
  periodDays: 30,
  engagementTrend: [],
  engagementSparkline: [2, 2.5, 3],
  totalViews: 20000,
  erChange: 0.5,
  erTrend: 'up',
  hasFollowerData: true,
  hasEngagementData: true,
  ...overrides,
});

export const mockUser = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  uid: 'test-user-1',
  email: 'test@example.com',
  displayName: 'Test User',
  photoURL: 'https://example.com/photo.jpg',
  ...overrides,
});
