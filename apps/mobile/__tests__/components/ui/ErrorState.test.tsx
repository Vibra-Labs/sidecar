import React from 'react';
import { render, fireEvent } from '../../setup/testUtils';
import { ErrorState } from '../../../components/ui/ErrorState';

describe('ErrorState', () => {
  it('renders the message', () => {
    const { getByText } = render(<ErrorState message="Could not load stats" />);
    expect(getByText('Could not load stats')).toBeTruthy();
  });

  it('calls onRetry when Try again is pressed', () => {
    const onRetry = jest.fn();
    const { getByText } = render(<ErrorState message="Failed" onRetry={onRetry} />);
    fireEvent.press(getByText('Try again'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('hides the retry button without onRetry', () => {
    const { queryByText } = render(<ErrorState message="Failed" />);
    expect(queryByText('Try again')).toBeNull();
  });
});
