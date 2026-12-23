import React from 'react';
import {
  Stack,
  Group,
  Text,
  Avatar,
  Box,
  Badge,
  Menu,
  Button,
  ScrollArea,
  ThemeIcon,
  UnstyledButton,
  Paper,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  IconHome,
  IconChartBar,
  IconSettings,
  IconLogout,
  IconCalendar,
  IconSelector,
  IconPlus,
  IconCrown,
  IconCheck,
  IconBrandThreads,
  IconBrandBluesky,
  IconBrandInstagram,
  IconBrandFacebook,
  IconBrandMastodon,
  IconBrandTelegram,
  IconStack3,
  IconGift,
  IconLink,
  IconChevronDown,
  IconFileImport,
  IconSparkles,
  IconRefresh,
  IconCopy,
} from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAccount } from '../contexts/AccountContext';
import { useBilling } from '../contexts/BillingContext';
import analyticsService from '../services/analyticsService';
import {
  ChannelSelectionModal,
  TelegramConnectModal,
  BlueskyConnectModal,
  MastodonConnectModal,
} from './channels';
import { BrandSelector } from './BrandSelector';
import { useBrandSets } from '../contexts/BrandSetContext';
import { useAccountConnection } from '../hooks/useAccountConnection';
import PostCreatorModal from './PostCreatorModal';
import CSVUploadModal from './CSVUploadModal';
import PlatformMark, { getAccountAvatarUrl, getPlatformName } from './PlatformMark';
import type { ChannelAccount } from '../services/channelApi';

const CHANNEL_ICONS: Record<string, TablerIcon> = {
  bluesky: IconBrandBluesky,
  instagram: IconBrandInstagram,
  facebook: IconBrandFacebook,
  mastodon: IconBrandMastodon,
  telegram: IconBrandTelegram,
};

interface ChannelIconProps {
  channelType?: string;
  size?: number;
}

const ChannelIcon = ({ channelType, size = 14 }: ChannelIconProps): JSX.Element => {
  const Icon = (channelType && CHANNEL_ICONS[channelType]) || IconBrandThreads;
  return <Icon size={size} color="var(--mantine-color-dimmed)" />;
};

interface NavItemConfig {
  label: string;
  path: string;
  icon: TablerIcon;
}

interface NavItemProps {
  item: NavItemConfig;
  active: boolean;
  onNavigate: () => void;
}

const NavItem = ({ item, active, onNavigate }: NavItemProps): JSX.Element => (
  <Link to={item.path} onClick={onNavigate} className="sc-nav" aria-current={active ? 'page' : undefined}>
    <item.icon size={18} stroke={1.75} aria-hidden="true" />
    {item.label}
  </Link>
);

const needsReconnect = (account: ChannelAccount): boolean => account.status === 'invalid' || account.needsReauth === true;

export interface SidebarProps {
  /** Toggles the mobile navigation drawer. */
  toggle: () => void;
}

const Sidebar = ({ toggle }: SidebarProps): JSX.Element => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { logout, user } = useAuth();
  const { colorScheme } = useTheme();
  const { selectedAccountId, selectedAccount, selectAccount, accounts, limits, isAllAccounts } = useAccount();
  const { isPremium, freeTierLimits } = useBilling();
  const [createPostOpen, setCreatePostOpen] = React.useState<boolean>(false);
  const [csvUploadOpen, setCsvUploadOpen] = React.useState<boolean>(false);
  const { hasBrandSets } = useBrandSets();
  const connection = useAccountConnection();
  const isMobile = useMediaQuery('(max-width: 768px)');

  // Close the drawer after navigating on mobile
  const handleNavigate = React.useCallback((): void => {
    if (isMobile) toggle();
  }, [isMobile, toggle]);

  const isActive = (path: string): boolean => {
    const { pathname } = location;
    if (path === '/app/dashboard' && (pathname === '/app' || pathname === '/app/')) return true;
    if (path === '/app/analytics' && pathname.startsWith('/app/analysis/')) return true;
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  const navItems: NavItemConfig[] = [
    { label: t('nav.home', 'Home'), path: '/app/dashboard', icon: IconHome },
    { label: t('nav.queue', 'Queue'), path: '/app/queue', icon: IconCalendar },
    { label: t('nav.analytics'), path: '/app/analytics', icon: IconChartBar },
    { label: t('nav.linkInBio', 'Link in bio'), path: '/app/link-in-bio', icon: IconLink },
    { label: t('nav.settings'), path: '/app/settings', icon: IconSettings },
  ];

  const aiPostsLimit = freeTierLimits?.monthlyPosts || 0;
  const aiPostsUsed = Math.max(0, aiPostsLimit - (freeTierLimits?.postsRemaining ?? aiPostsLimit));

  const handleCreatePost = (): void => {
    analyticsService.trackFeatureUsage('single_post_create', 'clicked', { source: 'sidebar' });
    setCreatePostOpen(true);
    if (isMobile) toggle();
  };

  const handleOpenCsvUpload = (): void => {
    analyticsService.trackFeatureUsage('bulk_post_upload', 'clicked', { source: 'sidebar' });
    setCsvUploadOpen(true);
    if (isMobile) toggle();
  };

  const handleOpenAiGenerate = (): void => {
    analyticsService.trackFeatureUsage('ai_bulk_generate', 'clicked', { source: 'sidebar' });
    navigate('/app/queue', { state: { openAIGenerate: true } });
    if (isMobile) toggle();
  };

  const handleAddAccount = (): void => {
    if (limits.canAddMore) {
      connection.openChannelSelect();
    } else {
      navigate('/app/upgrade');
    }
  };

  const handleReconnectAccount = async (account: ChannelAccount): Promise<void> => {
    analyticsService.trackFeatureUsage('channel_reconnect', 'clicked', {
      channel: account.channelType,
      accountId: account.accountId || (account as { id?: string }).id,
    });
    await connection.reconnectAccount(account);
  };

  const handleLogout = async (): Promise<void> => {
    try {
      analyticsService.trackLogout();
      await logout();
      navigate('/');
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  const accountName = isAllAccounts
    ? t('nav.allAccounts', 'All Accounts')
    : selectedAccount?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Welcome';

  const accountDetail = isAllAccounts
    ? t('nav.accountsCount', '{{count}} accounts', { count: accounts.length })
    : selectedAccount?.handle
      ? `@${selectedAccount.handle}`
      : t('nav.noAccountLinked', 'No account connected');

  return (
    <Box
      component="nav"
      aria-label="Main"
      style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 24, padding: '24px 16px' }}
    >
      {/* Logo */}
      <Group gap={10} px={8} visibleFrom="sm">
        <img
          src={colorScheme === 'dark' ? '/logos/logo_mark_white.png' : '/logos/logo_mark_black.png'}
          alt=""
          aria-hidden="true"
          style={{ height: 28, width: 'auto' }}
        />
        <Text component="span" fz={20} lh="28px" fw={650} style={{ letterSpacing: '-0.01em' }}>
          {t('common.sidecar', 'Sidecar')}
        </Text>
      </Group>

      {/* Brand / account switcher */}
      <Box>
        {isPremium && hasBrandSets ? (
          <BrandSelector
            onCreateBrand={() => navigate('/app/settings', { state: { openCreate: true } })}
            onAddAccount={() => navigate('/app/settings', { state: { scrollToAccounts: true } })}
            showAccountFilter={true}
          />
        ) : (
          <Menu shadow="md" width={260} position="bottom-start" offset={4} withinPortal>
            <Menu.Target>
              <UnstyledButton w="100%">
                <Paper withBorder radius="md" p="xs">
                  <Group gap="sm" wrap="nowrap">
                    {isAllAccounts ? (
                      <ThemeIcon size={32} radius="xl" variant="light">
                        <IconStack3 size={16} />
                      </ThemeIcon>
                    ) : (
                      <Avatar src={selectedAccount?.avatarUrl} size={32} radius="xl" color="violet">
                        {selectedAccount?.displayName?.charAt(0) || selectedAccount?.handle?.charAt(0) || 'U'}
                      </Avatar>
                    )}
                    <Box style={{ flex: 1, minWidth: 0 }}>
                      <Text size="sm" fw={600} truncate>
                        {accountName}
                      </Text>
                      <Group gap={4} wrap="nowrap">
                        {!isAllAccounts && selectedAccount && <ChannelIcon channelType={selectedAccount.channelType} size={12} />}
                        <Text size="xs" c="dimmed" truncate>
                          {accountDetail}
                        </Text>
                      </Group>
                    </Box>
                    <IconSelector size={16} color="var(--mantine-color-dimmed)" />
                  </Group>
                </Paper>
              </UnstyledButton>
            </Menu.Target>

            <Menu.Dropdown>
              <Menu.Label>{t('nav.switchAccount')}</Menu.Label>

              <ScrollArea.Autosize mah={300} type="scroll" offsetScrollbars>
                {accounts.length > 1 && (
                  <>
                    <Menu.Item
                      onClick={() => selectAccount('all')}
                      leftSection={
                        <ThemeIcon size={24} radius="xl" variant="light">
                          <IconStack3 size={14} />
                        </ThemeIcon>
                      }
                      rightSection={isAllAccounts && <IconCheck size={14} />}
                    >
                      <Text size="sm" fw={500}>
                        {t('nav.allAccounts', 'All Accounts')}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {t('nav.allAccountsDescription', 'View combined stats')}
                      </Text>
                    </Menu.Item>
                    <Menu.Divider />
                  </>
                )}

                {accounts.map((account) => (
                  <Menu.Item
                    key={account.accountId}
                    onClick={() => selectAccount(account.accountId ?? null)}
                    leftSection={<Avatar src={account.avatarUrl} size={24} radius="xl" color="violet" />}
                    rightSection={
                      <Group gap={4} wrap="nowrap">
                        {Boolean(account.isPrimary) && (
                          <Badge size="xs" variant="light" color="gray">
                            {t('dashboard.accountManagement.primaryBadge')}
                          </Badge>
                        )}
                        <ChannelIcon channelType={account.channelType} />
                        {selectedAccountId === account.accountId && !isAllAccounts && <IconCheck size={14} />}
                      </Group>
                    }
                  >
                    <Box style={{ minWidth: 0, maxWidth: 140 }}>
                      <Text size="sm" fw={500} truncate>
                        {account.displayName}
                      </Text>
                      <Text size="xs" c="dimmed" truncate>
                        @{account.handle}
                      </Text>
                    </Box>
                  </Menu.Item>
                ))}
              </ScrollArea.Autosize>

              <Menu.Divider />

              {limits.canAddMore ? (
                <Menu.Item leftSection={<IconPlus size={16} />} onClick={() => connection.openChannelSelect()}>
                  {t('nav.addAccountCount', { current: limits.current, limit: limits.max })}
                </Menu.Item>
              ) : limits.max === 1 && !isPremium ? (
                <Menu.Item leftSection={<IconCrown size={16} />} onClick={() => navigate('/app/upgrade')}>
                  {t('nav.upgradeForMore')}
                </Menu.Item>
              ) : (
                <Menu.Item leftSection={<IconPlus size={16} />} disabled>
                  {t('nav.accountLimit', { current: limits.current, limit: limits.max })}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        )}
      </Box>

      <Button.Group style={{ width: '100%', display: 'flex' }}>
        <Button
          style={{ flex: 1 }}
          leftSection={<IconPlus size={16} />}
          rightSection={<span className="sc-kbd" style={{ background: 'transparent', borderColor: 'currentColor', color: 'inherit' }}>C</span>}
          justify="space-between"
          onClick={handleCreatePost}
          data-action="create-post"
          styles={{ inner: { width: '100%' }, label: { flex: 1, textAlign: 'left' } }}
        >
          {t('dashboard.threadsAnalytics.createPostButton', 'Create post')}
        </Button>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button
              px={8}
              aria-label={t('queue.buttons.moreCreateOptions', { defaultValue: 'More creation options' })}
              style={{ borderLeft: '1px solid rgba(255, 255, 255, 0.2)' }}
            >
              <IconChevronDown size={14} stroke={2.25} />
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconPlus size={16} />} onClick={handleCreatePost}>
              {t('postCreator.newPost', { defaultValue: 'New post' })}
            </Menu.Item>
            <Menu.Item leftSection={<IconFileImport size={16} />} onClick={handleOpenCsvUpload}>
              {t('queue.buttons.importCsv', { defaultValue: 'Import CSV (Bulk upload)' })}
            </Menu.Item>
            <Menu.Item leftSection={<IconSparkles size={16} />} onClick={handleOpenAiGenerate}>
              {t('queue.buttons.aiGenerate', { defaultValue: 'AI generate drafts' })}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Button.Group>

      {/* Navigation */}
      <Stack gap={2}>
        {navItems.map((item) => (
          <NavItem key={item.path} item={item} active={isActive(item.path)} onNavigate={handleNavigate} />
        ))}
      </Stack>

      {/* Connected networks */}
      <Stack gap={10} px={8}>
        <Text className="sc-label" c="dimmed">
          {t('nav.connected', 'Connected')}
        </Text>
        <Group gap={6}>
          {accounts.map((account) => {
            const isBroken = needsReconnect(account);
            const accId = account.accountId || (account as { id?: string }).id;
            return (
              <Menu key={accId} shadow="md" width={220} position="bottom-start" withinPortal>
                <Menu.Target>
                  <UnstyledButton
                    aria-label={`${account.displayName || account.handle}, ${getPlatformName(account.channelType)}`}
                    style={{ display: 'inline-flex', borderRadius: 999 }}
                  >
                    <PlatformMark
                      channelType={account.channelType}
                      avatarUrl={getAccountAvatarUrl(account)}
                      label={`${account.displayName || account.handle}${isBroken ? ', needs reconnecting' : ''}`}
                      style={isBroken ? { boxShadow: '0 0 0 2px var(--surface), 0 0 0 4px var(--warning)' } : undefined}
                    />
                  </UnstyledButton>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>{getPlatformName(account.channelType)}</Menu.Label>
                  <Box px="sm" pb="xs">
                    <Text size="sm" fw={600} truncate>
                      {account.displayName || account.handle}
                    </Text>
                    {account.handle && (
                      <Text size="xs" c="dimmed" truncate>
                        @{account.handle}
                      </Text>
                    )}
                    {isBroken && (
                      <UnstyledButton
                        onClick={() => handleReconnectAccount(account)}
                        aria-label={t('nav.clickToReconnect', 'Click to reconnect')}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          marginTop: 6,
                          padding: '3px 8px',
                          borderRadius: 6,
                          background: 'rgba(245, 159, 0, 0.12)',
                          color: 'var(--warning, #e67700)',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          transition: 'background-color 0.15s ease',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(245, 159, 0, 0.22)')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'rgba(245, 159, 0, 0.12)')}
                      >
                        <IconRefresh size={12} />
                        <span>{t('nav.needsReconnectAction', 'Needs reconnecting · Reconnect')}</span>
                      </UnstyledButton>
                    )}
                  </Box>
                  <Menu.Divider />
                  <Menu.Item
                    leftSection={<IconRefresh size={14} />}
                    color={isBroken ? 'orange' : undefined}
                    onClick={() => handleReconnectAccount(account)}
                  >
                    {t('nav.reconnectAccount', 'Reconnect account')}
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<IconCopy size={14} />}
                    onClick={() => connection.copyReconnectLink(account)}
                  >
                    {t('nav.copyReconnectLink', 'Copy reconnect link (Incognito)')}
                  </Menu.Item>
                  <Menu.Item
                    onClick={() => {
                      selectAccount(accId ?? null);
                      handleNavigate();
                    }}
                    rightSection={selectedAccountId === accId ? <IconCheck size={14} /> : null}
                  >
                    {t('nav.switchToAccount', 'Switch to this account')}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            );
          })}
          <UnstyledButton
            onClick={handleAddAccount}
            aria-label={t('nav.connectAnother', 'Connect another account')}
            style={{
              display: 'inline-grid',
              placeItems: 'center',
              width: 20,
              height: 20,
              borderRadius: 999,
              border: '1px dashed var(--line-control)',
              color: 'var(--ink-muted)',
            }}
          >
            <IconPlus size={12} />
          </UnstyledButton>
        </Group>
      </Stack>

      <Stack gap={8} mt="auto">
        {!isPremium && aiPostsLimit > 0 && (
          <Box p={16} style={{ borderRadius: 16, background: 'var(--surface-sunken)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Text className="sc-label">{t('nav.freePlan', 'Free plan')}</Text>
            <div style={{ height: 6, borderRadius: 999, background: 'var(--line)' }}>
              <div
                style={{
                  width: `${Math.min(100, (aiPostsUsed / aiPostsLimit) * 100)}%`,
                  height: 6,
                  borderRadius: 999,
                  background: 'var(--accent)',
                }}
              />
            </div>
            <Text fz={13} lh="20px" c="dimmed">
              {t('nav.aiPostsUsed', '{{used}} of {{limit}} AI posts used this month', { used: aiPostsUsed, limit: aiPostsLimit })}
            </Text>
            <Link to="/app/upgrade" onClick={handleNavigate} className="sc-link">
              {t('nav.goProfessional', 'Go Professional')}
            </Link>
          </Box>
        )}

        <Stack gap={0}>
          <NavItem
            item={{ label: t('nav.referrals'), path: '/app/referrals', icon: IconGift }}
            active={isActive('/app/referrals')}
            onNavigate={handleNavigate}
          />
          <button type="button" className="sc-nav" onClick={handleLogout}>
            <IconLogout size={18} stroke={1.75} aria-hidden="true" />
            {t('nav.logout')}
          </button>
        </Stack>
      </Stack>

      <PostCreatorModal
        opened={createPostOpen}
        onClose={() => setCreatePostOpen(false)}
        preferredAccountId={selectedAccountId}
        onPostCreated={() => window.dispatchEvent(new CustomEvent('sidecar:post-created'))}
        onOpenBulkUpload={() => {
          setCreatePostOpen(false);
          setCsvUploadOpen(true);
        }}
        onOpenAIGenerate={() => {
          setCreatePostOpen(false);
          handleOpenAiGenerate();
        }}
      />

      <CSVUploadModal
        opened={csvUploadOpen}
        onClose={() => setCsvUploadOpen(false)}
        onUploadComplete={() => {
          setCsvUploadOpen(false);
          window.dispatchEvent(new CustomEvent('sidecar:post-created'));
        }}
      />

      <ChannelSelectionModal
        opened={connection.channelSelectOpen}
        onClose={() => connection.setChannelSelectOpen(false)}
        onChannelSelect={connection.handleChannelSelect}
        limits={connection.channelLimits}
      />
      <BlueskyConnectModal
        opened={connection.blueskyModalOpen}
        onClose={() => connection.setBlueskyModalOpen(false)}
        onConnect={connection.handleConnectBlueskyAccount}
        loading={connection.blueskyConnecting}
      />
      <MastodonConnectModal
        opened={connection.mastodonModalOpen}
        onClose={() => connection.setMastodonModalOpen(false)}
        onConnect={connection.handleConnectMastodonAccount}
        loading={connection.mastodonConnecting}
      />
      <TelegramConnectModal
        opened={connection.telegramModalOpen}
        onClose={() => connection.setTelegramModalOpen(false)}
        onConnect={connection.handleConnectTelegramAccount}
        loading={connection.telegramConnecting}
      />
    </Box>
  );
};

export default Sidebar;
