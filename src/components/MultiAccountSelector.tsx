import React from 'react';
import { Text } from '@mantine/core';
import PlatformMark, { getAccountAvatarUrl, getPlatformName } from './PlatformMark';

/** The account fields the chips read. */
export interface SelectorAccount {
  accountId: string;
  channelType?: string;
  handle?: string;
  username?: string;
  displayName?: string;
}

export interface MultiAccountSelectorProps {
  accounts?: SelectorAccount[];
  selectedAccountIds?: Set<string>;
  /** Called with the new Set */
  onSelectionChange: (selection: Set<string>) => void;
  disabled?: boolean;
  /** Text above the chips */
  label?: string;
}

// Page names like "Loom and Tote Shop" aren't handles, so only real handles get an @
const accountLabel = (account: SelectorAccount): string => {
  const name = account.handle || account.username || account.displayName || '';
  return /\s/.test(name) ? name : `@${name}`;
};

/**
 * Pick which accounts to post to: one toggle chip per account (same chips as the composer).
 */
const MultiAccountSelector = ({
  accounts = [],
  selectedAccountIds = new Set<string>(),
  onSelectionChange,
  disabled = false,
  label = 'Post to',
}: MultiAccountSelectorProps): JSX.Element => {
  const toggleAccount = (accountId: string): void => {
    const next = new Set(selectedAccountIds);
    if (next.has(accountId)) {
      next.delete(accountId);
    } else {
      next.add(accountId);
    }
    onSelectionChange(next);
  };

  if (accounts.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No accounts connected. Connect accounts in Settings to post.
      </Text>
    );
  }

  return (
    <div role="group" aria-label={label}>
      <Text size="sm" fw={500} mb={8}>{label}</Text>
      <div className="sc-pchips">
        {accounts.map((account) => (
          <button
            key={account.accountId}
            type="button"
            className={`sc-pchip sc-p-${account.channelType || 'threads'}`}
            aria-pressed={selectedAccountIds.has(account.accountId)}
            onClick={() => toggleAccount(account.accountId)}
            disabled={disabled}
            title={getPlatformName(account.channelType)}
          >
            <PlatformMark channelType={account.channelType} avatarUrl={getAccountAvatarUrl(account)} />
            <span className="sc-pchip-text">{accountLabel(account)}</span>
          </button>
        ))}
      </div>
      {selectedAccountIds.size === 0 && (
        <Text size="sm" c="red" mt={8}>Pick at least one account.</Text>
      )}
    </div>
  );
};

export default MultiAccountSelector;
