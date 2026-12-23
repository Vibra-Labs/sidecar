import React from 'react';
import { fireEvent, render, screen } from '../setup/testUtils';

import { ComposeToolbar } from '../../components/compose/ComposeToolbar';
import { CharCounter } from '../../components/compose/CharCounter';

const baseProps = {
  onMedia: jest.fn(),
  onAI: jest.fn(),
  onTime: jest.fn(),
  timeLabel: 'Now',
  isScheduled: false,
  mediaCount: 0,
  mediaDisabled: false,
  charCount: 10,
  charLimit: 300,
  actionLabel: 'Post now',
  onAction: jest.fn(),
  actionDisabled: false,
  isSubmitting: false,
  hint: null,
  bottomInset: 0,
};

describe('ComposeToolbar', () => {
  it('exposes labelled buttons and fires the primary action', () => {
    const onAction = jest.fn();
    render(<ComposeToolbar {...baseProps} onAction={onAction} />);

    expect(screen.getByRole('button', { name: 'Add media' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Write or polish with AI' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Posting time: Now/ })).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Post now' }));
    expect(onAction).toHaveBeenCalled();
  });

  it('does not fire the action when disabled and shows the hint', () => {
    const onAction = jest.fn();
    render(<ComposeToolbar {...baseProps} onAction={onAction} actionDisabled hint="Instagram posts need a photo or video" />);

    fireEvent.press(screen.getByRole('button', { name: 'Post now' }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByText('Instagram posts need a photo or video')).toBeTruthy();
  });

  it('disables media when editing', () => {
    render(<ComposeToolbar {...baseProps} mediaDisabled />);
    expect(screen.getByRole('button', { name: 'Media cannot be changed when editing' }).props.accessibilityState.disabled).toBe(true);
  });
});

describe('CharCounter', () => {
  it('announces how many characters are over the limit', () => {
    render(<CharCounter length={305} limit={300} />);
    expect(screen.getByLabelText('5 characters over the 300 limit')).toBeTruthy();
  });
});
