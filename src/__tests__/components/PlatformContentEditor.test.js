/**
 * Per-platform editor card in the composer. Uses the real CHANNEL_CONFIG so the
 * limits checked here are the ones users actually get.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import PlatformContentEditor from '../../components/PlatformContentEditor';

jest.mock('../../contexts/ThemeContext', () => ({ useTheme: () => ({ colorScheme: 'light' }) }));
jest.mock('../../theme/colors', () => ({
  getThemeColors: () => ({ background: { card: '#fff', secondary: '#f5f5f5' }, border: { primary: '#ddd', secondary: '#eee' } }),
}));

function renderEditor(props = {}) {
  const handlers = {
    onTextChange: jest.fn(),
    onSyncFromShared: jest.fn(),
    onAIShorten: jest.fn(),
    onMediaToggle: jest.fn(),
  };
  render(
    <MantineProvider>
      <PlatformContentEditor
        account={{ accountId: 'a1', channelType: 'threads', handle: 'me' }}
        text=""
        sharedText=""
        isCustomized={false}
        images={[]}
        {...handlers}
        {...props}
      />
    </MantineProvider>
  );
  return handlers;
}

describe('PlatformContentEditor', () => {
  it.each([
    ['threads', 500],
    ['bluesky', 300],
    ['instagram', 2200],
    ['mastodon', 500],
  ])('flags %s text over its %i-character limit', (channelType, limit) => {
    renderEditor({ account: { accountId: 'a1', channelType, handle: 'me' }, text: 'a'.repeat(limit + 1) });
    expect(screen.getByText(`${limit + 1}/${limit}`)).toBeInTheDocument();
    expect(screen.getByText(`Exceeds ${limit} character limit`)).toBeInTheDocument();
  });

  it('does not flag text exactly at the limit', () => {
    renderEditor({ account: { accountId: 'a1', channelType: 'bluesky', handle: 'me' }, text: 'a'.repeat(300) });
    expect(screen.queryByText(/Exceeds/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /AI Shorten/ })).not.toBeInTheDocument();
  });

  it('editing reports the new text; a customized card can be reset to the shared text', () => {
    const { onTextChange, onSyncFromShared } = renderEditor({ text: 'custom', isCustomized: true });

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'custom!' } });
    expect(onTextChange).toHaveBeenCalledWith('custom!');

    fireEvent.click(screen.getByRole('button', { name: /Reset to shared/ }));
    expect(onSyncFromShared).toHaveBeenCalled();
  });

  it('non-Instagram platforms can drop the media', () => {
    const { onMediaToggle } = renderEditor({ hasMedia: true, images: ['a.jpg', 'b.jpg'] });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include 2 images' }));
    expect(onMediaToggle).toHaveBeenCalledWith(false);
  });

  it('Instagram: media cannot be turned off', () => {
    renderEditor({ account: { accountId: 'a1', channelType: 'instagram', handle: 'me' }, hasMedia: true, images: ['a.jpg'] });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText('Media required')).toBeInTheDocument();
  });

  it('Instagram without media shows a warning', () => {
    renderEditor({ account: { accountId: 'a1', channelType: 'instagram', handle: 'me' } });
    expect(screen.getByText('Instagram requires at least 1 image or video')).toBeInTheDocument();
  });
});
