import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import BulkRescheduleModal from '../../components/BulkRescheduleModal';

jest.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => ({ colorScheme: 'light' }),
}));

jest.mock('../../theme/colors', () => ({
  getThemeColors: () => ({
    background: { primary: '#fff', card: '#fafafa', secondary: '#f5f5f5' },
    border: { primary: '#e0e0e0' },
    text: { primary: '#000', secondary: '#666' },
  }),
}));

const nextYear = new Date().getFullYear() + 1;

function makePost(id, monthIndex) {
  return {
    id,
    accountId: 'acc-1',
    accountHandle: 'someone',
    channelType: 'threads',
    content: `Post ${id}`,
    scheduledFor: new Date(nextYear, monthIndex, 15, 10, 0).toISOString(),
  };
}

describe('BulkRescheduleModal', () => {
  test('re-seeds the new date from the selected posts each time it opens', async () => {
    const { rerender } = renderWithProviders(
      <BulkRescheduleModal opened={false} onClose={jest.fn()} selectedPosts={[]} onConfirm={jest.fn()} />
    );

    rerender(
      <BulkRescheduleModal opened onClose={jest.fn()} selectedPosts={[makePost('a', 2)]} onConfirm={jest.fn()} />
    );
    expect(await screen.findByRole('button', { name: /Mar 15, .* 10:00 AM/ })).toBeInTheDocument();

    rerender(
      <BulkRescheduleModal opened={false} onClose={jest.fn()} selectedPosts={[]} onConfirm={jest.fn()} />
    );
    rerender(
      <BulkRescheduleModal opened onClose={jest.fn()} selectedPosts={[makePost('b', 6)]} onConfirm={jest.fn()} />
    );
    expect(await screen.findByRole('button', { name: /Jul 15, .* 10:00 AM/ })).toBeInTheDocument();
  });

  test('escape closes the modal when idle', async () => {
    const onClose = jest.fn();
    renderWithProviders(
      <BulkRescheduleModal opened onClose={onClose} selectedPosts={[makePost('a', 2)]} onConfirm={jest.fn()} />
    );
    await screen.findByText('Preview Changes');

    fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });

    expect(onClose).toHaveBeenCalled();
  });

  test('escape does not close the modal while a reschedule is in flight', async () => {
    const onClose = jest.fn();
    renderWithProviders(
      <BulkRescheduleModal opened onClose={onClose} selectedPosts={[makePost('a', 2)]} onConfirm={jest.fn()} loading />
    );
    await screen.findByText('Preview Changes');

    fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });
});
