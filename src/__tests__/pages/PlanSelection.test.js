import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import PlanSelection from '../../pages/PlanSelection';
import billingService from '../../services/billingService';
import { ANNUAL_PRICE, MONTHLY_PRICE } from '../../config/pricing';

// Render English defaultValues with {{placeholders}} filled, like the real i18n fallback
jest.mock('react-i18next', () => {
  const t = (key, options = {}) =>
    (options.defaultValue ?? key).replace(/{{(\w+)}}/g, (match, name) => (name in options ? String(options[name]) : match));
  return { useTranslation: () => ({ t }) };
});

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: { uid: 'u1' }, updatePlanSelection: jest.fn() }),
}));
jest.mock('../../services/billingService', () => ({
  __esModule: true,
  default: { getSaleConfig: jest.fn(), createCheckoutSession: jest.fn() },
}));
jest.mock('../../services/analyticsService', () => ({
  __esModule: true,
  default: { trackBeginCheckout: jest.fn(), trackGoogleAdsPurchase: jest.fn() },
}));

const renderPage = () =>
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={['/app/plan-selection']}>
        <PlanSelection />
      </MemoryRouter>
    </MantineProvider>
  );

describe('PlanSelection', () => {
  beforeEach(() => {
    billingService.getSaleConfig.mockResolvedValue({ isActive: false });
    billingService.createCheckoutSession.mockReturnValue(new Promise(() => {}));
  });

  test('shows the monthly price by default and checks out monthly', async () => {
    renderPage();
    expect(screen.getByText(`$${MONTHLY_PRICE}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /start .*free trial/i }));
    await waitFor(() =>
      expect(billingService.createCheckoutSession).toHaveBeenCalledWith('monthly', '/app/plan-selection')
    );
  });

  test('the Yearly toggle switches the price and the checkout product', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /yearly/i }));

    expect(screen.getByRole('button', { name: /yearly/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(`$${ANNUAL_PRICE}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /start .*free trial/i }));
    await waitFor(() =>
      expect(billingService.createCheckoutSession).toHaveBeenCalledWith('annual', '/app/plan-selection')
    );
  });

  test('during a sale it charges the sale product with no trial', async () => {
    billingService.getSaleConfig.mockResolvedValue({
      isActive: true,
      name: 'Spring Sale',
      prices: { monthlyPromo: { amount: 9 }, annualPromo: { amount: 90 } },
    });
    renderPage();
    const cta = await screen.findByRole('button', { name: /get professional for \$9/i });
    expect(screen.queryByText(/start .*free trial/i)).toBeNull();
    expect(screen.getByText(/no free trial on sale pricing/i)).toBeInTheDocument();

    fireEvent.click(cta);
    await waitFor(() =>
      expect(billingService.createCheckoutSession).toHaveBeenCalledWith('promo-monthly', '/app/plan-selection')
    );
  });
});
