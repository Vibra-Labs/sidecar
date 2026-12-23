import React, { useMemo, useState } from 'react';
import { Avatar, Box, Menu, Skeleton, Text, UnstyledButton } from '@mantine/core';
import { IconArrowLeft, IconCheck, IconChevronDown, IconChevronRight, IconPlus, IconStack2 } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useBrandSets } from '../../contexts/BrandSetContext';
import { useAccount } from '../../contexts/AccountContext';
import { BrandSet } from '../../services/brandSetService';
import { ChannelAccount } from '../../services/channelApi';
import { BrandAvatar } from './BrandAvatar';
import PlatformMark, { getPlatformName } from '../PlatformMark';
import classes from './UnifiedBrandAccountSwitcher.module.css';

const getBrandAccountIds = (brand: BrandSet | null): unknown[] => (
  Object.values((brand?.slots as Record<string, unknown> | undefined) || {}).filter(Boolean)
);

// Page names like "Sidecar bz" aren't handles, so only real handles get an @
const formatHandle = (account: ChannelAccount): string => {
  const username = typeof account.username === 'string' ? account.username : '';
  const handle = account.handle || username;
  return handle && !/\s/.test(handle) ? `@${handle}` : getPlatformName(account.channelType);
};

interface AccountAvatarProps {
  account: ChannelAccount;
  size: number;
}

function AccountAvatar({ account, size }: AccountAvatarProps): JSX.Element {
  return (
    <span className={classes.avatarWrap}>
      <Avatar src={account.avatarUrl} size={size} radius="xl">
        {(account.displayName || account.handle || '?').charAt(0)}
      </Avatar>
      <PlatformMark channelType={account.channelType} size="sm" style={{ position: 'absolute', right: -3, bottom: -3 }} />
    </span>
  );
}

/**
 * Brand set switcher, sized to the sidebar on any screen.
 * Picking a set shows all of its accounts; narrowing to one account is an
 * optional second step behind the "Showing" row.
 */
export interface UnifiedBrandAccountSwitcherProps {
  onCreateBrand?: () => void;
  onAddAccount?: () => void;
}

export function UnifiedBrandAccountSwitcher({ onCreateBrand, onAddAccount }: UnifiedBrandAccountSwitcherProps): JSX.Element {
  const { t } = useTranslation();
  const {
    brandSets: brands,
    selectedSet: activeBrand,
    selectedSetId: activeBrandId,
    selectBrandSet,
    loading: brandsLoading,
    canCreateMore,
  } = useBrandSets();
  const { accounts: allAccounts, selectedAccountId, selectAccount, isAllAccounts } = useAccount();
  const [opened, setOpened] = useState<boolean>(false);
  const [showAccounts, setShowAccounts] = useState<boolean>(false);

  const brandAccounts = useMemo((): ChannelAccount[] => {
    const ids = getBrandAccountIds(activeBrand);
    return allAccounts.filter((acc) => ids.includes(acc.accountId) || ids.includes(acc.id));
  }, [activeBrand, allAccounts]);

  const selectedAccount = isAllAccounts ? null : allAccounts.find((acc) => acc.accountId === selectedAccountId);
  const accountCountLabel = (count: number): string => (count === 1
    ? t('brands.switcher.oneAccount', '1 account')
    : t('brands.accountCount', { defaultValue: '{{count}} accounts', count }));

  const handleOpenChange = (isOpen: boolean): void => {
    setOpened(isOpen);
    if (!isOpen) setShowAccounts(false);
  };

  const handleBrandSelect = (brandId: string): void => {
    selectBrandSet(brandId);
    selectAccount('all');
  };

  if (brandsLoading) {
    return <Skeleton height={56} radius="md" />;
  }

  if (!brands || brands.length === 0) {
    return (
      <UnstyledButton className={classes.trigger} onClick={onCreateBrand}>
        <span className={classes.createIcon}><IconPlus size={18} /></span>
        <Box className={classes.triggerText}>
          <Text fz={14} fw={600} truncate>{t('brands.createFirst', 'Create Your First Brand')}</Text>
          <Text fz={12} c="dimmed" truncate>{t('brands.organizeAccounts', 'Organize your accounts')}</Text>
        </Box>
      </UnstyledButton>
    );
  }

  const allAccountsLabel = `${t('brands.switcher.allAccounts', 'All accounts')} · ${brandAccounts.length}`;
  const showingLabel = selectedAccount
    ? `${selectedAccount.displayName || formatHandle(selectedAccount)} · ${getPlatformName(selectedAccount.channelType)}`
    : allAccountsLabel;

  return (
    <Menu
      opened={opened}
      onChange={handleOpenChange}
      width="target"
      position="bottom-start"
      offset={6}
      withinPortal
      classNames={{ dropdown: classes.dropdown }}
    >
      <Menu.Target>
        <UnstyledButton className={classes.trigger}>
          <BrandAvatar brand={activeBrand} size={32} />
          <Box className={classes.triggerText}>
            <Text fz={14} lh="20px" fw={600} truncate>{activeBrand?.name || t('brands.selectBrand', 'Select Brand')}</Text>
            <Text fz={12} lh="16px" c="dimmed" truncate>{showingLabel}</Text>
          </Box>
          <IconChevronDown size={16} className={classes.chevron} aria-hidden="true" />
        </UnstyledButton>
      </Menu.Target>

      <Menu.Dropdown>
        {showAccounts ? (
          <>
            <Menu.Item
              className={classes.back}
              closeMenuOnClick={false}
              onClick={() => setShowAccounts(false)}
              leftSection={<IconArrowLeft size={16} />}
            >
              {t('brands.switcher.back', 'Back')}
            </Menu.Item>
            <Menu.Label>
              {t('brands.switcher.accountsIn', { defaultValue: 'Accounts in {{name}}', name: activeBrand?.name || '' })}
            </Menu.Label>
            <Menu.Item
              className={classes.item}
              data-selected={isAllAccounts || undefined}
              aria-current={isAllAccounts || undefined}
              onClick={() => selectAccount('all')}
              leftSection={<span className={classes.allIcon}><IconStack2 size={14} /></span>}
              rightSection={isAllAccounts ? <IconCheck size={16} className={classes.check} /> : null}
            >
              <span className={classes.itemTitle}>{t('brands.switcher.allAccounts', 'All accounts')}</span>
              <span className={classes.itemDetail}>{accountCountLabel(brandAccounts.length)}</span>
            </Menu.Item>
            {brandAccounts.map((account) => {
              const isSelected = !isAllAccounts && selectedAccountId === account.accountId;
              return (
                <Menu.Item
                  key={account.accountId}
                  className={classes.item}
                  data-selected={isSelected || undefined}
                  aria-current={isSelected || undefined}
                  onClick={() => selectAccount(account.accountId ?? null)}
                  leftSection={<AccountAvatar account={account} size={24} />}
                  rightSection={isSelected ? <IconCheck size={16} className={classes.check} /> : null}
                >
                  <span className={classes.itemTitle}>{account.displayName || formatHandle(account)}</span>
                  <span className={classes.itemDetail}>{formatHandle(account)}</span>
                </Menu.Item>
              );
            })}
            {onAddAccount && (
              <Menu.Item className={classes.action} leftSection={<IconPlus size={16} />} onClick={onAddAccount}>
                {t('brands.switcher.addAccount', 'Add account')}
              </Menu.Item>
            )}
          </>
        ) : (
          <>
            <Menu.Label>{t('brands.switcher.brandSets', 'Brand sets')}</Menu.Label>
            {brands.map((brand) => {
              const isActive = brand.id === activeBrandId;
              return (
                <Menu.Item
                  key={brand.id}
                  className={classes.item}
                  data-selected={isActive || undefined}
                  aria-current={isActive || undefined}
                  onClick={() => handleBrandSelect(brand.id)}
                  leftSection={<BrandAvatar brand={brand} size={24} />}
                  rightSection={isActive ? <IconCheck size={16} className={classes.check} /> : null}
                >
                  <span className={classes.itemTitle}>{brand.name}</span>
                  <span className={classes.itemDetail}>{accountCountLabel(getBrandAccountIds(brand).length)}</span>
                </Menu.Item>
              );
            })}
            {canCreateMore && onCreateBrand && (
              <Menu.Item className={classes.action} leftSection={<IconPlus size={16} />} onClick={onCreateBrand}>
                {t('brands.switcher.newBrandSet', 'New brand set')}
              </Menu.Item>
            )}
            <Menu.Divider />
            <Menu.Item
              className={classes.setRow}
              closeMenuOnClick={false}
              onClick={() => setShowAccounts(true)}
              rightSection={<IconChevronRight size={16} className={classes.chevronRight} />}
            >
              <span className={classes.itemDetail}>{t('brands.switcher.showing', 'Showing:')}</span>{' '}
              <span className={classes.setName}>{showingLabel}</span>
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

export default UnifiedBrandAccountSwitcher;
