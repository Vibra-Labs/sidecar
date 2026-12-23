import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import AccountLinkingSection from '../../components/AccountLinkingSection';

let mockAuth;
jest.mock('../../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@mantine/notifications', () => ({ notifications: { show: jest.fn() } }));

function renderSection(linkedProviders) {
  mockAuth = {
    currentUser: { uid: 'u1', email: 'me@example.com' },
    linkedProviders,
    linkEmailCredential: jest.fn().mockResolvedValue(undefined),
    linkGoogleAccount: jest.fn().mockResolvedValue(undefined),
  };
  render(<MantineProvider><AccountLinkingSection /></MantineProvider>);
  return mockAuth;
}

function fillPasswords(password, confirm) {
  fireEvent.change(screen.getByPlaceholderText('Create a password'), { target: { value: password } });
  fireEvent.change(screen.getByPlaceholderText('Confirm your password'), { target: { value: confirm } });
  fireEvent.click(screen.getByRole('button', { name: 'Add Sign-in Method' }));
}

describe('AccountLinkingSection', () => {
  it('only offers adding a password to Google-only accounts', () => {
    renderSection(['google.com', 'password']);
    expect(screen.queryByRole('button', { name: 'Add email and password sign-in' })).not.toBeInTheDocument();
  });

  it('rejects mismatched or short passwords without linking', () => {
    const auth = renderSection(['google.com']);
    fireEvent.click(screen.getByRole('button', { name: 'Add email and password sign-in' }));

    fillPasswords('longenough1', 'different11');
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();

    fillPasswords('short', 'short');
    expect(screen.getByText('Password must be at least 8 characters')).toBeInTheDocument();

    expect(auth.linkEmailCredential).not.toHaveBeenCalled();
  });

  it('links the email credential only after the user confirms', async () => {
    const auth = renderSection(['google.com']);
    fireEvent.click(screen.getByRole('button', { name: 'Add email and password sign-in' }));

    fillPasswords('longenough1', 'longenough1');
    expect(auth.linkEmailCredential).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Yes, Add Sign-in Method' }));
    await waitFor(() => expect(auth.linkEmailCredential).toHaveBeenCalledWith('me@example.com', 'longenough1'));
  });

  it('shows the error when linking fails', async () => {
    const auth = renderSection(['google.com']);
    auth.linkEmailCredential.mockRejectedValue(new Error('This email is already used by another account.'));
    fireEvent.click(screen.getByRole('button', { name: 'Add email and password sign-in' }));

    fillPasswords('longenough1', 'longenough1');
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Add Sign-in Method' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
