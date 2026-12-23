import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MantineProvider } from '@mantine/core';
import IntroTutorial from '../../components/IntroTutorial';

// Mock AuthContext
const mockUpdateTutorialStatus = jest.fn();
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { uid: 'test-user-123' },
    updateTutorialStatus: mockUpdateTutorialStatus,
  }),
}));

// Mock react-router-dom (IntroTutorial uses useNavigate)
const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

// Mock i18n
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, fallback, params) => {
      let result = fallback || key;
      if (params) {
        Object.keys(params).forEach(k => {
          result = result.replace(`{{${k}}}`, params[k]);
        });
      }
      return result;
    },
  }),
}));

const TestWrapper = ({ children }) => (
  <MantineProvider>
    {children}
  </MantineProvider>
);

const renderTutorial = (props = {}) =>
  render(
    <TestWrapper>
      <IntroTutorial opened={true} onClose={mockOnClose} onComplete={mockOnComplete} {...props} />
    </TestWrapper>
  );

const mockOnClose = jest.fn();
const mockOnComplete = jest.fn();

const goToLastStep = async (user) => {
  await user.click(screen.getByRole('button', { name: /next/i }));
  await user.click(screen.getByRole('button', { name: /next/i }));
};

describe('IntroTutorial', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateTutorialStatus.mockResolvedValue();
  });

  it('should navigate forward and back', async () => {
    const user = userEvent.setup();
    renderTutorial();

    await user.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('Write once, schedule anywhere')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /back/i }));
    expect(screen.getByText('Welcome to Sidecar')).toBeInTheDocument();
  });

  it('should save skipped status and close when skip is clicked', async () => {
    const user = userEvent.setup();
    renderTutorial();

    await user.click(screen.getByText(/skip tour/i));

    expect(mockUpdateTutorialStatus).toHaveBeenCalledWith('skipped');
    expect(mockOnClose).toHaveBeenCalled();
  });

  it('should complete the tour from the last step', async () => {
    const user = userEvent.setup();
    renderTutorial();

    await goToLastStep(user);
    await user.click(screen.getByRole('button', { name: /get started/i }));

    expect(mockUpdateTutorialStatus).toHaveBeenCalledWith('complete');
    expect(mockOnComplete).toHaveBeenCalled();
    expect(mockOnClose).toHaveBeenCalled();
  });

  it('should open the post creator from the last step', async () => {
    const user = userEvent.setup();
    const onCreatePost = jest.fn();
    renderTutorial({ onCreatePost });

    await goToLastStep(user);
    await user.click(screen.getByRole('button', { name: /create a post/i }));

    expect(mockUpdateTutorialStatus).toHaveBeenCalledWith('complete');
    expect(onCreatePost).toHaveBeenCalled();
  });
});
