import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import UpgradeModal from '../../components/UpgradeModal';
import analyticsService from '../../services/analyticsService';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

describe('UpgradeModal', () => {
  test('explains the scheduled-post cap, tracks the paywall hit, and routes to upgrade', () => {
    const onClose = jest.fn();
    renderWithProviders(<UpgradeModal opened onClose={onClose} limit="scheduledPosts" />);

    expect(screen.getByText(/5 posts queued at a time/i)).toBeInTheDocument();
    expect(analyticsService.trackPaywallHit).toHaveBeenCalledWith('scheduledPosts');

    fireEvent.click(screen.getByRole('button', { name: /start 7-day free trial/i }));
    expect(onClose).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith('/app/upgrade');
  });

  test('does not track when closed', () => {
    renderWithProviders(<UpgradeModal opened={false} onClose={jest.fn()} limit="scheduledPosts" />);
    expect(analyticsService.trackPaywallHit).not.toHaveBeenCalled();
  });
});
