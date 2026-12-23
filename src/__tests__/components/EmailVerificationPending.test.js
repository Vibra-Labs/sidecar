import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import EmailVerificationPending from '../../pages/EmailVerificationPending';

let mockAuth;
// Render English defaultValues with {{placeholders}} filled, like the real i18n fallback
jest.mock('react-i18next', () => {
  const t = (key, options = {}) =>
    (options.defaultValue ?? key).replace(/{{(\w+)}}/g, (match, name) => (name in options ? String(options[name]) : match));
  return { useTranslation: () => ({ t }) };
});

jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@mantine/notifications', () => ({ notifications: { show: jest.fn() } }));

function renderPage() {
  mockAuth = {
    currentUser: { uid: 'u1', email: 'jonathan@example.com' },
    emailVerified: false,
    resendVerificationEmail: jest.fn().mockResolvedValue(undefined),
    refreshUser: jest.fn().mockResolvedValue(false),
    logout: jest.fn(),
  };
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={['/verify-email']}>
        <Routes>
          <Route path="/verify-email" element={<EmailVerificationPending />} />
          <Route path="/app/dashboard" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>
  );
  return mockAuth;
}

describe('EmailVerificationPending', () => {
  it('shows the address masked', () => {
    renderPage();
    expect(screen.getByText('j***n@example.com')).toBeInTheDocument();
    expect(screen.queryByText('jonathan@example.com')).not.toBeInTheDocument();
  });

  it('resend sends one email, then locks the button for a cooldown', async () => {
    const auth = renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }));

    const locked = await screen.findByRole('button', { name: /Resend in 60s/ });
    expect(locked).toBeDisabled();
    fireEvent.click(locked);
    expect(auth.resendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it('"I\'ve verified my email" goes to the dashboard once verification is confirmed', async () => {
    const auth = renderPage();
    auth.refreshUser.mockResolvedValue(true);

    fireEvent.click(screen.getByRole('button', { name: "I've verified my email" }));

    await waitFor(() => expect(screen.getByText('Dashboard')).toBeInTheDocument());
  });

  it('stays on the page if the email is not verified yet', async () => {
    const auth = renderPage();

    fireEvent.click(screen.getByRole('button', { name: "I've verified my email" }));

    await waitFor(() => expect(auth.refreshUser).toHaveBeenCalled());
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  });
});
