import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import PlatformMark, { getAccountAvatarUrl } from '../../components/PlatformMark';

describe('PlatformMark', () => {
  it('shows the platform initial when there is no avatar', () => {
    render(<PlatformMark channelType="bluesky" />);
    expect(screen.getByRole('img', { name: 'Bluesky' })).toHaveTextContent('B');
  });

  it('shows the account picture when an avatarUrl is given', () => {
    const { container } = render(<PlatformMark channelType="threads" avatarUrl="https://example.com/me.jpg" />);
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://example.com/me.jpg');
  });

  it('falls back to the initial when the picture fails to load', () => {
    const { container } = render(<PlatformMark channelType="threads" avatarUrl="https://example.com/broken.jpg" />);
    fireEvent.error(container.querySelector('img'));
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('img', { name: 'Threads' })).toHaveTextContent('T');
  });
});

describe('getAccountAvatarUrl', () => {
  it('reads the picture from whichever field the platform uses', () => {
    expect(getAccountAvatarUrl({ avatarUrl: 'a' })).toBe('a');
    expect(getAccountAvatarUrl({ profilePictureUrl: 'b' })).toBe('b');
    expect(getAccountAvatarUrl({ pictureUrl: 'c' })).toBe('c');
    expect(getAccountAvatarUrl({})).toBeNull();
    expect(getAccountAvatarUrl(undefined)).toBeNull();
  });
});
