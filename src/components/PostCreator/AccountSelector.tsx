import React from 'react';
import { IconChevronDown } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import PlatformMark, { getAccountAvatarUrl, getPlatformName } from '../PlatformMark';
import { getSelectedNetworks } from './composerUtils';
import type { ComposerAccount } from '../../hooks/usePlatformCustomization';

/** A selectable account as the composer shows it. */
export interface SelectableAccount extends ComposerAccount {
  handle?: string;
}

export interface NetworksButtonProps {
  selectedAccounts: SelectableAccount[];
  expanded: boolean;
  onClick: () => void;
  controlsId: string;
  t: TFunction;
}

export interface AccountSelectorProps {
  id: string;
  accounts: SelectableAccount[];
  selectedAccountIds: Set<string>;
  onSelectionChange: (selection: Set<string>) => void;
  t: TFunction;
}

/**
 * Header pill: stacked marks of the selected networks + "N networks". Opens the account picker.
 */
export function NetworksButton({ selectedAccounts, expanded, onClick, controlsId, t }: NetworksButtonProps): JSX.Element {
  const networks = getSelectedNetworks(selectedAccounts);
  const names = networks.map(getPlatformName).join(', ');

  const visibleLabel = networks.length === 0
    ? t('postCreator.chooseNetworks', { defaultValue: 'Choose networks' })
    : networks.length === 1
      ? t('postCreator.oneNetwork', { defaultValue: '1 network' })
      : t('postCreator.networkCount', { defaultValue: '{{count}} networks', count: networks.length });

  const ariaLabel = networks.length === 0
    ? t('postCreator.noNetworksAria', { defaultValue: 'No networks selected. Change networks' })
    : t('postCreator.networksAria', { defaultValue: 'Posting to {{names}}. Change networks', names });

  return (
    <button
      type="button"
      className="pc-networks"
      aria-label={ariaLabel}
      aria-expanded={expanded}
      aria-controls={controlsId}
      onClick={onClick}
    >
      {networks.length > 0 && (
        <span className="sc-pstack" aria-hidden="true">
          {networks.map(type => (
            <PlatformMark
              key={type}
              channelType={type}
              avatarUrl={getAccountAvatarUrl(selectedAccounts.find(acc => acc.channelType === type))}
            />
          ))}
        </span>
      )}
      {visibleLabel}
      <IconChevronDown size={14} stroke={2} aria-hidden="true" />
    </button>
  );
}

/**
 * "Post to" account picker: one toggle chip per account.
 */
export function AccountSelector({ id, accounts, selectedAccountIds, onSelectionChange, t }: AccountSelectorProps): JSX.Element | null {
  if (accounts.length === 0) {
    return null;
  }

  const toggle = (accountId: string): void => {
    const next = new Set(selectedAccountIds);
    if (next.has(accountId)) {
      next.delete(accountId);
    } else {
      next.add(accountId);
    }
    onSelectionChange(next);
  };

  return (
    <div id={id} className="pc-accounts" role="group" aria-label={t('postCreator.postTo', { defaultValue: 'Post to' })}>
      <div className="pc-chips">
        {accounts.map(account => {
          const isSelected = selectedAccountIds.has(account.accountId);
          return (
            <button
              key={account.accountId}
              type="button"
              className={`sc-pchip sc-p-${account.channelType}`}
              onClick={() => toggle(account.accountId)}
              aria-pressed={isSelected}
              aria-label={`@${account.handle}`}
              title={getPlatformName(account.channelType)}
            >
              <PlatformMark channelType={account.channelType} avatarUrl={getAccountAvatarUrl(account)} />
              @{account.handle}
            </button>
          );
        })}
      </div>
      {selectedAccountIds.size === 0 && (
        <p className="pc-hint pc-hint-danger">
          {t('postCreator.noAccountMsg', { defaultValue: 'Please select at least one account' })}
        </p>
      )}
    </div>
  );
}
