import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  onAuthStateChanged,
} from 'firebase/auth';
import { AuthProvider, useAuth } from '../../contexts/AuthContext';
import { auth } from '../../firebase';

jest.mock('../../utils/environment', () => ({
  isDevelopmentEnvironment: () => false,
  getEnvironment: () => 'production',
}));

const emailUser = {
  uid: 'email-user',
  email: 'jane@example.com',
  emailVerified: false,
  providerData: [{ providerId: 'password' }],
};

const Harness = () => {
  const { signUpWithEmail, resendVerificationEmail, loading } = useAuth();
  return (
    <div>
      <div data-testid="loading">{String(loading)}</div>
      <button onClick={() => signUpWithEmail('jane@example.com', 'StrongPass1', 'Jane', null).catch(() => {})}>
        signup
      </button>
      <button onClick={() => resendVerificationEmail().catch(() => {})}>resend</button>
    </div>
  );
};

const expectedSettings = {
  url: `${window.location.origin}/app/welcome`,
  handleCodeInApp: false,
};

describe('AuthContext verification email settings', () => {
  let authCallback;

  beforeEach(() => {
    jest.clearAllMocks();
    onAuthStateChanged.mockImplementation((auth, callback) => {
      authCallback = callback;
      setTimeout(() => callback(null), 0);
      return jest.fn();
    });
    createUserWithEmailAndPassword.mockResolvedValue({ user: emailUser });
    sendEmailVerification.mockResolvedValue();
  });

  test('signup sends the verification email with a return URL to /app/welcome', async () => {
    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));

    await act(async () => {
      screen.getByText('signup').click();
    });

    await waitFor(() => {
      expect(sendEmailVerification).toHaveBeenCalledWith(emailUser, expectedSettings);
    });
  });

  test('resend uses the same return URL', async () => {
    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));

    await act(async () => {
      authCallback(emailUser);
    });

    await act(async () => {
      screen.getByText('resend').click();
    });

    await waitFor(() => {
      expect(sendEmailVerification).toHaveBeenCalledWith(emailUser, expectedSettings);
    });
  });
});

describe('AuthContext refreshUser', () => {
  // Firebase users are class instances: reload() and getIdToken() live on the prototype
  class FakeFirebaseUser {
    constructor() {
      this.uid = 'email-user';
      this.email = 'jane@example.com';
      this.emailVerified = false;
      this.isAnonymous = false;
      this.providerData = [{ providerId: 'password' }];
    }

    reload() {
      return Promise.resolve();
    }

    getIdToken() {
      return Promise.resolve('token');
    }
  }

  let liveUser;
  let latestAuth;

  const RefreshHarness = () => {
    latestAuth = useAuth();
    return null;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    liveUser = new FakeFirebaseUser();
    auth.currentUser = liveUser;
    onAuthStateChanged.mockImplementation((authInstance, callback) => {
      setTimeout(() => callback(liveUser), 0);
      return jest.fn();
    });
  });

  afterEach(() => {
    auth.currentUser = null;
  });

  test('keeps working across repeated refreshes and reports verification', async () => {
    render(
      <AuthProvider>
        <RefreshHarness />
      </AuthProvider>
    );
    await waitFor(() => expect(latestAuth?.currentUser).toBeTruthy());

    let verified;
    await act(async () => {
      verified = await latestAuth.refreshUser();
    });
    expect(verified).toBe(false);
    expect(typeof latestAuth.currentUser.getIdToken).toBe('function');

    liveUser.emailVerified = true;
    await act(async () => {
      verified = await latestAuth.refreshUser();
    });
    expect(verified).toBe(true);
    expect(latestAuth.emailVerified).toBe(true);
  });
});
