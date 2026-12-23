import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import BillingStatus from '../../components/BillingStatus';
import { useBilling } from '../../contexts/BillingContext';
import billingService from '../../services/billingService';

jest.mock('../../contexts/BillingContext', () => ({
  useBilling: jest.fn(),
}));

jest.mock('../../services/billingService', () => ({
  __esModule: true,
  default: { createPortalSession: jest.fn() },
}));

function mockBilling(overrides) {
  useBilling.mockReturnValue({
    subscription: { plan: 'professional', status: 'active' },
    loading: false,
    isPremium: true,
    isBetaUser: false,
    hasUsedIntro: false,
    ...overrides,
  });
}

describe('BillingStatus', () => {
  test('past-due subscribers get an update payment button that opens the billing portal', async () => {
    mockBilling({ subscription: { plan: 'professional', status: 'past_due' } });
    billingService.createPortalSession.mockResolvedValue({ url: 'https://billing.example/portal' });
    delete window.location;
    window.location = { href: '' };

    renderWithProviders(<BillingStatus showDetails />);

    fireEvent.click(screen.getByRole('button', { name: /update payment method/i }));

    await waitFor(() => {
      expect(window.location.href).toBe('https://billing.example/portal');
    });
  });

  test('active subscribers do not see the update payment button', () => {
    mockBilling();

    renderWithProviders(<BillingStatus showDetails />);

    expect(screen.queryByRole('button', { name: /update payment method/i })).toBeNull();
  });
});
