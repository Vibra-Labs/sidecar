import React from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../utils/testUtils';
import MultiAccountSelector from '../../components/MultiAccountSelector';

const ACCOUNTS = [
  { accountId: 'a1', handle: 'loomandtote', channelType: 'threads' },
  { accountId: 'a2', handle: 'loomandtote.bsky.social', channelType: 'bluesky' },
  { accountId: 'a3', handle: 'Loom and Tote Shop', channelType: 'facebook' },
];

describe('MultiAccountSelector', () => {
  test('shows one chip per account, pressed when selected', () => {
    renderWithProviders(
      <MultiAccountSelector accounts={ACCOUNTS} selectedAccountIds={new Set(['a1'])} onSelectionChange={jest.fn()} label="Post to" />
    );
    expect(screen.getByRole('button', { name: /@loomandtote$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /bsky/ })).toHaveAttribute('aria-pressed', 'false');
    // Page names are not handles, so no @
    expect(screen.getByRole('button', { name: /Loom and Tote Shop/ })).not.toHaveTextContent('@');
    expect(screen.queryByText(/Select All/i)).not.toBeInTheDocument();
  });

  test('tapping a chip toggles it', () => {
    const onSelectionChange = jest.fn();
    renderWithProviders(
      <MultiAccountSelector accounts={ACCOUNTS} selectedAccountIds={new Set(['a1'])} onSelectionChange={onSelectionChange} />
    );
    fireEvent.click(screen.getByRole('button', { name: /bsky/ }));
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(['a1', 'a2']));
    fireEvent.click(screen.getByRole('button', { name: /@loomandtote$/ }));
    expect(onSelectionChange).toHaveBeenLastCalledWith(new Set());
  });

  test('says when nothing is selected, and when no accounts are connected', () => {
    const { rerender } = renderWithProviders(
      <MultiAccountSelector accounts={ACCOUNTS} selectedAccountIds={new Set()} onSelectionChange={jest.fn()} />
    );
    expect(screen.getByText('Pick at least one account.')).toBeInTheDocument();
    rerender(<MultiAccountSelector accounts={[]} selectedAccountIds={new Set()} onSelectionChange={jest.fn()} />);
    expect(screen.getByText(/No accounts connected/)).toBeInTheDocument();
  });
});
