import React from 'react';
import { Alert, Button, Group, Text } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { getAppLocale } from '../utils/locale';

const RECONNECT_CODES: string[] = ['TOKEN_EXPIRED', 'ACCOUNT_INACTIVE', 'INSUFFICIENT_PERMISSIONS'];

function formatDate(isoString?: string | null): string | null {
  if (!isoString) return null;
  const date = new Date(isoString);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(getAppLocale(), { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * Tells the user when an account can't sync and what to do about it,
 * instead of leaving them with silently stale data.
 */
/** The account fields the banner reads. */
export interface ConnectionStatusAccount {
  handle?: string;
  name?: string;
  channelType?: string;
  status?: string;
  needsReauth?: boolean;
  lastSyncedAt?: string | null;
}

export interface SyncError {
  code?: string;
  message?: string;
}

export interface ConnectionStatusBannerProps {
  account?: ConnectionStatusAccount | null;
  syncError?: SyncError | null;
  onReconnect?: () => void;
}

export default function ConnectionStatusBanner({ account, syncError, onReconnect }: ConnectionStatusBannerProps): JSX.Element | null {
  if (!account && !syncError) return null;

  const accountNeedsReconnect = account ? (account.status === 'invalid' || account.needsReauth === true) : false;
  const errorNeedsReconnect =
    RECONNECT_CODES.includes(syncError?.code ?? '') ||
    Boolean(syncError?.message && /token expired|reconnect/i.test(syncError.message));
  const needsReconnect = accountNeedsReconnect || errorNeedsReconnect;

  if (!needsReconnect && !syncError) return null;

  const lastSynced = formatDate(account?.lastSyncedAt);

  if (needsReconnect) {
    const rawName = account?.handle || account?.name || 'Your account';
    const isHandle = Boolean(account?.handle && !rawName.includes(' ') && account?.channelType !== 'facebook');
    const displayName = isHandle && !rawName.startsWith('@') ? `@${rawName}` : rawName;

    return (
      <Alert icon={<IconAlertTriangle size={18} />} color="orange" title="Your connection expired" mb="lg">
        <Group justify="space-between" align="center" wrap="wrap">
          <Text size="sm">
            {displayName} can't sync new posts until you reconnect.
            {lastSynced && ` Last synced ${lastSynced}.`}
          </Text>
          {onReconnect && (
            <Button size="xs" color="orange" onClick={onReconnect}>
              Reconnect
            </Button>
          )}
        </Group>
      </Alert>
    );
  }

  // Unreachable: without a reconnect need we returned early unless syncError is set
  if (!syncError) return null;

  const isRateLimited = syncError.code === 'RATE_LIMITED';
  const platform = account?.channelType
    ? account.channelType.charAt(0).toUpperCase() + account.channelType.slice(1)
    : 'Threads';

  return (
    <Alert
      icon={<IconAlertTriangle size={18} />}
      color="yellow"
      title={isRateLimited ? `${platform} is limiting requests` : "We couldn't sync your posts"}
      mb="lg"
    >
      <Text size="sm">
        {isRateLimited
          ? `${platform} rate limit exceeded. Syncing will work again shortly, so try again in a few minutes.`
          : syncError.message || 'Something went wrong while syncing.'}
        {lastSynced && ` Last synced ${lastSynced}.`}
      </Text>
    </Alert>
  );
}
