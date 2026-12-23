import React from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import Upgrade from '../../pages/Upgrade';
import billingService from '../../services/billingService';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

// Render English defaultValues with {{placeholders}} filled, like the real i18n fallback
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, options = {}) =>
      (options.defaultValue ?? key).replace(/{{(\w+)}}/g, (match, name) => (name in options ? String(options[name]) : match)),
  }),
}));

jest.mock('../../services/billingService', () => ({
  __esModule: true,
  default: {
    getStatus: jest.fn(),
    getSaleConfig: jest.fn(),
    createCheckoutSession: jest.fn(),
    createPortalSession: jest.fn(),
  },
}));

function setup(search = '', saleConfig = { isActive: false }) {
  delete window.location;
  window.location = { search, href: '' };
  billingService.getStatus.mockResolvedValue({ subscription: { status: 'inactive', plan: 'free' } });
  billingService.getSaleConfig.mockResolvedValue(saleConfig);
  return renderWithProviders(<Upgrade />);
}

describe('Upgrade page', () => {
  test('states the trial, the real annual savings, and the free limits', async () => {
    setup();
    expect(await screen.findByRole('button', { name: /start 7-day free trial/i })).toBeInTheDocument();
    expect(screen.getByText(/save 17%/i)).toBeInTheDocument();
    expect(screen.getByText(/5 posts queued at a time/i)).toBeInTheDocument();
    expect(screen.getByText(/5 pages/i)).toBeInTheDocument();
    expect(screen.queryByText(/unlimited link in bio/i)).toBeNull();
    expect(screen.getByText(/7-day money-back guarantee/i)).toBeInTheDocument();
  });

  test('yearly toggle switches the Pro price and checks out the annual plan', async () => {
    billingService.createCheckoutSession.mockResolvedValue({ url: 'https://checkout.test' });
    setup();
    const card = await screen.findByTestId('pro-plan-card');
    expect(within(card).getByText('$15')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /yearly/i }));
    expect(screen.getByRole('button', { name: /yearly/i })).toHaveAttribute('aria-pressed', 'true');
    expect(within(card).getByText('$150')).toBeInTheDocument();
    expect(within(card).getByText(/\$12\.50 a month, billed yearly/i)).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: /start 7-day free trial/i }));
    await waitFor(() => expect(billingService.createCheckoutSession).toHaveBeenCalledWith('annual'));
  });

  test('shows the sale price with the regular price struck through', async () => {
    setup('', {
      isActive: true,
      name: 'Spring Sale',
      prices: { monthlyPromo: { amount: 9 }, annualPromo: { amount: 90 } },
    });
    const card = await screen.findByTestId('pro-plan-card');
    expect(await within(card).findByText('Spring Sale')).toBeInTheDocument();
    expect(within(card).getByText('$9')).toBeInTheDocument();
    expect(within(card).getByText('$15')).toBeInTheDocument();
  });

  test('during a sale it charges the sale product and does not promise a trial', async () => {
    billingService.createCheckoutSession.mockResolvedValue({ url: 'https://checkout.test' });
    setup('', {
      isActive: true,
      name: 'Spring Sale',
      prices: { monthlyPromo: { amount: 9 }, annualPromo: { amount: 90 } },
    });
    const card = await screen.findByTestId('pro-plan-card');
    await within(card).findByText('Spring Sale');
    expect(within(card).queryByText(/7-day free trial/i)).toBeNull();
    expect(within(card).getByText(/no free trial on sale pricing/i)).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: /get professional for \$9/i }));
    await waitFor(() => expect(billingService.createCheckoutSession).toHaveBeenCalledWith('promo-monthly'));
  });

  test('shows a checkout error next to the button', async () => {
    billingService.createCheckoutSession.mockRejectedValue(new Error('Card declined'));
    setup();
    const cta = await screen.findByRole('button', { name: /start 7-day free trial/i });
    fireEvent.click(cta);
    const card = screen.getByTestId('pro-plan-card');
    expect(await within(card).findByText('Card declined')).toBeInTheDocument();
  });

  test('sends the user to the dashboard after a successful payment', async () => {
    setup('?status=success');
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/app/dashboard', expect.objectContaining({ state: expect.objectContaining({ upgraded: true }) }));
    });
  });
});
