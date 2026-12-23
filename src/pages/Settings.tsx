import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Container,
  Text,
  Button,
  Group,
  Stack,
  Switch,
  Avatar,
  Loader,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconLogout,
  IconRefresh,
  IconPlus,
  IconFileTypeCsv,
  IconCloudDownload,
} from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import threadsApiService from '../services/threadsApi';
import blueskyApiService from '../services/blueskyApi';
import instagramApiService from '../services/instagramApi';
import facebookApiService from '../services/facebookApi';
import mastodonApiService from '../services/mastodonApi';
import telegramApiService from '../services/telegramApi';
import analyticsService from '../services/analyticsService';
import { notifications } from '@mantine/notifications';
import BillingStatus from '../components/BillingStatus';
import BrandSetupWizard, { BrandSetupFormData } from '../components/BrandSetupWizard';
import CSVUploadModal from '../components/CSVUploadModal';
import BrandSetManager from '../components/BrandSetManager';
import adminService from '../services/adminService';
import apiService, { BrandProfile } from '../services/api';
import brandSetService from '../services/brandSetService';
import { useNavigate, useLocation } from 'react-router-dom';
import { logError, showErrorNotification, NotificationsApi } from '../utils/errorHandler';
import { useTheme, ThemePreference } from '../contexts/ThemeContext';
import { useAccount, ALL_ACCOUNTS_ID } from '../contexts/AccountContext';
import { useBilling } from '../contexts/BillingContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import { useImpersonation } from '../contexts/ImpersonationContext';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { LIMITS } from '../config/limits';
import { useNotificationPreferences, EmailNotificationPrefs } from '../hooks/useNotificationPreferences';
import { useConfirmModal } from '../components/ConfirmModal';
import AccountLinkingSection from '../components/AccountLinkingSection';
import {
  ChannelSelectionModal,
  TelegramConnectModal,
  BlueskyConnectModal,
  MastodonConnectModal,
} from '../components/channels';
import { celebrateFirstAccount } from '../utils/celebrations';
import PlatformMark, { getPlatformName } from '../components/PlatformMark';
import { needsReconnect, getUsagePercent } from '../utils/settingsHelpers';
import type { ChannelType } from '../services/channelApi';
import type { CSVPostRow } from '../services/csvUploadService';
import './Settings.css';
import { getAppLocale } from '../utils/locale';

type SettingsTab = 'profile' | 'channels' | 'brand' | 'notifications' | 'subscription';

const SETTINGS_TABS: SettingsTab[] = ['profile', 'channels', 'brand', 'notifications', 'subscription'];

export type SettingsProps = Record<string, never>;

/** Navigation state other pages use to deep-link into a Settings tab. */
interface SettingsLocationState {
  tab?: SettingsTab;
  scrollToAccounts?: boolean;
  openCreate?: boolean;
}

/** The account fields Settings reads, across every platform service. */
interface ConnectedAccount {
  id?: string;
  accountId?: string;
  handle?: string;
  username?: string;
  displayName?: string;
  name?: string;
  avatarUrl?: string;
  profilePictureUrl?: string;
  pictureUrl?: string;
  category?: string;
  connectedAt?: string;
  createdAt?: string;
  isPrimary?: boolean;
  instance?: string;
  channelTitle?: string;
  channelId?: string;
  botUsername?: string;
  channelUsername?: string;
  status?: string;
  needsReauth?: boolean;
}

/** The parts of the selected account (or "All accounts") Settings reads. */
interface SelectedAccountView {
  handle?: string;
  username?: string;
  channelType?: string;
}

interface ThreadsLimits {
  current: number;
  max: number;
  canAddMore: boolean;
}

interface ChannelLimits {
  current: number;
  limit: number;
  canAddMore: boolean;
}

type SettingsBrandProfile = BrandProfile & Partial<BrandSetupFormData>;

interface ChannelRow {
  key: string;
  id: string | undefined;
  account: ConnectedAccount;
  type: ChannelType;
  name: string | undefined;
  detail: string;
  avatar: string | null | undefined;
  connectedAt: string | undefined;
  isPrimary?: boolean;
  onReconnect?: () => void;
  onSetPrimary?: (() => void) | null;
  onDisconnect: () => void;
}

interface UsageRowData {
  key: string;
  label: string;
  used: number;
  limit: number;
}

/** postMessage payload sent by the OAuth popups. */
interface AuthMessageData {
  type?: string;
  message?: string;
  pagesConnected?: number;
  pages?: { id?: string }[];
  account?: { accountId?: string; id?: string; handle?: string };
  profile?: { accountId?: string; id?: string; username?: string };
}

const getErrorMessage = (error: unknown): string | undefined => (error as Error | null)?.message;

// Mantine's notifications API, typed as the subset showErrorNotification accepts
// (ErrorNotificationData lacks Mantine's `data-*` index signature, so a direct pass does not type-check)
const errorNotifications = notifications as unknown as NotificationsApi;

export interface UsageRowProps {
  label: string;
  used: number;
  limit: number;
  t: TFunction;
}

function UsageRow({ label, used, limit, t }: UsageRowProps): JSX.Element {
  const percent = getUsagePercent(used, limit);
  return (
    <div className="st-usage">
      <div className="st-usage-head">
        <span>{label}</span>
        <span>{t('settings.usage.count', { defaultValue: '{{used}} of {{limit}} used', used, limit })}</span>
      </div>
      <div
        className="st-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
      >
        <div className="st-fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

const Settings = (): JSX.Element => {
  const { t } = useTranslation();
  const { currentUser, logout } = useAuth();
  const { themePreference, setThemeMode } = useTheme();
  const { isPremium, freeTierUsage, premiumUsage } = useBilling();
  const { accounts, selectedAccountId, selectedAccount: rawSelectedAccount, selectAccount, refreshAccounts, isAllAccounts } = useAccount();
  const selectedAccount = rawSelectedAccount as SelectedAccountView | null;
  const { getTargetUserId, impersonationState } = useImpersonation();
  const { brandSets, selectedSetId, selectedSet, selectBrandSet, loadBrandSets } = useBrandSets();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as SettingsLocationState | null;
  const isMobile = useMediaQuery('(max-width: 768px)');

  // Deep links: { tab } or legacy { scrollToAccounts } / { openCreate } navigation state
  const getInitialTab = (): SettingsTab => {
    if (locationState?.tab && SETTINGS_TABS.includes(locationState.tab)) return locationState.tab;
    if (locationState?.scrollToAccounts) return 'channels';
    if (locationState?.openCreate) return 'brand';
    return 'profile';
  };
  const [activeTab, setActiveTab] = useState<SettingsTab>(getInitialTab);

  // Notification preferences with Firestore persistence
  const {
    emailNotifications,
    webNotifications,
    webNotificationPermission,
    loading: notificationsLoading,
    setEmailNotifications,
    setWebNotifications,
    requestWebNotificationPermission,
    disableWebNotifications,
  } = useNotificationPreferences();

  // Confirm modal for replacing window.confirm
  const { confirm, ConfirmDialog } = useConfirmModal();

  const [loading, setLoading] = useState<boolean>(false);
  const [threadsAccounts, setThreadsAccounts] = useState<ConnectedAccount[]>([]);
  const [blueskyAccounts, setBlueskyAccounts] = useState<ConnectedAccount[]>([]);
  const [instagramAccounts, setInstagramAccounts] = useState<ConnectedAccount[]>([]);
  const [facebookAccounts, setFacebookAccounts] = useState<ConnectedAccount[]>([]);
  const [accountLimits, setAccountLimits] = useState<ThreadsLimits>({ current: 0, max: 1, canAddMore: false });
  const [blueskyLimits, setBlueskyLimits] = useState<ChannelLimits>({ current: 0, limit: 1, canAddMore: false });
  const [instagramLimits, setInstagramLimits] = useState<ChannelLimits>({ current: 0, limit: 1, canAddMore: false });
  const [facebookLimits, setFacebookLimits] = useState<ChannelLimits>({ current: 0, limit: 1, canAddMore: false });
  const [mastodonAccounts, setMastodonAccounts] = useState<ConnectedAccount[]>([]);
  const [mastodonLimits, setMastodonLimits] = useState<ChannelLimits>({ current: 0, limit: 1, canAddMore: false });
  const [telegramAccounts, setTelegramAccounts] = useState<ConnectedAccount[]>([]);
  const [telegramLimits, setTelegramLimits] = useState<ChannelLimits>({ current: 0, limit: 1, canAddMore: false });
  const [accountsLoading, setAccountsLoading] = useState<boolean>(false);
  const [migrationLoading, setMigrationLoading] = useState<boolean>(false);
  const [syncLoading, setSyncLoading] = useState<boolean>(false);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [adminLoading, setAdminLoading] = useState<boolean>(true);
  const [brandSetupOpen, setBrandSetupOpen] = useState<boolean>(false);
  const [brandSetupBrandSetId, setBrandSetupBrandSetId] = useState<string | null>(null); // Brand set ID for the wizard
  const [brandProfile, setBrandProfile] = useState<SettingsBrandProfile | null>(null);
  const [loadingBrand, setLoadingBrand] = useState<boolean>(false);
  const [csvUploadOpen, setCsvUploadOpen] = useState<boolean>(false);

  // Track account count before connection for first-account brand setup
  const accountCountBeforeConnect = useRef<number>(0);

  // Channel selection modal
  const [channelSelectOpen, setChannelSelectOpen] = useState<boolean>(false);

  // Bluesky connection modal
  const [blueskyConnectOpen, setBlueskyConnectOpen] = useState<boolean>(false);
  const [blueskyConnecting, setBlueskyConnecting] = useState<boolean>(false);

  // Mastodon connection modal
  const [mastodonConnectOpen, setMastodonConnectOpen] = useState<boolean>(false);
  const [mastodonConnecting, setMastodonConnecting] = useState<boolean>(false);

  // Telegram connection modal
  const [telegramConnectOpen, setTelegramConnectOpen] = useState<boolean>(false);
  const [telegramConnecting, setTelegramConnecting] = useState<boolean>(false);

  useEffect(() => {
    loadThreadsAccounts();
    loadBlueskyAccounts();
    loadInstagramAccounts();
    loadFacebookAccounts();
    loadMastodonAccounts();
    loadTelegramAccounts();
    checkAdminStatus();
  }, []);

  useEffect(() => {
    loadBrandProfile();
  }, [selectedSetId, selectedAccountId, impersonationState]);

  // Notification handlers using the persisted hook
  const handleEnableWebNotifications = async (): Promise<void> => {
    try {
      await requestWebNotificationPermission();
      notifications.show({
        title: 'Notifications Enabled',
        message: "You'll receive browser alerts for failures and weekly reports.",
        color: 'green',
      });
    } catch (error) {
      notifications.show({
        title: 'Permission Denied',
        message: getErrorMessage(error),
        color: 'red',
      });
    }
  };

  const handleDisableWebNotifications = async (): Promise<void> => {
    try {
      await disableWebNotifications();
      notifications.show({
        title: 'Notifications Disabled',
        message: 'You will no longer receive browser notifications.',
        color: 'blue',
      });
    } catch (error) {
      notifications.show({
        title: 'Error',
        message: 'Failed to save preference.',
        color: 'red',
      });
    }
  };

  const checkAdminStatus = async (): Promise<void> => {
    try {
      setAdminLoading(true);
      const adminStatus = await adminService.checkAdminStatus();
      setIsAdmin(adminStatus);
    } catch (error) {
      logError(error, 'Admin status check');
    } finally {
      setAdminLoading(false);
    }
  };

  const loadBrandProfile = async (): Promise<void> => {
    const effectiveUserId = getTargetUserId() || currentUser?.uid;
    if (!effectiveUserId) return;

    try {
      setLoadingBrand(true);
      // Priority: 1. Active brand set ID, 2. Selected account ID, 3. General (null)
      const lookupId = selectedSetId || ((!selectedAccountId || selectedAccountId === ALL_ACCOUNTS_ID)
        ? null
        : selectedAccountId);
      const profile = await apiService.getBrandProfile(effectiveUserId, lookupId);
      setBrandProfile(profile as SettingsBrandProfile | null);
    } catch (error) {
      console.error('[Settings] Failed to load brand profile:', error);
      setBrandProfile(null);
    } finally {
      setLoadingBrand(false);
    }
  };

  const handleBrandSetupComplete = (): void => {
    loadBrandProfile(); // Reload the brand profile
  };

  // Check if we should prompt brand setup after first account connection
  // Creates a brand set, assigns the account, and opens the brand setup wizard
  const checkFirstAccountBrandSetup = useCallback(async (accountId: string, channelType: ChannelType): Promise<void> => {
    // Only trigger if this was the first account (went from 0 to 1+)
    if (accountCountBeforeConnect.current === 0 && accountId && channelType) {
      // Wait a moment for accounts to refresh
      await refreshAccounts();

      // Celebrate first account connection with confetti!
      celebrateFirstAccount();

      // Load brand profile to check if one exists
      const effectiveUserId = getTargetUserId() || currentUser?.uid;
      if (!effectiveUserId) return;

      try {
        const profile = await apiService.getBrandProfile(effectiveUserId);
        // If brand profile already exists and completed, skip
        if (profile?.setupCompleted) return;
      } catch {
        // No brand profile exists, continue with setup
      }

      // Create a default brand set for the user
      try {
        const result = await brandSetService.createBrandSet({
          name: 'My Brand',
          description: 'My first brand',
          color: '#6366f1', // Default indigo
        });

        const newBrandSetId = result.brandSet?.id;
        if (newBrandSetId) {
          // Assign the newly connected account to this brand set
          await brandSetService.assignAccount(newBrandSetId, accountId, channelType);

          // Refresh brand sets in context
          await loadBrandSets();

          // Small delay so the user sees the success notification first
          setTimeout(() => {
            setBrandSetupBrandSetId(newBrandSetId);
            setBrandSetupOpen(true);
          }, 500);
        }
      } catch (error) {
        console.error('Failed to create brand set for first account:', error);
        // Still open wizard without brand set association as fallback
        setTimeout(() => {
          setBrandSetupBrandSetId(null);
          setBrandSetupOpen(true);
        }, 500);
      }
    }
  }, [refreshAccounts, getTargetUserId, currentUser?.uid, loadBrandSets]);

  // Capture account count before starting a connection
  const captureAccountCountBeforeConnect = useCallback((): void => {
    accountCountBeforeConnect.current = accounts.length;
  }, [accounts.length]);

  const loadThreadsAccounts = async (bustCache: boolean = false): Promise<void> => {
    try {
      setAccountsLoading(true);
      const accountsData = await threadsApiService.getAccounts(bustCache);
      setThreadsAccounts((accountsData.accounts || []) as ConnectedAccount[]);
      setAccountLimits(accountsData.limits || { current: 0, max: 1, canAddMore: false });
    } catch (error) {
      console.error('Failed to load Threads accounts:', error);
    } finally {
      setAccountsLoading(false);
    }
  };

  const loadBlueskyAccounts = async (bustCache: boolean = false): Promise<void> => {
    try {
      const accountsData = await blueskyApiService.getAccounts(bustCache);
      setBlueskyAccounts((accountsData.accounts || []) as ConnectedAccount[]);
      setBlueskyLimits(accountsData.limits || { current: 0, limit: 1, canAddMore: false });
    } catch (error) {
      console.error('Failed to load Bluesky accounts:', error);
    }
  };

  const loadInstagramAccounts = async (bustCache: boolean = false): Promise<void> => {
    try {
      const accountsData = await instagramApiService.getAccounts(bustCache);
      setInstagramAccounts((accountsData.accounts || []) as ConnectedAccount[]);
      setInstagramLimits(accountsData.limits || { current: 0, limit: 1, canAddMore: false });
    } catch (error) {
      console.error('Failed to load Instagram accounts:', error);
    }
  };

  const loadFacebookAccounts = async (bustCache: boolean = false): Promise<void> => {
    try {
      const pagesData = await facebookApiService.getPages(bustCache);
      setFacebookAccounts((pagesData.pages || []) as ConnectedAccount[]);
      setFacebookLimits(pagesData.limits || { current: 0, limit: 1, canAddMore: false });
    } catch (error) {
      console.error('Failed to load Facebook pages:', error);
    }
  };

  const loadMastodonAccounts = async (bustCache: boolean = false): Promise<void> => {
    try {
      const accountsData = await mastodonApiService.getAccounts(bustCache);
      setMastodonAccounts((accountsData.accounts || []) as ConnectedAccount[]);
      setMastodonLimits(accountsData.limits || { current: 0, limit: 1, canAddMore: false });
    } catch (error) {
      console.error('Failed to load Mastodon accounts:', error);
    }
  };

  const loadTelegramAccounts = async (bustCache: boolean = false): Promise<void> => {
    try {
      const accountsData = await telegramApiService.getAccounts(bustCache);
      setTelegramAccounts((accountsData.accounts || []) as ConnectedAccount[]);
      setTelegramLimits(accountsData.limits || { current: 0, limit: 1, canAddMore: false });
    } catch (error) {
      console.error('Failed to load Telegram accounts:', error);
    }
  };

  // Handle Facebook OAuth connection
  const handleConnectFacebookAccount = async (): Promise<void> => {
    setChannelSelectOpen(false);

    if (!facebookLimits.canAddMore) {
      notifications.show({
        title: 'Account Limit Reached',
        message: facebookLimits.limit === 1
          ? 'You can only connect one account per channel.'
          : `You've reached your limit of ${facebookLimits.limit} Facebook pages.`,
        color: 'orange',
      });
      return;
    }

    // Capture account count before connection for first-account brand setup
    captureAccountCountBeforeConnect();

    try {
      // Open popup immediately to avoid browser blocking (must be in user gesture chain)
      const popup = window.open(
        'about:blank',
        'facebook-auth',
        'width=600,height=700,scrollbars=yes,resizable=yes'
      );

      // Now fetch the auth URL
      const result = await facebookApiService.startAuth();

      const { authorizationUrl } = (result || {}) as { authorizationUrl?: string };

      // Navigate the popup to the auth URL
      if (!authorizationUrl) {
        console.error('❌ No authorizationUrl returned from API');
        popup?.close();
        notifications.show({
          title: 'Connection Failed',
          message: 'Failed to get Facebook authorization URL.',
          color: 'red',
        });
        return;
      }

      if (popup) {
        popup.location.href = authorizationUrl;
      } else {
        // Popup was blocked, show error
        notifications.show({
          title: 'Popup Blocked',
          message: 'Please allow popups for this site to connect Facebook.',
          color: 'orange',
        });
        return;
      }

      // Listen for OAuth completion
      const handleMessage = (event: MessageEvent<AuthMessageData>): void => {
        if (event.data.type === 'FACEBOOK_AUTH_SUCCESS') {
          notifications.show({
            title: 'Pages Connected!',
            message: `Successfully connected ${event.data.pagesConnected || 1} Facebook page(s)`,
            color: 'green',
          });

          loadFacebookAccounts(true);
          // Auto-select the first Facebook page after refresh
          // For Facebook, event.data.pages may contain the connected pages
          const firstPageId = event.data.pages?.[0]?.id;
          if (firstPageId) {
            refreshAccounts().then(() => {
              selectAccount(firstPageId);
              // Check if this is first account and prompt brand setup
              checkFirstAccountBrandSetup(firstPageId, 'facebook');
            });
          } else {
            // If no page IDs in event, just refresh accounts
            refreshAccounts();
          }
          popup?.close();
          window.removeEventListener('message', handleMessage);
        } else if (event.data.type === 'FACEBOOK_AUTH_ERROR') {
          notifications.show({
            title: 'Connection Failed',
            message: event.data.message || 'Failed to connect Facebook account.',
            color: 'red',
          });
          popup?.close();
          window.removeEventListener('message', handleMessage);
        }
      };

      window.addEventListener('message', handleMessage);

      // Check if popup was closed manually
      const checkClosed = setInterval(() => {
        if (popup?.closed) {
          clearInterval(checkClosed);
          window.removeEventListener('message', handleMessage);
        }
      }, 1000);

    } catch (error) {
      console.error('Failed to start Facebook connection:', error);
      notifications.show({
        title: 'Connection Failed',
        message: getErrorMessage(error) || 'Failed to start Facebook connection.',
        color: 'red',
      });
    }
  };

  // Handle Facebook page disconnect
  const handleDisconnectFacebookAccount = async (pageId: string, pageName: string | undefined): Promise<void> => {
    const confirmed = await confirm({
      title: 'Disconnect Facebook Page',
      message: `Are you sure you want to disconnect ${pageName}?`,
      confirmLabel: 'Disconnect',
      dangerous: true,
    });
    if (!confirmed) return;

    try {
      setAccountsLoading(true);
      await facebookApiService.disconnectPage(pageId);

      notifications.show({
        title: 'Page Disconnected',
        message: `${pageName} has been disconnected.`,
        color: 'green',
      });

      await loadFacebookAccounts(true);
      await refreshAccounts(); // Update global AccountContext so sidebar reflects change
    } catch (error) {
      console.error('Failed to disconnect Facebook page:', error);
      notifications.show({
        title: 'Disconnect Failed',
        message: getErrorMessage(error) || 'Failed to disconnect page.',
        color: 'red',
      });
    } finally {
      setAccountsLoading(false);
    }
  };

  const handleLogout = async (): Promise<void> => {
    try {
      setLoading(true);
      await logout();
    } catch (error) {
      console.error('Logout failed:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshConnection = async (accountId: string, handle: string | undefined): Promise<void> => {

    try {
      notifications.show({
        title: 'Reconnecting Account',
        message: `Initiating reconnection for ${handle}. You'll be redirected to authorize.`,
        color: 'blue',
        autoClose: 3000,
      });

      // Start OAuth flow to refresh the connection
      // This will keep all existing data but get new tokens
      const result = await threadsApiService.startThreadsAuth(false);

      // Backend returns "authorizationUrl" not "authUrl"
      const authUrl = result.authUrl || result.authorizationUrl;

      if (result && authUrl) {
        // Store the accountId we're refreshing so we can update it after OAuth
        sessionStorage.setItem('refreshingAccountId', accountId);

        // Show notification before redirect
        notifications.show({
          title: 'Redirecting to Threads',
          message: 'Please authorize the app to refresh your connection...',
          color: 'blue',
          autoClose: 2000,
        });

        // Redirect after short delay to ensure notification shows
        setTimeout(() => {
          window.location.href = authUrl;
        }, 500);
      } else {
        console.error('❌ No authUrl or authorizationUrl in result:', result);
        throw new Error('No authorization URL received. Please try again.');
      }
    } catch (error) {
      console.error('Failed to refresh connection:', error);
      notifications.show({
        title: 'Refresh Failed',
        message: getErrorMessage(error) || 'Failed to initiate reconnection',
        color: 'red',
        autoClose: 5000,
      });
    }
  };

  const handleDisconnectThreadsAccount = async (accountId: string, handle: string | undefined): Promise<void> => {
    const confirmed = await confirm({
      title: 'Disconnect and delete data',
      message: `This permanently deletes the posts, analytics and history Sidecar has stored for @${handle}.\n\nIf the connection just stopped working, use "Reconnect" instead.`,
      confirmLabel: 'Disconnect and delete',
      confirmColor: 'red',
      dangerous: true,
    });
    if (!confirmed) return;

    try {
      setAccountsLoading(true);

      // Remove from local state right away for instant feedback
      setThreadsAccounts(prev => prev.filter(acc => acc.accountId !== accountId));
      setAccountLimits(prev => ({
        ...prev,
        current: Math.max(0, prev.current - 1),
        canAddMore: (prev.current - 1) < prev.max
      }));

      await threadsApiService.disconnectAccount(accountId);

      notifications.show({
        title: t('settings.messages.accountDisconnected.title') || 'Account Disconnected',
        message: t('settings.messages.accountDisconnected.message', { handle }) || `Successfully disconnected ${handle}`,
        color: 'green',
        autoClose: 3000,
      });

      await loadThreadsAccounts(true);
      await refreshAccounts(); // Update global AccountContext so sidebar reflects change
    } catch (error) {
      console.error('Failed to disconnect account:', error);
      showErrorNotification(
        errorNotifications,
        error,
        t('settings.messages.disconnectFailed.title') || 'Disconnect Failed',
        getErrorMessage(error) || 'Could not disconnect the account. Please try again.'
      );
      await loadThreadsAccounts(true);
    } finally {
      setAccountsLoading(false);
    }
  };

  const handleSetPrimaryAccount = async (accountId: string, handle: string | undefined): Promise<void> => {
    try {
      setAccountsLoading(true);
      await threadsApiService.setPrimaryAccount(accountId);

      notifications.show({
        title: t('settings.messages.primaryUpdated.title'),
        message: t('settings.messages.primaryUpdated.message', { handle }),
        color: 'green',
      });

      // Reload accounts
      await loadThreadsAccounts();
    } catch (error) {
      console.error('Failed to set primary account:', error);
      showErrorNotification(errorNotifications, error, t('settings.messages.setPrimaryFailed.title'), t('settings.messages.setPrimaryFailed.message'));
    } finally {
      setAccountsLoading(false);
    }
  };

  // Open channel selection modal
  const handleConnectAdditionalAccount = (): void => {
    setChannelSelectOpen(true);
  };

  // Handle Threads OAuth connection
  const handleConnectThreadsAccount = async (): Promise<void> => {
    setChannelSelectOpen(false);

    if (!accountLimits.canAddMore) {
      notifications.show({
        title: t('settings.messages.accountLimitReached.title'),
        message: accountLimits.max === 1
          ? 'You can only connect one account per channel.'
          : t('settings.messages.accountLimitReached.messageLimit', { current: accountLimits.max, max: accountLimits.max }),
        color: 'orange',
      });
      return;
    }

    // Capture account count before connection for first-account brand setup
    captureAccountCountBeforeConnect();

    try {
      const authResult = await threadsApiService.startThreadsAuth(false); // Not primary by default

      // Open OAuth in popup window
      const popup = window.open(
        authResult.authorizationUrl,
        'threads-auth',
        'width=500,height=600,scrollbars=yes,resizable=yes'
      ) as Window;

      // Listen for OAuth completion
      const handleMessage = (event: MessageEvent<AuthMessageData>): void => {
        if (event.data.type === 'THREADS_AUTH_SUCCESS') {
          notifications.show({
            title: t('settings.messages.accountConnected.title'),
            message: t('settings.messages.accountConnected.message', { handle: event.data.account!.handle }),
            color: 'green',
          });

          // Reload accounts and auto-select the new one
          loadThreadsAccounts();
          const newAccountId = event.data.account?.accountId || event.data.account?.id;
          if (newAccountId) {
            refreshAccounts().then(() => {
              selectAccount(newAccountId);
              // Check if this is first account and prompt brand setup
              checkFirstAccountBrandSetup(newAccountId, 'threads');
            });
          }
          popup.close();
          window.removeEventListener('message', handleMessage);
        } else if (event.data.type === 'THREADS_AUTH_ERROR') {
          showErrorNotification(
            errorNotifications,
            new Error(event.data.message || 'Authentication failed'),
            t('settings.messages.connectionFailed.title'),
            t('settings.messages.connectionFailed.messageConnect')
          );
          popup.close();
          window.removeEventListener('message', handleMessage);
        }
      };

      window.addEventListener('message', handleMessage);

      // Check if popup was closed manually
      const checkClosed = setInterval(() => {
        if (popup.closed) {
          clearInterval(checkClosed);
          window.removeEventListener('message', handleMessage);
        }
      }, 1000);

    } catch (error) {
      console.error('Failed to start account connection:', error);
      showErrorNotification(errorNotifications, error, t('settings.messages.connectionFailed.title'), t('settings.messages.connectionFailed.messageStart'));
    }
  };

  // Route channel selection to appropriate handler
  const handleChannelSelect = (channelId: ChannelType): void => {
    switch (channelId) {
      case 'threads':
        handleConnectThreadsAccount();
        break;
      case 'bluesky':
        handleOpenBlueskyConnect();
        break;
      case 'mastodon':
        handleOpenMastodonConnect();
        break;
      case 'telegram':
        handleOpenTelegramConnect();
        break;
      case 'facebook':
        handleConnectFacebookAccount();
        break;
      case 'instagram':
        handleConnectInstagramAccount();
        break;
      default:
        console.warn('Unknown channel:', channelId);
    }
  };

  // Open Bluesky connection modal
  const handleOpenBlueskyConnect = (): void => {
    setChannelSelectOpen(false);

    if (!blueskyLimits.canAddMore) {
      notifications.show({
        title: 'Account Limit Reached',
        message: blueskyLimits.limit === 1
          ? 'You can only connect one account per channel.'
          : `You've reached your limit of ${blueskyLimits.limit} Bluesky accounts.`,
        color: 'orange',
      });
      return;
    }

    // Capture account count before connection for first-account brand setup
    captureAccountCountBeforeConnect();

    setBlueskyConnectOpen(true);
  };

  // Handle Bluesky app password connection
  const handleConnectBlueskyAccount = async (identifier: string, appPassword: string): Promise<void> => {
    if (!identifier || !appPassword) {
      notifications.show({
        title: 'Missing Information',
        message: 'Please enter your Bluesky handle and app password.',
        color: 'orange',
      });
      return;
    }

    setBlueskyConnecting(true);

    try {
      const result = await blueskyApiService.connectAccount(identifier, appPassword, false);

      notifications.show({
        title: 'Account Connected!',
        message: `Successfully connected @${result.account?.handle || identifier}`,
        color: 'green',
      });

      setBlueskyConnectOpen(false);
      await loadBlueskyAccounts(true);

      // Auto-select the newly connected account
      const connectedAccountId = result.account?.id as string | undefined;
      if (connectedAccountId) {
        await refreshAccounts();
        selectAccount(connectedAccountId);
        // Check if this is first account and prompt brand setup
        checkFirstAccountBrandSetup(connectedAccountId, 'bluesky');
      }
    } catch (error) {
      console.error('Failed to connect Bluesky account:', error);
      notifications.show({
        title: 'Connection Failed',
        message: getErrorMessage(error) || 'Failed to connect Bluesky account. Please check your credentials.',
        color: 'red',
      });
    } finally {
      setBlueskyConnecting(false);
    }
  };

  // Handle Telegram account connection
  const handleOpenTelegramConnect = (): void => {
    setChannelSelectOpen(false);

    if (!telegramLimits.canAddMore) {
      notifications.show({
        title: 'Account Limit Reached',
        message: telegramLimits.limit === 1
          ? 'You can only connect one Telegram bot per account.'
          : `You've reached your limit of ${telegramLimits.limit} Telegram bots.`,
        color: 'orange',
      });
      return;
    }

    // Capture account count before connection for first-account brand setup
    captureAccountCountBeforeConnect();

    setTelegramConnectOpen(true);
  };

  const handleConnectTelegramAccount = async (botToken: string, channelId: string): Promise<void> => {
    if (!botToken || !channelId) {
      notifications.show({
        title: 'Missing Information',
        message: 'Please enter your bot token and channel ID.',
        color: 'orange',
      });
      return;
    }

    setTelegramConnecting(true);

    try {
      const result = await telegramApiService.connectAccount(botToken, channelId, false);

      notifications.show({
        title: 'Bot Connected!',
        message: `Successfully connected Telegram bot to channel ${result.account?.channelId || channelId}`,
        color: 'green',
      });

      setTelegramConnectOpen(false);
      await loadTelegramAccounts(true);

      // Auto-select the newly connected account
      if (result.account?.id) {
        await refreshAccounts();
        selectAccount(result.account.id);
        // Check if this is first account and prompt brand setup
        checkFirstAccountBrandSetup(result.account.id, 'telegram');
      }
    } catch (error) {
      console.error('Failed to connect Telegram account:', error);
      notifications.show({
        title: 'Connection Failed',
        message: getErrorMessage(error) || 'Failed to connect Telegram bot. Please check your bot token and channel ID.',
        color: 'red',
      });
    } finally {
      setTelegramConnecting(false);
    }
  };

  // Handle Telegram bot disconnect
  const handleDisconnectTelegramAccount = async (accountId: string, channelTitle: string | undefined): Promise<void> => {

    const confirmed = await confirm({
      title: 'Disconnect Telegram Bot',
      message: `Are you sure you want to disconnect the bot from ${channelTitle}?`,
      confirmLabel: 'Disconnect',
      dangerous: true,
    });
    if (!confirmed) return;

    try {
      setAccountsLoading(true);
      await telegramApiService.disconnectAccount(accountId);

      notifications.show({
        title: 'Bot Disconnected',
        message: `Bot has been disconnected from ${channelTitle}.`,
        color: 'green',
      });

      await loadTelegramAccounts(true);
      await refreshAccounts(); // Update global AccountContext so sidebar reflects change
    } catch (error) {
      console.error('🔴 [handleDisconnectTelegramAccount] Failed to disconnect Telegram bot:', error);
      notifications.show({
        title: 'Disconnect Failed',
        message: getErrorMessage(error) || 'Failed to disconnect Telegram bot.',
        color: 'red',
      });
    } finally {
      setAccountsLoading(false);
    }
  };

  // Handle Bluesky account disconnect
  const handleDisconnectBlueskyAccount = async (accountId: string, handle: string | undefined): Promise<void> => {
    const confirmed = await confirm({
      title: 'Disconnect Bluesky Account',
      message: `Are you sure you want to disconnect @${handle}?`,
      confirmLabel: 'Disconnect',
      dangerous: true,
    });
    if (!confirmed) return;

    try {
      setAccountsLoading(true);
      await blueskyApiService.disconnectAccount(accountId);

      notifications.show({
        title: 'Account Disconnected',
        message: `@${handle} has been disconnected.`,
        color: 'green',
      });

      await loadBlueskyAccounts(true);
      await refreshAccounts(); // Update global AccountContext so sidebar reflects change
    } catch (error) {
      console.error('Failed to disconnect Bluesky account:', error);
      notifications.show({
        title: 'Disconnect Failed',
        message: getErrorMessage(error) || 'Failed to disconnect account.',
        color: 'red',
      });
    } finally {
      setAccountsLoading(false);
    }
  };

  // Handle Instagram OAuth connection
  const handleConnectInstagramAccount = (): void => {
    setChannelSelectOpen(false);

    if (!instagramLimits.canAddMore) {
      notifications.show({
        title: 'Account Limit Reached',
        message: instagramLimits.limit === 1
          ? 'You can only connect one account per channel.'
          : `You've reached your limit of ${instagramLimits.limit} Instagram accounts.`,
        color: 'orange',
      });
      return;
    }

    // Capture account count before connection for first-account brand setup
    captureAccountCountBeforeConnect();

    try {
      const { authorizationUrl } = instagramApiService.startAuth(false);

      // Open OAuth in popup window
      const popup = window.open(
        authorizationUrl,
        'instagram-auth',
        'width=500,height=700,scrollbars=yes,resizable=yes'
      );

      // Listen for OAuth completion
      const handleMessage = (event: MessageEvent<AuthMessageData>): void => {
        if (event.data.type === 'INSTAGRAM_AUTH_SUCCESS') {
          notifications.show({
            title: 'Account Connected!',
            message: `Successfully connected @${event.data.profile?.username || 'Instagram account'}`,
            color: 'green',
          });

          loadInstagramAccounts(true);
          // Auto-select the newly connected account
          const newAccountId = event.data.profile?.accountId || event.data.profile?.id;
          if (newAccountId) {
            refreshAccounts().then(() => {
              selectAccount(newAccountId);
              // Check if this is first account and prompt brand setup
              checkFirstAccountBrandSetup(newAccountId, 'instagram');
            });
          }
          popup?.close();
          window.removeEventListener('message', handleMessage);
        } else if (event.data.type === 'INSTAGRAM_AUTH_ERROR') {
          notifications.show({
            title: 'Connection Failed',
            message: event.data.message || 'Failed to connect Instagram account.',
            color: 'red',
          });
          popup?.close();
          window.removeEventListener('message', handleMessage);
        }
      };

      window.addEventListener('message', handleMessage);

      // Check if popup was closed manually
      const checkClosed = setInterval(() => {
        if (popup?.closed) {
          clearInterval(checkClosed);
          window.removeEventListener('message', handleMessage);
        }
      }, 1000);

    } catch (error) {
      console.error('Failed to start Instagram connection:', error);
      notifications.show({
        title: 'Connection Failed',
        message: getErrorMessage(error) || 'Failed to start Instagram connection.',
        color: 'red',
      });
    }
  };

  // Handle Instagram account disconnect
  const handleDisconnectInstagramAccount = async (accountId: string, username: string | undefined): Promise<void> => {
    const confirmed = await confirm({
      title: 'Disconnect Instagram Account',
      message: `Are you sure you want to disconnect @${username}?`,
      confirmLabel: 'Disconnect',
      dangerous: true,
    });
    if (!confirmed) return;

    try {
      setAccountsLoading(true);
      await instagramApiService.disconnectAccount(accountId);

      notifications.show({
        title: 'Account Disconnected',
        message: `@${username} has been disconnected.`,
        color: 'green',
      });

      await loadInstagramAccounts(true);
      await refreshAccounts(); // Update global AccountContext so sidebar reflects change
    } catch (error) {
      console.error('Failed to disconnect Instagram account:', error);
      notifications.show({
        title: 'Disconnect Failed',
        message: getErrorMessage(error) || 'Failed to disconnect account.',
        color: 'red',
      });
    } finally {
      setAccountsLoading(false);
    }
  };

  // Open Mastodon connection modal
  const handleOpenMastodonConnect = (): void => {
    setChannelSelectOpen(false);

    if (!mastodonLimits.canAddMore) {
      notifications.show({
        title: 'Account Limit Reached',
        message: mastodonLimits.limit === 1
          ? 'You can only connect one account per channel.'
          : `You've reached your limit of ${mastodonLimits.limit} Mastodon accounts.`,
        color: 'orange',
      });
      return;
    }

    // Capture account count before connection for first-account brand setup
    captureAccountCountBeforeConnect();

    setMastodonConnectOpen(true);
  };

  // Handle Mastodon OAuth connection
  const handleConnectMastodonAccount = async (instanceUrl: string): Promise<void> => {
    if (!instanceUrl) {
      notifications.show({
        title: 'Missing Information',
        message: 'Please enter a Mastodon instance URL.',
        color: 'orange',
      });
      return;
    }

    setMastodonConnecting(true);

    try {
      // Start OAuth flow for the specified instance
      const result = await mastodonApiService.startAuth(instanceUrl, false);

      if (!result.authorizationUrl) {
        throw new Error('No authorization URL received');
      }

      // Open OAuth in popup window
      const popup = window.open(
        result.authorizationUrl,
        'mastodon-auth',
        'width=600,height=700,scrollbars=yes,resizable=yes'
      );

      // Close the modal since we're opening the popup
      setMastodonConnectOpen(false);

      // Listen for OAuth completion
      const handleMessage = (event: MessageEvent<AuthMessageData>): void => {
        if (event.data.type === 'MASTODON_AUTH_SUCCESS') {
          notifications.show({
            title: 'Account Connected!',
            message: `Successfully connected @${event.data.account?.handle || 'Mastodon account'}`,
            color: 'green',
          });

          loadMastodonAccounts(true);
          // Auto-select the newly connected account
          const newAccountId = event.data.account?.accountId || event.data.account?.id;
          if (newAccountId) {
            refreshAccounts().then(() => {
              selectAccount(newAccountId);
              // Check if this is first account and prompt brand setup
              checkFirstAccountBrandSetup(newAccountId, 'mastodon');
            });
          }
          popup?.close();
          window.removeEventListener('message', handleMessage);
        } else if (event.data.type === 'MASTODON_AUTH_ERROR') {
          notifications.show({
            title: 'Connection Failed',
            message: event.data.message || 'Failed to connect Mastodon account.',
            color: 'red',
          });
          popup?.close();
          window.removeEventListener('message', handleMessage);
        }
      };

      window.addEventListener('message', handleMessage);

      // Check if popup was closed manually
      const checkClosed = setInterval(() => {
        if (popup?.closed) {
          clearInterval(checkClosed);
          window.removeEventListener('message', handleMessage);
        }
      }, 1000);

    } catch (error) {
      console.error('Failed to start Mastodon connection:', error);
      notifications.show({
        title: 'Connection Failed',
        message: getErrorMessage(error) || 'Failed to start Mastodon connection.',
        color: 'red',
      });
    } finally {
      setMastodonConnecting(false);
      }
  };

  // Handle Mastodon account disconnect
  const handleDisconnectMastodonAccount = async (accountId: string, handle: string | undefined): Promise<void> => {
    const confirmed = await confirm({
      title: 'Disconnect Mastodon Account',
      message: `Are you sure you want to disconnect @${handle}?`,
      confirmLabel: 'Disconnect',
      dangerous: true,
    });
    if (!confirmed) return;

    try {
      setAccountsLoading(true);
      await mastodonApiService.disconnectAccount(accountId);

      notifications.show({
        title: 'Account Disconnected',
        message: `@${handle} has been disconnected.`,
        color: 'green',
      });

      await loadMastodonAccounts(true);
      await refreshAccounts(); // Update global AccountContext so sidebar reflects change
    } catch (error) {
      console.error('Failed to disconnect Mastodon account:', error);
      notifications.show({
        title: 'Disconnect Failed',
        message: getErrorMessage(error) || 'Failed to disconnect account.',
        color: 'red',
      });
    } finally {
      setAccountsLoading(false);
    }
  };

  const handleDataRefresh = async (): Promise<void> => {
    if (!selectedAccountId || !selectedAccount || isAllAccounts) {
      notifications.show({
        title: t('settings.messages.noAccountSelected.title'),
        message: isAllAccounts
          ? 'Please select a specific account to sync data'
          : t('settings.messages.noAccountSelected.message'),
        color: 'orange',
      });
      return;
    }

    setSyncLoading(true);
    try {
      // Call appropriate sync service based on channel type
      let result: { fetched?: { posts?: number } };
      const channelType = selectedAccount.channelType || 'threads';

      if (channelType === 'instagram') {
        result = await instagramApiService.syncPosts(selectedAccountId, 90);
      } else if (channelType === 'bluesky') {
        result = await blueskyApiService.syncPosts(selectedAccountId, 90);
      } else if (channelType === 'mastodon') {
        result = await mastodonApiService.syncPosts(selectedAccountId, 90);
      } else {
        result = await threadsApiService.syncPosts(selectedAccountId, 90);
      }

      // Track manual sync success
      analyticsService.trackPostSync(result.fetched?.posts || 0, selectedAccountId, true);

      notifications.show({
        title: t('settings.messages.syncComplete.title'),
        message: t('settings.messages.syncComplete.message', { count: result.fetched?.posts || 0, handle: selectedAccount.handle || selectedAccount.username }),
        color: 'green',
      });
    } catch (error) {
      console.error('Sync error:', error);

      // Track manual sync failure
      analyticsService.trackPostSync(0, selectedAccountId, false);

      const errorMessage = getErrorMessage(error) || '';
      const isTokenExpired = errorMessage.includes('TOKEN_REFRESH_FAILED') ||
        errorMessage.includes('TOKEN_EXPIRED') ||
        errorMessage.includes('Access token expired') ||
        errorMessage.includes('re-authorization required');

      const canReconnectInline = (selectedAccount.channelType || 'threads') === 'threads';

      if (isTokenExpired && canReconnectInline) {
        const notificationId = `token-expired-${selectedAccountId}`;
        notifications.show({
          id: notificationId,
          title: t('settings.messages.authRequired.title'),
          message: (
            <Stack gap="xs">
              <Text size="sm">{t('settings.messages.authRequired.message')}</Text>
              <Button
                size="xs"
                color="orange"
                variant="light"
                leftSection={<IconRefresh size={14} />}
                onClick={() => {
                  notifications.hide(notificationId);
                  handleRefreshConnection(selectedAccountId, selectedAccount.handle || selectedAccount.username);
                }}
              >
                Reconnect
              </Button>
            </Stack>
          ),
          color: 'orange',
          autoClose: false,
        });
      } else if (isTokenExpired) {
        notifications.show({
          title: t('settings.messages.authRequired.title'),
          message: t('settings.messages.authRequired.message'),
          color: 'orange',
          autoClose: false,
        });
      } else {
        notifications.show({
          title: t('settings.messages.syncFailed.title'),
          message: t('settings.messages.syncFailed.message', { error: errorMessage }),
          color: 'red',
        });
      }
    } finally {
      setSyncLoading(false);
    }
  };

  const handleMigrateOAuthStates = async (): Promise<void> => {
    const confirmed = await confirm({
      title: 'Migrate OAuth States',
      message: t('settings.confirmations.migrateOAuth'),
      confirmLabel: 'Migrate',
      confirmColor: 'blue',
    });
    if (!confirmed) return;

    try {
      setMigrationLoading(true);
      const result = await threadsApiService.migrateOAuthStates();

      notifications.show({
        title: t('settings.messages.migrationComplete.title'),
        message: t('settings.messages.migrationComplete.message', { count: result.migratedCount }),
        color: 'green',
      });
    } catch (error) {
      console.error('Migration failed:', error);
      showErrorNotification(errorNotifications, error, t('settings.messages.migrationFailed.title'), t('settings.messages.migrationFailed.message'));
    } finally {
      setMigrationLoading(false);
    }
  };

  // One flat list of every connected account, so each platform doesn't need its own card
  const channelRows: ChannelRow[] = [
    ...threadsAccounts.map((account) => ({
      key: `threads-${account.accountId}`,
      id: account.accountId,
      account,
      type: 'threads' as const,
      name: account.displayName || account.handle,
      detail: `@${account.handle}`,
      avatar: account.avatarUrl,
      connectedAt: account.connectedAt || account.createdAt,
      isPrimary: account.isPrimary,
      onReconnect: () => handleRefreshConnection(account.accountId as string, account.handle),
      onSetPrimary: !account.isPrimary && threadsAccounts.length > 1
        ? () => handleSetPrimaryAccount(account.accountId as string, account.handle)
        : null,
      onDisconnect: () => handleDisconnectThreadsAccount(account.accountId as string, account.handle),
    })),
    ...instagramAccounts.map((account) => ({
      key: `instagram-${account.accountId}`,
      id: account.accountId,
      account,
      type: 'instagram' as const,
      name: account.name || account.username,
      detail: `@${account.username}`,
      avatar: account.profilePictureUrl,
      connectedAt: account.connectedAt,
      onDisconnect: () => handleDisconnectInstagramAccount(account.accountId as string, account.username),
    })),
    ...facebookAccounts.map((page) => ({
      key: `facebook-${page.id}`,
      id: page.id,
      account: page,
      type: 'facebook' as const,
      name: page.name,
      detail: page.category || 'Facebook Page',
      avatar: page.pictureUrl,
      connectedAt: page.connectedAt,
      onDisconnect: () => handleDisconnectFacebookAccount(page.id as string, page.name),
    })),
    ...blueskyAccounts.map((account) => ({
      key: `bluesky-${account.id}`,
      id: account.id,
      account,
      type: 'bluesky' as const,
      name: account.displayName || account.handle,
      detail: `@${account.handle}`,
      avatar: account.avatarUrl,
      connectedAt: account.connectedAt,
      onDisconnect: () => handleDisconnectBlueskyAccount(account.id as string, account.handle),
    })),
    ...mastodonAccounts.map((account) => ({
      key: `mastodon-${account.accountId || account.id}`,
      id: account.accountId || account.id,
      account,
      type: 'mastodon' as const,
      name: account.displayName || account.handle,
      detail: account.instance ? `@${account.handle}@${account.instance}` : `@${account.handle}`,
      avatar: account.avatarUrl,
      connectedAt: account.connectedAt,
      onDisconnect: () => handleDisconnectMastodonAccount((account.accountId || account.id) as string, account.handle),
    })),
    ...telegramAccounts.map((account) => ({
      key: `telegram-${account.id || account.accountId}`,
      id: account.id || account.accountId,
      account,
      type: 'telegram' as const,
      name: account.channelTitle || account.displayName,
      detail: `Bot @${account.botUsername} → ${account.channelUsername ? `@${account.channelUsername}` : account.channelId}`,
      avatar: null,
      connectedAt: account.connectedAt,
      onDisconnect: () => handleDisconnectTelegramAccount((account.id || account.accountId) as string, account.channelTitle || account.displayName),
    })),
  ];

  const formatDate = (value: string | undefined): string | null => (value ? new Date(value).toLocaleDateString(getAppLocale()) : null);

  // Status comes from the row itself or, failing that, the global account list
  const rowNeedsReconnect = (row: ChannelRow): boolean =>
    needsReconnect(row.account) ||
    needsReconnect(accounts.find((acc) => acc.accountId === row.id || acc.id === row.id) as ConnectedAccount | undefined);

  const tabLabels: Record<SettingsTab, string> = {
    profile: t('settings.tabs.account', 'Account'),
    channels: t('settings.tabs.channels', 'Channels'),
    brand: t('settings.tabs.brandVoice', 'Brand voice'),
    notifications: t('settings.tabs.notifications', 'Notifications'),
    subscription: t('settings.tabs.billing', 'Plan & billing'),
  };

  // Arrow keys move between tabs, like a native tablist
  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const step = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[event.key];
    if (!step) return;
    event.preventDefault();
    const next = SETTINGS_TABS[(SETTINGS_TABS.indexOf(activeTab) + step + SETTINGS_TABS.length) % SETTINGS_TABS.length];
    setActiveTab(next);
    document.getElementById(`settings-tab-${next}`)?.focus();
  };

  const themeOptions: { value: ThemePreference; label: string }[] = [
    { value: 'light', label: t('settings.appearance.light', 'Light') },
    { value: 'dark', label: t('settings.appearance.dark', 'Dark') },
    { value: 'auto', label: t('settings.appearance.system', 'System') },
  ];

  const renderNotificationSwitch = (label: string, checked: boolean, onSave: (isChecked: boolean) => Promise<void>): JSX.Element => (
    <Switch
      aria-label={label}
      checked={checked}
      onChange={async (e: React.ChangeEvent<HTMLInputElement>) => {
        const isChecked = e.currentTarget.checked;
        try {
          await onSave(isChecked);
        } catch (err) {
          console.error('Failed to save notification preference:', err);
          notifications.show({
            title: t('settings.notifications.notSavedTitle', 'Not saved'),
            message: t('settings.notifications.notSavedMessage', 'Could not save this preference. Please try again.'),
            color: 'red',
          });
        }
      }}
    />
  );

  const cardHead = (id: string, title: string, help?: React.ReactNode, action?: React.ReactNode): JSX.Element => (
    <div className="st-head">
      <div>
        <h2 id={id} className="st-card-title">{title}</h2>
        {help && <p className="st-help">{help}</p>}
      </div>
      {action}
    </div>
  );

  const usageRows: UsageRowData[] | null = isPremium && premiumUsage
    ? [
        { key: 'analysis', label: t('settings.usage.analyses', 'AI analyses'), used: premiumUsage.analysis?.used || 0, limit: LIMITS.PREMIUM.AI_ANALYSES },
        { key: 'posts', label: t('settings.usage.posts', 'AI-generated posts'), used: premiumUsage.contentGeneration?.used || 0, limit: LIMITS.PREMIUM.CONTENT_GENERATION },
      ]
    : freeTierUsage
      ? [
          { key: 'analysis', label: t('settings.usage.analyses', 'AI analyses'), used: freeTierUsage.analysesUsed || 0, limit: LIMITS.FREE_TIER.AI_ANALYSES },
          { key: 'posts', label: t('settings.usage.posts', 'AI-generated posts'), used: freeTierUsage.postsGenerated || 0, limit: LIMITS.FREE_TIER.CONTENT_GENERATION },
        ]
      : null;

  const emailOptions: { key: keyof EmailNotificationPrefs; label: string; description: string }[] = [
    {
      key: 'weeklyReport',
      label: t('settings.notifications.emailWeekly', 'Weekly performance report'),
      description: t('settings.notifications.emailWeeklyHelp', 'A summary of how your posts did last week'),
    },
    {
      key: 'failures',
      label: t('settings.notifications.emailFailures', 'Publishing failures'),
      description: t('settings.notifications.emailFailuresHelp', 'When a scheduled post fails to publish'),
    },
    {
      key: 'productUpdates',
      label: t('settings.notifications.emailProduct', 'Product updates'),
      description: t('settings.notifications.emailProductHelp', 'Occasional emails about new features'),
    },
  ];

  return (
    <Container size="md" px={0} ml={0}>
      <div className="st-page">
        <header>
          <h1 className="st-title">{t('settings.header.title', 'Settings')}</h1>
          <p className="st-summary">
            {t('settings.header.summary', 'Your account, connected channels, brand voice, notifications and plan.')}
          </p>
        </header>

        <div
          className="sc-tabs"
          role="tablist"
          aria-label={t('settings.tabs.label', 'Settings sections')}
          onKeyDown={handleTabKeyDown}
        >
          {SETTINGS_TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`settings-tab-${key}`}
              aria-selected={activeTab === key}
              aria-controls="settings-panel"
              tabIndex={activeTab === key ? 0 : -1}
              className="sc-tab"
              onClick={() => setActiveTab(key)}
            >
              {tabLabels[key]}
            </button>
          ))}
        </div>

        <div role="tabpanel" id="settings-panel" aria-labelledby={`settings-tab-${activeTab}`} className="st-panel">
          {/* ACCOUNT TAB */}
          {activeTab === 'profile' && (
            <>
              <section className="sc-card st-card" aria-labelledby="st-account-info">
                {cardHead('st-account-info', t('settings.account.information.title', 'Account information'))}
                <div className="st-row">
                  <div>
                    <p className="st-row-label">{t('settings.account.information.emailLabel', 'Email')}</p>
                    <p className="st-value">{currentUser?.email}</p>
                  </div>
                  {currentUser?.emailVerified && (
                    <span className="sc-badge sc-badge-success">{t('settings.account.information.verified', 'Verified')}</span>
                  )}
                </div>
                <div className="st-row">
                  <div>
                    <p className="st-row-label">{t('settings.account.information.memberSinceLabel', 'Member since')}</p>
                    <p className="st-value">
                      {formatDate(currentUser?.metadata?.creationTime) || t('settings.account.information.unknown', 'Unknown')}
                    </p>
                  </div>
                </div>
              </section>

              <section className="sc-card st-card" aria-labelledby="st-appearance">
                {cardHead(
                  'st-appearance',
                  t('settings.appearance.title', 'Appearance'),
                  t('settings.appearance.description', 'Choose light, dark, or follow your system setting.'),
                  <div className="sc-seg" role="group" aria-label={t('settings.appearance.title', 'Appearance')}>
                    {themeOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={(themePreference || 'auto') === option.value}
                        onClick={() => setThemeMode(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <AccountLinkingSection isMobile={isMobile} />

              {!adminLoading && isAdmin && (
                <section className="sc-card st-card" aria-labelledby="st-admin">
                  {cardHead('st-admin', t('settings.account.actions.adminTitle', 'Admin'))}
                  <div className="st-row">
                    <div>
                      <p className="st-row-label">{t('settings.account.actions.adminDashboardLabel')}</p>
                      <p className="st-help">{t('settings.account.actions.adminDashboardDescription')}</p>
                    </div>
                    <Button variant="default" onClick={() => navigate('/app/admin')}>
                      {t('settings.account.actions.adminPanelButton')}
                    </Button>
                  </div>
                  <div className="st-row">
                    <div>
                      <p className="st-row-label">{t('settings.data.optimization.migrateLabel')}</p>
                      <p className="st-help">{t('settings.data.optimization.migrateDescription')}</p>
                    </div>
                    <Button variant="default" loading={migrationLoading} onClick={handleMigrateOAuthStates}>
                      {t('settings.data.optimization.migrateButton')}
                    </Button>
                  </div>
                </section>
              )}

              <section className="sc-card st-card" aria-labelledby="st-signout">
                {cardHead(
                  'st-signout',
                  t('settings.account.actions.signOutLabel', 'Sign out'),
                  t('settings.account.actions.signOutDescription', 'Sign out of Sidecar on this device.'),
                  <Button
                    variant="default"
                    leftSection={<IconLogout size={16} />}
                    loading={loading}
                    onClick={handleLogout}
                  >
                    {t('settings.account.actions.signOutButton', 'Sign out')}
                  </Button>
                )}
              </section>
            </>
          )}

          {/* CHANNELS TAB */}
          {activeTab === 'channels' && (
            <>
              <section className="sc-card st-card" aria-labelledby="st-channels">
                {cardHead(
                  'st-channels',
                  t('settings.channels.title', 'Connected channels'),
                  isPremium
                    ? t('settings.channels.limitPro', 'Your plan allows up to 3 accounts per platform.')
                    : t('settings.channels.limitFree', 'The Free plan allows 1 account per platform.'),
                  <Button
                    leftSection={<IconPlus size={16} />}
                    onClick={handleConnectAdditionalAccount}
                    loading={accountsLoading}
                  >
                    {t('settings.channels.add', 'Add channel')}
                  </Button>
                )}

                {accountsLoading && channelRows.length === 0 ? (
                  <Group justify="center" gap={8} py="lg">
                    <Loader size="sm" />
                    <Text fz={13} c="dimmed">{t('settings.threads.loading', 'Loading accounts…')}</Text>
                  </Group>
                ) : channelRows.length === 0 ? (
                  <p className="st-help" style={{ textAlign: 'center', padding: '24px 0' }}>
                    {t('settings.channels.empty', 'No channels connected yet. Add one to schedule posts and see analytics.')}
                  </p>
                ) : (
                  <ul className="st-accounts" style={{ listStyle: 'none', padding: 0 }}>
                    {channelRows.map((row) => {
                      const isBroken = rowNeedsReconnect(row);
                      const connectedOn = formatDate(row.connectedAt);
                      return (
                        <li key={row.key} className="st-account">
                          <div className="st-account-who">
                            <span className="st-avatar">
                              <Avatar src={row.avatar} alt="" radius="xl" size={40}>
                                {(row.name || '?').charAt(0).toUpperCase()}
                              </Avatar>
                              <PlatformMark channelType={row.type} size="sm" />
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div className="st-account-name">
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                                  {row.name}
                                </span>
                                {isBroken ? (
                                  <span className="sc-badge sc-badge-warning">
                                    {t('settings.channels.needsReconnect', 'Needs reconnecting')}
                                  </span>
                                ) : (
                                  <span className="sc-badge sc-badge-success">{t('settings.channels.active', 'Active')}</span>
                                )}
                                {row.isPrimary && channelRows.filter((r) => r.type === row.type).length > 1 && (
                                  <span className="sc-badge sc-badge-plain">{t('settings.threads.primaryBadge', 'Primary')}</span>
                                )}
                              </div>
                              <div className="st-account-meta">
                                {getPlatformName(row.type)} · {row.detail}
                                {connectedOn ? ` · ${t('settings.channels.connectedOn', 'Connected')} ${connectedOn}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="st-actions">
                            {row.onSetPrimary && (
                              <Button variant="subtle" color="gray" onClick={row.onSetPrimary} disabled={accountsLoading}>
                                {t('settings.threads.setPrimaryButton', 'Make primary')}
                              </Button>
                            )}
                            {row.onReconnect && (
                              <Button
                                variant={isBroken ? 'light' : 'default'}
                                leftSection={isBroken ? <IconRefresh size={16} /> : null}
                                onClick={row.onReconnect}
                                disabled={accountsLoading}
                              >
                                {t('settings.channels.reconnect', 'Reconnect')}
                              </Button>
                            )}
                            <Button variant="subtle" color="red" onClick={row.onDisconnect} disabled={accountsLoading}>
                              {t('settings.threads.disconnectButton', 'Disconnect')}
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="sc-card st-card" aria-labelledby="st-import">
                {cardHead('st-import', t('settings.channels.importTitle', 'Sync and import'))}
                <div className="st-row">
                  <div>
                    <p className="st-row-label">{t('settings.data.management.syncLabel')}</p>
                    <p className="st-help">
                      {selectedAccount && !isAllAccounts
                        ? t('settings.data.management.syncDescription', { accountHandle: `@${selectedAccount.handle || selectedAccount.username}` })
                        : t('settings.data.management.syncDescriptionDefault')}
                    </p>
                  </div>
                  <Button
                    variant="default"
                    leftSection={<IconCloudDownload size={16} />}
                    onClick={handleDataRefresh}
                    loading={syncLoading}
                    disabled={!selectedAccountId}
                  >
                    {syncLoading ? t('settings.data.management.syncing') : t('settings.data.management.syncButton')}
                  </Button>
                </div>
                <div className="st-row">
                  <div>
                    <p className="st-row-label">{t('settings.channels.csvTitle', 'Import posts from CSV')}</p>
                    <p className="st-help">
                      {t('settings.channels.csvDescription', 'Schedule many posts at once from a spreadsheet.')}
                    </p>
                  </div>
                  <Button
                    variant="default"
                    leftSection={<IconFileTypeCsv size={16} />}
                    onClick={() => setCsvUploadOpen(true)}
                  >
                    {t('settings.channels.csvButton', 'Upload CSV')}
                  </Button>
                </div>
              </section>
            </>
          )}

          {/* BRAND VOICE TAB */}
          {activeTab === 'brand' && (
            <>
              <section className="sc-card st-card" aria-labelledby="st-brand">
                {cardHead(
                  'st-brand',
                  selectedSet
                    ? t('settings.brand.titleWithBrand', { defaultValue: 'Brand voice · {{name}}', name: selectedSet.name })
                    : t('settings.brand.title', 'Brand voice'),
                  <>
                    {t('settings.brand.purpose', 'Sidecar\'s AI uses this when it writes or rewrites posts for you, so suggestions sound like you.')}{' '}
                    {selectedSet
                      ? t('settings.brand.appliesToBrandSet', { defaultValue: 'Applies to the {{name}} brand set. Posts generated for accounts in this brand will use these pillars and voice.', name: selectedSet.name })
                      : selectedAccount && !isAllAccounts
                        ? t('settings.brand.appliesToAccount', { defaultValue: 'Applies to @{{handle}}. Switch accounts in the sidebar to edit another.', handle: selectedAccount.handle || selectedAccount.username })
                        : t('settings.brand.appliesToAll', 'Applies to all accounts.')}
                  </>,
                  brandProfile && !loadingBrand ? (
                    <Button variant="default" onClick={() => { setBrandSetupBrandSetId(selectedSetId || null); setBrandSetupOpen(true); }}>
                      {t('settings.brand.editButton', 'Edit')}
                    </Button>
                  ) : null
                )}

                {brandSets.length > 1 && (
                  <Group gap={8} mb="md" pt="xs">
                    <Text fz={12} fw={600} c="dimmed">
                      {t('settings.brand.brandSetSelector', 'Select brand set:')}
                    </Text>
                    {brandSets.map((bs) => (
                      <Button
                        key={bs.id}
                        variant={selectedSetId === bs.id ? 'filled' : 'default'}
                        size="xs"
                        onClick={() => selectBrandSet(bs.id)}
                      >
                        {bs.name}
                      </Button>
                    ))}
                  </Group>
                )}

                {loadingBrand ? (
                  <Group justify="center" gap={8} py="md">
                    <Loader size="sm" />
                    <Text fz={13} c="dimmed">{t('settings.brand.loading', 'Loading brand profile…')}</Text>
                  </Group>
                ) : brandProfile ? (
                  <div className="st-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div>
                      <p className="st-row-label">{brandProfile.brandName}</p>
                      {brandProfile.description && <p className="st-help">{brandProfile.description}</p>}
                    </div>
                    <dl className="st-facts">
                      {[
                        { label: t('settings.brand.tone', 'Tone'), value: brandProfile.tone },
                        { label: t('settings.brand.writingStyle', 'Writing style'), value: brandProfile.writingStyle },
                        { label: t('settings.brand.targetAudience', 'Target audience'), value: brandProfile.targetAudience },
                        { label: t('settings.brand.industry', 'Industry'), value: brandProfile.industry },
                        { label: t('settings.brand.contentPillars', 'Content pillars'), value: brandProfile.contentPillars?.join(', ') },
                      ].filter((item) => item.value).map((item) => (
                        <div key={item.label}>
                          <dt>{item.label}</dt>
                          <dd>{item.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : (
                  <div className="st-row">
                    <div>
                      <p className="st-help">
                        {selectedSet
                          ? t('settings.brand.noProfileForBrand', { defaultValue: 'No brand voice set up for {{name}} yet. Posts generated for this brand will lack tailored voice and pillars until configured.', name: selectedSet.name })
                          : t('settings.brand.noProfile', 'No brand voice set up yet.')}
                      </p>
                    </div>
                    <Button onClick={() => { setBrandSetupBrandSetId(selectedSetId || null); setBrandSetupOpen(true); }}>
                      {selectedSet
                        ? t('settings.brand.setupButtonForBrand', { defaultValue: 'Set up {{name}} brand voice', name: selectedSet.name })
                        : t('settings.brand.setupButton', 'Set up brand voice')}
                    </Button>
                  </div>
                )}
              </section>

              <BrandSetManager
                onConfigureBrandVoice={(bs) => {
                  selectBrandSet(bs.id);
                  setBrandSetupBrandSetId(bs.id);
                  setBrandSetupOpen(true);
                }}
              />
            </>
          )}

          {/* NOTIFICATIONS TAB */}
          {activeTab === 'notifications' && (
            <>
              <section className="sc-card st-card" aria-labelledby="st-web-notifications">
                {cardHead(
                  'st-web-notifications',
                  t('settings.notifications.browserTitle', 'Browser notifications'),
                  t('settings.notifications.browserHelp', 'Alerts in this browser when a post fails or your weekly report is ready.'),
                  webNotificationPermission === 'denied' ? (
                    <span className="sc-badge sc-badge-danger">{t('settings.notifications.blocked', 'Blocked')}</span>
                  ) : webNotifications.enabled ? (
                    <Switch
                      aria-label={t('settings.notifications.browserTitle', 'Browser notifications')}
                      checked
                      onChange={handleDisableWebNotifications}
                      disabled={notificationsLoading}
                    />
                  ) : (
                    <Button variant="default" onClick={handleEnableWebNotifications} disabled={notificationsLoading}>
                      {t('settings.notifications.enable', 'Enable')}
                    </Button>
                  )
                )}

                {webNotificationPermission === 'denied' && (
                  <p className="st-help">
                    {t('settings.notifications.blockedHelp', "Your browser is blocking notifications for this site. Allow them in your browser's site settings, then reload.")}
                  </p>
                )}

                {webNotifications.enabled && (
                  <>
                    <div className="st-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
                      <div>
                        <p className="st-row-label">{t('settings.notifications.failures', 'Publishing failures')}</p>
                      </div>
                      {renderNotificationSwitch(t('settings.notifications.failures', 'Publishing failures'), webNotifications.failures, (value) =>
                        setWebNotifications((prev) => ({ ...prev, failures: value })))}
                    </div>
                    <div className="st-row">
                      <div>
                        <p className="st-row-label">{t('settings.notifications.weeklyReady', 'Weekly report ready')}</p>
                      </div>
                      {renderNotificationSwitch(t('settings.notifications.weeklyReady', 'Weekly report ready'), webNotifications.weeklyReport, (value) =>
                        setWebNotifications((prev) => ({ ...prev, weeklyReport: value })))}
                    </div>
                  </>
                )}
              </section>

              <section className="sc-card st-card" aria-labelledby="st-email-notifications">
                {cardHead('st-email-notifications', t('settings.notifications.emailTitle', 'Email'))}
                {emailOptions.map((item) => (
                  <div key={item.key} className="st-row">
                    <div>
                      <p className="st-row-label">{item.label}</p>
                      <p className="st-help">{item.description}</p>
                    </div>
                    {renderNotificationSwitch(item.label, emailNotifications[item.key], (value) =>
                      setEmailNotifications((prev) => ({ ...prev, [item.key]: value })))}
                  </div>
                ))}
              </section>
            </>
          )}

          {/* PLAN & BILLING TAB */}
          {activeTab === 'subscription' && (
            <>
              <BillingStatus showDetails={true} />

              <section className="sc-card st-card" aria-labelledby="st-usage">
                {cardHead(
                  'st-usage',
                  t('settings.usage.title', 'Usage'),
                  isPremium && premiumUsage?.billingPeriod?.periodEnd
                    ? t('settings.usage.resets', {
                        defaultValue: 'Resets {{date}}.',
                        date: new Date(premiumUsage.billingPeriod.periodEnd).toLocaleDateString(getAppLocale(), { month: 'short', day: 'numeric', year: 'numeric' }),
                      })
                    : !isPremium && freeTierUsage
                      ? t('settings.usage.freeResets', 'Free plan limits reset at the start of each month.')
                      : null
                )}
                {usageRows ? (
                  usageRows.map((row) => <UsageRow key={row.key} label={row.label} used={row.used} limit={row.limit} t={t} />)
                ) : (
                  <Group gap={8}>
                    <Loader size="xs" />
                    <Text fz={13} c="dimmed">{t('settings.usage.loading', 'Loading usage…')}</Text>
                  </Group>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      <CSVUploadModal
        opened={csvUploadOpen}
        onClose={() => setCsvUploadOpen(false)}
        onUploadComplete={(posts: CSVPostRow[]) => {
          notifications.show({
            title: 'Posts scheduled',
            message: `Scheduled ${posts.length} posts from your CSV.`,
            color: 'green',
          });
        }}
      />

      <BrandSetupWizard
        opened={brandSetupOpen}
        onClose={() => {
          setBrandSetupOpen(false);
          setBrandSetupBrandSetId(null);
        }}
        onComplete={handleBrandSetupComplete}
        existingBrand={brandProfile}
        brandSetId={brandSetupBrandSetId || selectedSetId || null}
      />

      <ChannelSelectionModal
        opened={channelSelectOpen}
        onClose={() => setChannelSelectOpen(false)}
        onChannelSelect={handleChannelSelect}
      />

      <TelegramConnectModal
        opened={telegramConnectOpen}
        onClose={() => setTelegramConnectOpen(false)}
        onConnect={handleConnectTelegramAccount}
        loading={telegramConnecting}
      />

      <MastodonConnectModal
        opened={mastodonConnectOpen}
        onClose={() => setMastodonConnectOpen(false)}
        onConnect={handleConnectMastodonAccount}
        loading={mastodonConnecting}
      />

      <BlueskyConnectModal
        opened={blueskyConnectOpen}
        onClose={() => setBlueskyConnectOpen(false)}
        onConnect={handleConnectBlueskyAccount}
        loading={blueskyConnecting}
      />

      <ConfirmDialog />
    </Container>
  );
};

export default Settings;
