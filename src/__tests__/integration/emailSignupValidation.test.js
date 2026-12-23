/**
 * Email signup validation on the real LoginSignupPage: bad input must never reach
 * Firebase (signUpWithEmail / signInWithEmail).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import LoginSignupPage from '../../pages/LoginSignupPage';

// Render English defaultValues with {{placeholders}} filled, like the real i18n fallback
jest.mock('react-i18next', () => {
  const t = (key, options = {}) =>
    (options.defaultValue ?? key).replace(/{{(\w+)}}/g, (match, name) => (name in options ? String(options[name]) : match));
  return { useTranslation: () => ({ t }) };
});

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => jest.fn(),
}));

const mockAuth = {
  signInWithGoogleCredential: jest.fn(),
  signUpWithEmail: jest.fn(),
  signInWithEmail: jest.fn(),
  error: null,
  currentUser: null,
  emailVerified: false,
  isEmailPasswordUser: false,
};

jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../../utils/environment', () => ({ isDevelopmentEnvironment: () => false }));
jest.mock('../../components/SEO', () => () => null);
jest.mock('../../services/referralService', () => ({ __esModule: true, default: { applyCode: jest.fn() } }));

const renderPage = (view) =>
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={[view === 'signup' ? '/signup' : '/login']}>
        <LoginSignupPage initialView={view} />
      </MemoryRouter>
    </MantineProvider>
  );

const fillSignup = ({ email, password, acceptTerms = true }) => {
  fireEvent.change(screen.getByPlaceholderText(/email address/i), { target: { value: email } });
  fireEvent.change(screen.getByPlaceholderText(/create password/i), { target: { value: password } });
  if (acceptTerms) fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
};

describe('email signup validation', () => {
  beforeEach(() => {
    mockAuth.signUpWithEmail.mockResolvedValue({});
    mockAuth.signInWithEmail.mockResolvedValue({});
  });

  test.each([
    ['empty email', '', 'StrongPass1', 'Email is required'],
    ['malformed email', 'jane@example', 'StrongPass1', 'Invalid email format'],
    ['email with a space', 'jane doe@example.com', 'StrongPass1', 'Invalid email format'],
    ['overlong email', `${'a'.repeat(250)}@x.com`, 'StrongPass1', 'Email is too long'],
    ['empty password', 'jane@example.com', '', 'Password is required'],
    ['7-char password', 'jane@example.com', 'Short1A', 'Password must be at least 8 characters'],
    ['no lowercase', 'jane@example.com', 'STRONGPASS1', 'Password must contain a lowercase letter'],
    ['no uppercase', 'jane@example.com', 'strongpass1', 'Password must contain an uppercase letter'],
    ['no digit', 'jane@example.com', 'StrongPass', 'Password must contain a number'],
  ])('blocks signup with %s', async (_label, email, password, message) => {
    renderPage('signup');
    fillSignup({ email, password });

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(mockAuth.signUpWithEmail).not.toHaveBeenCalled();
  });

  test('blocks signup until the terms are accepted', async () => {
    renderPage('signup');
    fillSignup({ email: 'jane@example.com', password: 'StrongPass1', acceptTerms: false });

    expect(await screen.findByText('Please accept the Terms of Service and Privacy Policy')).toBeInTheDocument();
    expect(mockAuth.signUpWithEmail).not.toHaveBeenCalled();
  });

  test('an 8-char password with lower, upper and digit is accepted', async () => {
    renderPage('signup');
    fillSignup({ email: 'jane@example.com', password: 'Abcdefg1' });

    await waitFor(() => expect(mockAuth.signUpWithEmail).toHaveBeenCalledTimes(1));
    expect(mockAuth.signUpWithEmail.mock.calls[0].slice(0, 2)).toEqual(['jane@example.com', 'Abcdefg1']);
  });

  test('sign in does not apply signup password rules (existing short passwords still work)', async () => {
    renderPage('login');
    fireEvent.change(screen.getByPlaceholderText(/email address/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByPlaceholderText(/password/i), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(mockAuth.signInWithEmail).toHaveBeenCalledWith('jane@example.com', 'short'));
  });
});
