import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import PrivateRoute from '../../components/PrivateRoute';

const mockAuth = {
  currentUser: null,
  userProfile: null,
  loading: false,
  emailVerified: false,
  isEmailPasswordUser: false,
};

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockAuth,
}));

function LoginProbe() {
  const location = useLocation();
  return <div>Login page from {location.state?.from?.pathname || 'none'}</div>;
}

function renderAt(path) {
  return render(
    <MantineProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<LoginProbe />} />
          <Route path="/verify-email" element={<div>Verify page</div>} />
          <Route
            path="/app/queue"
            element={
              <PrivateRoute>
                <div>Protected content</div>
              </PrivateRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </MantineProvider>
  );
}

describe('PrivateRoute rendering', () => {
  beforeEach(() => {
    Object.assign(mockAuth, {
      currentUser: null,
      userProfile: null,
      loading: false,
      emailVerified: false,
      isEmailPasswordUser: false,
    });
  });

  test('redirects logged-out users to /login with the original location in state', () => {
    renderAt('/app/queue');
    expect(screen.getByText('Login page from /app/queue')).toBeInTheDocument();
  });

  test('does not redirect while auth is still loading (avoids bouncing signed-in users to /login)', () => {
    Object.assign(mockAuth, { loading: true });
    renderAt('/app/queue');
    expect(screen.queryByText(/Login page/)).not.toBeInTheDocument();
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument();
  });

  test.each([
    ['unverified email/password user', { isEmailPasswordUser: true, emailVerified: false }],
    ['verified user', { isEmailPasswordUser: false, emailVerified: true }],
  ])('lets a signed-in %s into the app', (_, flags) => {
    Object.assign(mockAuth, { currentUser: { uid: 'u1', email: 'a@b.com' }, ...flags });
    renderAt('/app/queue');
    expect(screen.getByText('Protected content')).toBeInTheDocument();
  });
});
