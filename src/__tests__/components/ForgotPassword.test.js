import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import ForgotPassword from '../../pages/ForgotPassword';

let mockAuth;
// Render English defaultValues with {{placeholders}} filled, like the real i18n fallback
jest.mock('react-i18next', () => {
  const t = (key, options = {}) =>
    (options.defaultValue ?? key).replace(/{{(\w+)}}/g, (match, name) => (name in options ? String(options[name]) : match));
  return { useTranslation: () => ({ t }) };
});

jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('../../components/SEO', () => () => null);

const GENERIC_SUCCESS = /If an account exists with this email/;

function renderPage({ currentUser = null } = {}) {
  mockAuth = { currentUser, resetPassword: jest.fn() };
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={['/forgot-password']}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/app/dashboard" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>
  );
  return mockAuth;
}

function submitEmail(email) {
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
}

describe('ForgotPassword', () => {
  it('sends the reset email and shows the generic confirmation', async () => {
    const auth = renderPage();
    auth.resetPassword.mockResolvedValue(undefined);

    submitEmail('me@example.com');

    expect(await screen.findByText(GENERIC_SUCCESS, {}, { timeout: 2000 })).toBeInTheDocument();
    expect(auth.resetPassword).toHaveBeenCalledWith('me@example.com');
  });

  it('does not reveal that an email has no account (same confirmation)', async () => {
    const auth = renderPage();
    auth.resetPassword.mockRejectedValue(Object.assign(new Error('not found'), { code: 'auth/user-not-found' }));

    submitEmail('nobody@example.com');

    expect(await screen.findByText(GENERIC_SUCCESS, {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1); // no error alert alongside it
  });

  it('shows other errors (e.g. rate limiting)', async () => {
    const auth = renderPage();
    auth.resetPassword.mockRejectedValue(Object.assign(new Error('Too many requests'), { code: 'auth/too-many-requests' }));

    submitEmail('me@example.com');

    expect(await screen.findByText('Too many failed attempts. Please try again later.', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.queryByText(GENERIC_SUCCESS)).not.toBeInTheDocument();
  });

  it('does not call the API for an invalid email', () => {
    const auth = renderPage();
    submitEmail('not-an-email');
    expect(screen.getByText('Invalid email format')).toBeInTheDocument();
    expect(auth.resetPassword).not.toHaveBeenCalled();
  });

  it('sends signed-in users to the dashboard', () => {
    renderPage({ currentUser: { uid: 'u1' } });
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
  });
});
