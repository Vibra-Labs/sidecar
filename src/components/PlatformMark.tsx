import React, { useState } from 'react';

const PLATFORM_NAMES: Record<string, string> = {
  threads: 'Threads',
  instagram: 'Instagram',
  facebook: 'Facebook',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  telegram: 'Telegram',
};

export const getPlatformName = (channelType?: string | null): string =>
  PLATFORM_NAMES[channelType || 'threads'] || 'Threads';

/** The profile picture URL of an account, whichever field its platform stores it in. */
export const getAccountAvatarUrl = (account?: object | null): string | null => {
  const fields = (account || {}) as Record<string, unknown>;
  const url = fields.avatarUrl || fields.profilePictureUrl || fields.pictureUrl;
  return typeof url === 'string' ? url : null;
};

/** The picture of the connected account a post belongs to, matched by handle and network. */
export const findPostAvatarUrl = (
  accounts: { handle?: string; channelType?: string | null }[],
  accountHandle?: string | null,
  channelType?: string | null
): string | null =>
  getAccountAvatarUrl(accounts.find((acc) => acc.handle === accountHandle && acc.channelType === channelType));

export interface PlatformMarkProps {
  channelType?: string | null;
  /** Account profile picture; the platform initial shows when it is missing or fails to load. */
  avatarUrl?: string | null;
  size?: 'sm' | 'md';
  label?: string;
  style?: React.CSSProperties;
}

// A small colored circle with the network's initial, or the account's picture ringed in the network's color (styles in theme/sidecar.css)
export function PlatformMark({ channelType, avatarUrl, size = 'md', label, style }: PlatformMarkProps): JSX.Element {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showAvatar = Boolean(avatarUrl) && avatarUrl !== failedUrl;
  const type = channelType && PLATFORM_NAMES[channelType] ? channelType : 'threads';
  const name = label || getPlatformName(type);
  const className = `sc-pmark sc-p-${type}${size === 'sm' ? ' sc-pmark-sm' : ''}${showAvatar ? ' sc-pmark-photo' : ''}`;
  return (
    <span className={className} role="img" aria-label={name} title={name} style={style}>
      {showAvatar ? (
        <img src={avatarUrl as string} alt="" onError={() => setFailedUrl(avatarUrl as string)} />
      ) : (
        getPlatformName(type).charAt(0)
      )}
    </span>
  );
}

export default PlatformMark;
