import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import ConnectionStatusBanner from '../../components/ConnectionStatusBanner';

const healthyAccount = { handle: 'edgar', status: 'active', lastSyncedAt: '2026-04-02T12:00:00.000Z' };

const renderBanner = (props) =>
  render(
    <MantineProvider>
      <ConnectionStatusBanner {...props} />
    </MantineProvider>
  );

describe('ConnectionStatusBanner', () => {
  test('renders nothing for a healthy account with no sync error', () => {
    renderBanner({ account: healthyAccount, syncError: null, onReconnect: jest.fn() });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/reconnect/i)).not.toBeInTheDocument();
  });

  test('asks to reconnect when the account needs reauth, and shows the last sync date', () => {
    const onReconnect = jest.fn();
    renderBanner({
      account: { ...healthyAccount, status: 'invalid', needsReauth: true },
      syncError: null,
      onReconnect,
    });

    expect(screen.getByText(/connection expired/i)).toBeInTheDocument();
    expect(screen.getByText(/last synced/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /reconnect/i }));
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  test.each(['TOKEN_EXPIRED', 'ACCOUNT_INACTIVE', 'INSUFFICIENT_PERMISSIONS'])(
    'asks to reconnect on a %s sync error',
    (code) => {
      renderBanner({ account: healthyAccount, syncError: { code, message: 'x' }, onReconnect: jest.fn() });

      expect(screen.getByRole('button', { name: /reconnect/i })).toBeInTheDocument();
    }
  );

  test('explains a rate limit without offering to reconnect', () => {
    renderBanner({
      account: healthyAccount,
      syncError: { code: 'RATE_LIMITED', message: 'Threads API rate limit exceeded' },
      onReconnect: jest.fn(),
    });

    expect(screen.getByText(/rate limit/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reconnect/i })).not.toBeInTheDocument();
  });

  test('shows the server message for an unknown sync failure', () => {
    renderBanner({
      account: healthyAccount,
      syncError: { code: 'SYNC_FAILED', message: 'Failed to sync posts' },
      onReconnect: jest.fn(),
    });

    expect(screen.getByText(/couldn't sync/i)).toBeInTheDocument();
    expect(screen.getByText(/Failed to sync posts/)).toBeInTheDocument();
  });

  test('hides the reconnect button when no handler is provided', () => {
    renderBanner({ account: { ...healthyAccount, status: 'invalid' }, syncError: null });

    expect(screen.getByText(/connection expired/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reconnect/i })).not.toBeInTheDocument();
  });
});
