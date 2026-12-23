import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MantineProvider } from '@mantine/core';
import AdminDashboard from '../../pages/AdminDashboard';
import cachedAPIService from '../../services/cacheService';

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { getIdToken: jest.fn().mockResolvedValue('token') } }),
}));

jest.mock('../../services/cacheService', () => ({
  __esModule: true,
  default: { cachedApiCall: jest.fn(), invalidateAdminData: jest.fn() },
}));

jest.mock('../../services/adminService', () => ({
  __esModule: true,
  default: {
    getAIModelConfig: jest.fn().mockResolvedValue({ provider: 'gemini' }),
    updateAIModelConfig: jest.fn(),
  },
}));

jest.mock('../../components/AdminImpersonation', () => () => <div>impersonation-panel</div>);
jest.mock('../../components/SaleManager', () => () => <div>sale-manager</div>);
jest.mock('../../components/admin/PlatformAnalyticsTab', () => () => <div>platform-analytics</div>);
jest.mock('../../components/admin/UserFunnelTab', () => () => <div>user-funnel</div>);

const TOKEN_DATA = {
  summary: { totalTokens: 1500, totalCost: 0.25 },
  operationStats: { content_generation: { tokens: 1500, cost: 0.25, count: 3 } },
  topUsers: [{ userId: 'u1', userEmail: 'a@example.com', tokens: 1500, cost: 0.25 }],
};

const ACTIVITY_DATA = {
  summary: { totalUsers: 4, totalActivities: 12 },
  activityBreakdown: { post_scheduled: 12 },
  dailyBreakdown: { '2026-10-01': { users: 4, activities: 12, breakdown: { post_scheduled: 5 } } },
  topUsers: [],
};

function renderPage() {
  return render(
    <MantineProvider>
      <AdminDashboard />
    </MantineProvider>
  );
}

describe('AdminDashboard', () => {
  beforeEach(() => {
    cachedAPIService.cachedApiCall.mockImplementation((key) =>
      Promise.resolve(key === 'admin_token_analytics' ? TOKEN_DATA : ACTIVITY_DATA)
    );
  });

  it('renders the header and overview stat tiles', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
    expect(screen.getByText('Total Tokens Used')).toBeInTheDocument();
    expect(screen.getByText('Total Cost')).toBeInTheDocument();
    expect(screen.getByText('Active Users')).toBeInTheDocument();
    expect(screen.getAllByText('1,500').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: /Dashboard/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('switches tabs and opens the impersonation modal', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: /Users & Usage/ }));
    expect(screen.getByText('Daily Activity Breakdown')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Top Users' }));
    expect(screen.getByText('a@example.com')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Impersonate User/ }));
    expect(await screen.findByText('impersonation-panel')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /User Funnel/ }));
    expect(screen.getByText('user-funnel')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /Configuration/ }));
    expect(screen.getByText('AI Model Provider')).toBeInTheDocument();
  });
});
