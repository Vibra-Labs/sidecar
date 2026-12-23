// Simplified test utilities for React component testing
import React from 'react';
import { render } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { MemoryRouter } from 'react-router-dom';

// Mock user data
export const mockUser = {
  uid: 'test-user-123',
  email: 'test@example.com',
  displayName: 'Test User',
  photoURL: 'https://example.com/photo.jpg',
  isAnonymous: false,
  metadata: {
    creationTime: '2024-01-01T00:00:00.000Z',
    lastSignInTime: '2024-01-01T00:00:00.000Z',
  },
};

export const mockAnonymousUser = {
  uid: 'anonymous-123',
  email: null,
  displayName: null,
  photoURL: null,
  isAnonymous: true,
  metadata: {
    creationTime: '2024-01-01T00:00:00.000Z',
    lastSignInTime: '2024-01-01T00:00:00.000Z',
  },
};

// Simple test wrapper without complex providers
export const TestWrapper = ({ children, initialEntries = ['/'] }) => {
  return (
    <MantineProvider>
      <Notifications />
      <MemoryRouter initialEntries={initialEntries}>
        {children}
      </MemoryRouter>
    </MantineProvider>
  );
};

// Simple render function
export const renderWithProviders = (component, options = {}) => {
  const { initialEntries = ['/'], ...renderOptions } = options;

  const Wrapper = ({ children }) => (
    <TestWrapper initialEntries={initialEntries}>
      {children}
    </TestWrapper>
  );

  return render(component, { wrapper: Wrapper, ...renderOptions });
};

// Wait utilities
export const waitForLoadingToFinish = async (getByText) => {
  const { waitForElementToBeRemoved } = await import('@testing-library/react');
  try {
    await waitForElementToBeRemoved(() => getByText(/loading/i), { timeout: 3000 });
  } catch {
    // Loading element might not exist or might already be gone
  }
};

// Setup function for simple tests
export const setupTestEnvironment = () => {
  // Global test setup
  beforeEach(() => {
    jest.clearAllMocks();
  });
};