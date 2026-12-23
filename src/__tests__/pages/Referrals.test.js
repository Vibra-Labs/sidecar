import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import Referrals from '../../pages/Referrals';
import referralService from '../../services/referralService';

jest.mock('../../services/referralService', () => ({
  __esModule: true,
  default: { getReferralCode: jest.fn(), getReferralStats: jest.fn(), getReferralHistory: jest.fn() },
}));

describe('Referrals page', () => {
  beforeEach(() => {
    referralService.getReferralCode.mockResolvedValue({ code: 'ABC123' });
    referralService.getReferralStats.mockResolvedValue({
      stats: { totalReferrals: 4, pendingReferrals: 1, freeMonthsEarned: 3, freeMonthsRemaining: 2 },
    });
    referralService.getReferralHistory.mockResolvedValue([]);
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } });
  });

  test('shows the referral link and stat tiles', async () => {
    renderWithProviders(<Referrals />);
    const input = await screen.findByRole('textbox', { name: 'referrals.yourLink' });
    expect(input).toHaveValue(`${window.location.origin}?ref=ABC123`);
    expect(screen.getByText('referrals.totalReferrals')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('referrals.creditsAvailable')).toBeInTheDocument();
  });

  test('copies the link and confirms it', async () => {
    renderWithProviders(<Referrals />);
    fireEvent.click(await screen.findByRole('button', { name: 'referrals.copyLink' }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}?ref=ABC123`));
    expect(await screen.findByText('referrals.copiedTitle')).toBeInTheDocument();
  });

  describe('referral history', () => {
    test('lists masked referrals with status badges and rewards', async () => {
      referralService.getReferralHistory.mockResolvedValue([
        { label: 'Jane D.', signedUpAt: '2026-05-01T12:00:00.000Z', status: 'rewarded', rewardMonths: 12 },
        { label: 'b***@example.com', signedUpAt: '2026-04-01T12:00:00.000Z', status: 'pending', rewardMonths: null },
        { label: null, signedUpAt: null, status: 'signed_up', rewardMonths: null },
      ]);

      renderWithProviders(<Referrals />);

      expect(await screen.findByText('Jane D.')).toBeInTheDocument();
      expect(screen.getByText('b***@example.com')).toBeInTheDocument();
      expect(screen.getByText('referrals.history.anonymous')).toBeInTheDocument();
      expect(screen.getByText('referrals.history.status.rewarded')).toHaveClass('sc-badge', 'sc-badge-success');
      expect(screen.getByText('referrals.history.status.pending')).toHaveClass('sc-badge', 'sc-badge-accent');
      const signedUp = screen.getByText('referrals.history.status.signed_up');
      expect(signedUp).toHaveClass('sc-badge');
      expect(signedUp).not.toHaveClass('sc-badge-success');
      expect(signedUp).not.toHaveClass('sc-badge-accent');
      expect(screen.getByText('referrals.history.rewardMonths')).toBeInTheDocument();
    });

    test('shows an empty state when there are no referrals', async () => {
      renderWithProviders(<Referrals />);

      expect(await screen.findByText('referrals.history.empty')).toBeInTheDocument();
    });

    test('shows an inline error but keeps the rest of the page working', async () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      referralService.getReferralHistory.mockRejectedValue(new Error('boom'));

      renderWithProviders(<Referrals />);

      expect(await screen.findByText('referrals.history.loadError')).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: 'referrals.yourLink' })).toHaveValue(`${window.location.origin}?ref=ABC123`);
      expect(consoleError).toHaveBeenCalledWith('Failed to load referral history:', expect.any(Error));
      consoleError.mockRestore();
    });
  });
});
