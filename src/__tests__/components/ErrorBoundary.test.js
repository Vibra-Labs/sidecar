import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import ErrorBoundary, { withErrorBoundary } from '../../components/ErrorBoundary';

// Mock ThemeContext
jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark' }),
}));

// Mock theme colors
jest.mock('../../theme/colors', () => ({
  getThemeColors: () => ({}),
}));

const TestWrapper = ({ children }) => (
  <MantineProvider>
    <MemoryRouter>
      {children}
    </MemoryRouter>
  </MantineProvider>
);

let shouldThrow;
const Flaky = () => {
  if (shouldThrow) throw new Error('Component crashed');
  return <div>Loaded content</div>;
};

describe('ErrorBoundary', () => {
  beforeEach(() => {
    shouldThrow = false;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders children when nothing throws', () => {
    render(<TestWrapper><ErrorBoundary><Flaky /></ErrorBoundary></TestWrapper>);
    expect(screen.getByText('Loaded content')).toBeInTheDocument();
  });

  it('contains a crash to a fallback, and Try again recovers once the cause is gone', () => {
    shouldThrow = true;
    render(<TestWrapper><ErrorBoundary><Flaky /></ErrorBoundary></TestWrapper>);

    expect(screen.getByText(/This section couldn't load/i)).toBeInTheDocument();
    expect(screen.queryByText('Loaded content')).not.toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(screen.getByText('Loaded content')).toBeInTheDocument();
  });

  it('withErrorBoundary catches errors from the wrapped component', () => {
    shouldThrow = true;
    const Wrapped = withErrorBoundary(Flaky);
    render(<TestWrapper><Wrapped /></TestWrapper>);
    expect(screen.getByText(/This section couldn't load/i)).toBeInTheDocument();
  });
});
