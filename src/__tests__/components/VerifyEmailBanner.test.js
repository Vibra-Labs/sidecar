import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router-dom';
import VerifyEmailBanner from '../../components/VerifyEmailBanner';

const mockAuth = {
  currentUser: { uid: 'u1', email: 'jane@example.com' },
  isEmailPasswordUser: true,
  emailVerified: false,
  resendVerificationEmail: jest.fn(),
};

// Render English defaultValues with {{placeholders}} filled, like the real i18n fallback
jest.mock('react-i18next', () => {
  const t = (key, options = {}) =>
    (options.defaultValue ?? key).replace(/{{(\w+)}}/g, (match, name) => (name in options ? String(options[name]) : match));
  return { useTranslation: () => ({ t }) };
});

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockAuth,
}));

jest.mock('@mantine/notifications', () => ({
  notifications: { show: jest.fn() },
}));

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: jest.fn((key) => (store.has(key) ? store.get(key) : null)),
    setItem: jest.fn((key, value) => store.set(key, String(value))),
    removeItem: jest.fn((key) => store.delete(key)),
    clear: jest.fn(() => store.clear()),
  };
}

const renderBanner = (path = '/app/dashboard') =>
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={[path]}>
        <VerifyEmailBanner />
      </MemoryRouter>
    </MantineProvider>
  );

describe('VerifyEmailBanner', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'sessionStorage', { value: createMemoryStorage(), writable: true });
    Object.assign(mockAuth, {
      currentUser: { uid: 'u1', email: 'jane@example.com' },
      isEmailPasswordUser: true,
      emailVerified: false,
    });
    mockAuth.resendVerificationEmail.mockReset().mockResolvedValue(true);
  });

  test('shows for unverified email/password users', () => {
    renderBanner();
    expect(screen.getByText(/verify your email/i)).toBeInTheDocument();
  });

  test.each([
    ['verified users', () => { mockAuth.emailVerified = true; }, '/app/dashboard'],
    ['Google-only users', () => { mockAuth.isEmailPasswordUser = false; }, '/app/dashboard'],
    ['logged-out visitors', () => { mockAuth.currentUser = null; }, '/app/dashboard'],
    ['pages outside the app shell (/verify-email)', () => {}, '/verify-email'],
  ])('hides for %s', (_, arrange, path) => {
    arrange();
    renderBanner(path);
    expect(screen.queryByText(/verify your email/i)).not.toBeInTheDocument();
  });

  test('resend button calls resendVerificationEmail', async () => {
    renderBanner();
    fireEvent.click(screen.getByRole('button', { name: /resend email/i }));
    await waitFor(() => expect(mockAuth.resendVerificationEmail).toHaveBeenCalledTimes(1));
  });

  test('dismiss hides the banner for the session', () => {
    const { unmount } = renderBanner();
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText(/verify your email/i)).not.toBeInTheDocument();
    unmount();

    renderBanner();
    expect(screen.queryByText(/verify your email/i)).not.toBeInTheDocument();
  });
});
