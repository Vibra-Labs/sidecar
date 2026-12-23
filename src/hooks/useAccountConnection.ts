import { useState, useCallback, useRef, useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { notifications } from '@mantine/notifications';
import { useAccount } from '../contexts/AccountContext';
import threadsApiService from '../services/threadsApi';
import blueskyApiService from '../services/blueskyApi';
import instagramApiService from '../services/instagramApi';
import facebookApiService from '../services/facebookApi';
import mastodonApiService from '../services/mastodonApi';
import telegramApiService from '../services/telegramApi';
import analyticsService from '../services/analyticsService';
import type { ThreadsAuthStartResult } from '../services/threadsApi';
import type { AccountLimits, ChannelAccount } from '../services/channelApi';
import { validateMastodonInstance, validateTelegramBotToken, validateTelegramChannelId } from '../utils/validation/channelValidation';

const HOSTING_ORIGIN = process.env.REACT_APP_HOSTING_ORIGIN || 'https://your-project-id.web.app';

/** A Threads OAuth request waiting for the logout-first confirmation. */
export interface PendingThreadsAuth {
  authResult: ThreadsAuthStartResult;
  existingAccountIds: Set<string | undefined>;
  timestamp: number;
  logoutWindow?: Window | null;
}

/** Messages the OAuth popups post back to this window. */
interface AuthPopupMessage {
  type?: string;
  source?: string;
  message?: string;
  account?: { id?: string; accountId?: string; handle?: string };
  profile?: { id?: string; accountId?: string; username?: string };
  pages?: { id?: string }[];
  pageCount?: number;
}

type AuthMessageEvent = MessageEvent<AuthPopupMessage | null | undefined>;

export interface ChannelLimits {
  bluesky: AccountLimits;
  instagram: AccountLimits;
  facebook: AccountLimits;
  mastodon: AccountLimits;
  telegram: AccountLimits;
}

export interface UseAccountConnectionParams {
  onConnected?: (platform: string, accountId: string | undefined) => void;
}

export interface UseAccountConnectionResult {
  connectChannel: (channelId?: string | null) => void;
  reconnectAccount: (account: ChannelAccount) => Promise<void>;
  copyReconnectLink: (account?: ChannelAccount) => Promise<string | null>;
  reconnectingAccount: ChannelAccount | null;
  setReconnectingAccount: Dispatch<SetStateAction<ChannelAccount | null>>;
  connecting: boolean;
  channelSelectOpen: boolean;
  setChannelSelectOpen: Dispatch<SetStateAction<boolean>>;
  openChannelSelect: () => void;
  handleChannelSelect: (channelId: string) => void;
  blueskyModalOpen: boolean;
  setBlueskyModalOpen: Dispatch<SetStateAction<boolean>>;
  blueskyConnecting: boolean;
  handleConnectBlueskyAccount: (identifier: string, appPassword: string) => Promise<void>;
  mastodonModalOpen: boolean;
  setMastodonModalOpen: Dispatch<SetStateAction<boolean>>;
  mastodonConnecting: boolean;
  handleConnectMastodonAccount: (instanceUrl: string) => Promise<void>;
  telegramModalOpen: boolean;
  setTelegramModalOpen: Dispatch<SetStateAction<boolean>>;
  telegramConnecting: boolean;
  handleConnectTelegramAccount: (botToken: string, channelId: string) => Promise<void>;
  pendingAuth: PendingThreadsAuth | null;
  logoutModalOpen: boolean;
  setLogoutModalOpen: Dispatch<SetStateAction<boolean>>;
  handleContinueAuth: () => void;
  channelLimits: ChannelLimits;
}

/** Helper to check if a postMessage event origin is trusted. */
function isAllowedOrigin(event: MessageEvent): boolean {
  return event.origin === window.location.origin || event.origin === HOSTING_ORIGIN;
}

/**
 * useAccountConnection — centralised channel-connection logic.
 *
 * Extracted from Sidebar.js so any page (Welcome, Dashboard, Settings …)
 * can trigger a connection flow with a single `connectChannel(channelId)` call.
 */
export function useAccountConnection({ onConnected }: UseAccountConnectionParams = {}): UseAccountConnectionResult {
  const { t } = useTranslation();
  const { accounts, limits, refreshAccounts, selectAccount } = useAccount();

  // ----- per-platform limit state -----
  const [blueskyLimits, setBlueskyLimits] = useState<AccountLimits>({ current: 0, limit: 1, canAddMore: true });
  const [instagramLimits, setInstagramLimits] = useState<AccountLimits>({ current: 0, limit: 1, canAddMore: true });
  const [facebookLimits, setFacebookLimits] = useState<AccountLimits>({ current: 0, limit: 1, canAddMore: true });
  const [mastodonLimits, setMastodonLimits] = useState<AccountLimits>({ current: 0, limit: 1, canAddMore: true });
  const [telegramLimits, setTelegramLimits] = useState<AccountLimits>({ current: 0, limit: 1, canAddMore: true });

  // ----- credential-modal state -----
  const [blueskyModalOpen, setBlueskyModalOpen] = useState<boolean>(false);
  const [blueskyConnecting, setBlueskyConnecting] = useState<boolean>(false);

  const [mastodonModalOpen, setMastodonModalOpen] = useState<boolean>(false);
  const [mastodonConnecting, setMastodonConnecting] = useState<boolean>(false);

  const [telegramModalOpen, setTelegramModalOpen] = useState<boolean>(false);
  const [telegramConnecting, setTelegramConnecting] = useState<boolean>(false);

  // ----- Threads logout-first confirmation flow -----
  const [pendingAuth, setPendingAuth] = useState<PendingThreadsAuth | null>(null);
  const [logoutModalOpen, setLogoutModalOpen] = useState<boolean>(false);
  const [reconnectingAccount, setReconnectingAccount] = useState<ChannelAccount | null>(null);
  const reconnectingAccountRef = useRef<ChannelAccount | null>(null);

  // ----- channel-selection modal (used by Sidebar) -----
  const [channelSelectOpen, setChannelSelectOpen] = useState<boolean>(false);

  // Generic connecting indicator
  const [connecting, setConnecting] = useState<boolean>(false);

  // ----- cleanup tracking (prevents leaks on unmount) -----
  const cleanupRef = useRef<Array<() => void>>([]);

  useEffect(() => {
    return () => {
      cleanupRef.current.forEach(fn => fn());
      cleanupRef.current = [];
    };
  }, []);

  /** Register a teardown function that runs on unmount (safety net). */
  const registerCleanup = useCallback((fn: () => void): void => {
    cleanupRef.current.push(fn);
  }, []);

  /** Remove a specific teardown after normal completion. */
  const unregisterCleanup = useCallback((fn: () => void): void => {
    cleanupRef.current = cleanupRef.current.filter(f => f !== fn);
  }, []);

  // ---------- limit loaders (return fresh limits to avoid stale-state race) ----------

  const loadBlueskyLimits = useCallback(async (): Promise<AccountLimits> => {
    try {
      const result = await blueskyApiService.getAccounts();
      const newLimits = result.limits || { current: 0, limit: 1, canAddMore: true };
      setBlueskyLimits(newLimits);
      return newLimits;
    } catch (error) {
      console.error('Failed to load Bluesky limits:', error);
      return { current: 0, limit: 1, canAddMore: true };
    }
  }, []);

  const loadInstagramLimits = useCallback(async (): Promise<AccountLimits> => {
    try {
      const result = await instagramApiService.getAccounts();
      const newLimits = result.limits || { current: 0, limit: 1, canAddMore: true };
      setInstagramLimits(newLimits);
      return newLimits;
    } catch (error) {
      console.error('Failed to load Instagram limits:', error);
      return { current: 0, limit: 1, canAddMore: true };
    }
  }, []);

  const loadFacebookLimits = useCallback(async (): Promise<AccountLimits> => {
    try {
      const result = await facebookApiService.getPages();
      const newLimits = result.limits || { current: 0, limit: 1, canAddMore: true };
      setFacebookLimits(newLimits);
      return newLimits;
    } catch (error) {
      console.error('Failed to load Facebook limits:', error);
      return { current: 0, limit: 1, canAddMore: true };
    }
  }, []);

  const loadMastodonLimits = useCallback(async (): Promise<AccountLimits> => {
    try {
      const result = await mastodonApiService.getAccounts();
      const newLimits = result.limits || { current: 0, limit: 1, canAddMore: true };
      setMastodonLimits(newLimits);
      return newLimits;
    } catch (error) {
      console.error('Failed to load Mastodon limits:', error);
      return { current: 0, limit: 1, canAddMore: true };
    }
  }, []);

  const loadTelegramLimits = useCallback(async (): Promise<AccountLimits> => {
    try {
      const result = await telegramApiService.getAccounts();
      const newLimits = result.limits || { current: 0, limit: 1, canAddMore: true };
      setTelegramLimits(newLimits);
      return newLimits;
    } catch (error) {
      console.error('Failed to load Telegram limits:', error);
      return { current: 0, limit: 1, canAddMore: true };
    }
  }, []);

  const loadAllLimits = useCallback((): void => {
    loadBlueskyLimits();
    loadInstagramLimits();
    loadFacebookLimits();
    loadMastodonLimits();
    loadTelegramLimits();
  }, [loadBlueskyLimits, loadInstagramLimits, loadFacebookLimits, loadMastodonLimits, loadTelegramLimits]);

  // ---------- helpers ----------

  const handleSuccess = useCallback((platform: string, accountId: string | undefined): void => {
    analyticsService.trackAccountConnected(platform);
    onConnected?.(platform, accountId);
  }, [onConnected]);

  // ---------- Threads ----------

  /** Open the Threads OAuth popup for a prepared auth request. */
  const openThreadsAuthPopup = useCallback((pending: PendingThreadsAuth): void => {
    const { authResult, existingAccountIds, timestamp, logoutWindow } = pending;

    if (logoutWindow && !logoutWindow.closed) {
      logoutWindow.close();
    }

    setLogoutModalOpen(false);
    let completedAuth = false;

    notifications.show({
      id: 'account-connect',
      title: t('notifications.chooseAccount'),
      message: t('notifications.chooseAccountMessage'),
      color: 'blue',
      loading: false,
      autoClose: 5000,
    });

    const popup = window.open(
      authResult.authorizationUrl,
      `threads-auth-${timestamp}`,
      'width=500,height=600,scrollbars=yes,resizable=yes,toolbar=no,location=no,status=no,menubar=no'
    );

    if (!popup) {
      notifications.hide('account-connect');
      notifications.show({
        title: t('notifications.popupBlocked'),
        message: t('notifications.popupBlockedMessage'),
        color: 'red',
      });
      return;
    }

    const handleMessage = async (event: AuthMessageEvent): Promise<void> => {
      const data = event.data;
      if (!data || (data.source && data.source.includes('devtools'))) return;
      if (!isAllowedOrigin(event)) return;

      if (data.type === 'THREADS_AUTH_SUCCESS') {
        completedAuth = true;
        notifications.hide('account-connect');
        await refreshAccounts();

        // The success message always carries the connected account
        const account = data.account as NonNullable<AuthPopupMessage['account']>;
        const newAccountId = `${account.id}_${account.id}`;
        const isNewAccount = !existingAccountIds.has(newAccountId);

        const targetAccount = reconnectingAccountRef.current;
        const targetHandle = targetAccount?.handle || targetAccount?.displayName;
        const connectedHandle = account.handle;
        const isMismatch = Boolean(
          targetHandle &&
          connectedHandle &&
          targetHandle.toLowerCase().replace(/^@/, '') !== connectedHandle.toLowerCase().replace(/^@/, '')
        );

        if (isMismatch) {
          notifications.show({
            title: t('notifications.accountMismatchTitle', 'Connected different account'),
            message: t(
              'notifications.accountMismatchMsg',
              'Connected @{{connectedHandle}} instead of @{{targetHandle}}. If you wanted to reconnect @{{targetHandle}}, switch accounts on Threads or open the reconnect link in Incognito.',
              {
                connectedHandle: connectedHandle?.replace(/^@/, ''),
                targetHandle: targetHandle?.replace(/^@/, ''),
              }
            ),
            color: 'yellow',
            autoClose: 9000,
          });
          selectAccount(newAccountId);
          handleSuccess('threads', newAccountId);
        } else if (isNewAccount) {
          notifications.show({
            title: t('notifications.newAccountConnected'),
            message: t('notifications.welcomeMessage', { handle: account.handle }),
            color: 'blue',
          });
          selectAccount(newAccountId);
          handleSuccess('threads', newAccountId);
        } else {
          notifications.show({
            title: t('notifications.accountReconnected'),
            message: t('notifications.accountReconnectedMessage', { handle: account.handle }),
            color: 'green',
          });
          selectAccount(newAccountId);
        }

        reconnectingAccountRef.current = null;
        setReconnectingAccount(null);
        popup.close();
        teardown();
      } else if (data.type === 'THREADS_AUTH_ERROR') {
        completedAuth = true;
        notifications.hide('account-connect');
        reconnectingAccountRef.current = null;
        setReconnectingAccount(null);
        notifications.show({
          title: t('notifications.connectionFailed'),
          message: data.message || t('notifications.connectionFailedMessage'),
          color: 'red',
        });
        popup.close();
        teardown();
      }
    };

    window.addEventListener('message', handleMessage);

    const checkClosed = setInterval(() => {
      if (popup && popup.closed) {
        notifications.hide('account-connect');
        // If closed without completing auth, notify user how to switch accounts if they were reconnecting
        if (!completedAuth && reconnectingAccountRef.current) {
          const target = reconnectingAccountRef.current;
          const handle = (target.handle || target.displayName || 'account').replace(/^@/, '');
          notifications.show({
            id: 'threads-switch-helper',
            title: t('notifications.switchAccountTitle', 'Need to switch account?'),
            message: t(
              'notifications.switchAccountMsg',
              'Meta connects whichever account is active in your browser. Switch profiles on threads.net or copy the reconnect link from the account menu to authorize in Incognito.',
              { handle }
            ),
            color: 'blue',
            autoClose: 9000,
          });
        }
        reconnectingAccountRef.current = null;
        setReconnectingAccount(null);
        teardown();
      }
    }, 1000);

    const teardown = (): void => {
      window.removeEventListener('message', handleMessage);
      clearInterval(checkClosed);
      unregisterCleanup(teardown);
    };
    registerCleanup(teardown);
  }, [t, refreshAccounts, selectAccount, handleSuccess, registerCleanup, unregisterCleanup]);

  const handleConnectThreads = useCallback(async (isReconnect: boolean = false): Promise<void> => {
    setChannelSelectOpen(false);

    if (!isReconnect && !limits.canAddMore) {
      notifications.show({
        title: t('notifications.accountLimitReached'),
        message: limits.current >= limits.max
          ? t('notifications.accountLimitMessage', {
            limit: limits.max,
            upgradeMessage: limits.max === 1 ? t('notifications.upgradeToPremium') : ''
          })
          : t('notifications.cannotAddMore'),
        color: 'orange',
      });
      return;
    }

    setConnecting(true);
    try {
      const existingAccountIds = new Set(accounts.map(acc => acc.accountId || (acc as { id?: string }).id));
      const authResult = await threadsApiService.startThreadsAuth(false);

      const pending: PendingThreadsAuth = {
        authResult,
        existingAccountIds,
        timestamp: Date.now(),
      };
      setPendingAuth(pending);

      // 1-Click connect & reconnect: open the OAuth popup directly without an upfront modal.
      // If the user needs to switch profiles, they can cancel to get the switch hint, or use "Copy reconnect link (Incognito)".
      openThreadsAuthPopup(pending);
    } catch (error) {
      console.error('Account connection error:', error);
      notifications.show({
        title: t('notifications.connectionFailed'),
        message: (error as Error).message || t('notifications.connectionFailedMessage'),
        color: 'red',
      });
    } finally {
      setConnecting(false);
    }
  }, [limits, accounts, t, openThreadsAuthPopup]);

  const handleContinueAuth = useCallback((): void => {
    if (!pendingAuth) return;
    openThreadsAuthPopup(pendingAuth);
  }, [pendingAuth, openThreadsAuthPopup]);

  // ---------- Instagram ----------

  const handleConnectInstagram = useCallback(async (isReconnect: boolean = false): Promise<void> => {
    setChannelSelectOpen(false);

    if (!isReconnect) {
      // Load fresh limits to avoid stale state
      const currentLimits = await loadInstagramLimits();

      if (!currentLimits.canAddMore) {
        notifications.show({
          title: t('notifications.accountLimitReached', 'Account Limit Reached'),
          message: currentLimits.limit === 1
            ? t('notifications.singleAccountLimit', 'You can only connect one account per channel.')
            : t('notifications.platformLimitReached', {
              limit: currentLimits.limit,
              platform: 'Instagram',
              defaultValue: `You've reached your limit of ${currentLimits.limit} Instagram accounts.`,
            }),
          color: 'orange',
        });
        return;
      }
    }

    setConnecting(true);
    try {
      const { authorizationUrl } = instagramApiService.startAuth(false);

      const popup = window.open(
        authorizationUrl,
        'instagram-auth',
        'width=500,height=700,scrollbars=yes,resizable=yes'
      );

      const handleMessage = (event: AuthMessageEvent): void => {
        if (!event.data) return;
        if (!isAllowedOrigin(event)) return;

        if (event.data.type === 'INSTAGRAM_AUTH_SUCCESS') {
          notifications.show({
            title: t('notifications.accountConnected', 'Account Connected!'),
            message: `Successfully connected @${event.data.profile?.username || 'Instagram account'}`,
            color: 'green',
          });
          const newAccountId = event.data.profile?.accountId || event.data.profile?.id;
          refreshAccounts().then(() => {
            if (newAccountId) selectAccount(newAccountId);
          });
          handleSuccess('instagram', newAccountId);
          popup?.close();
          setConnecting(false);
          teardown();
        } else if (event.data.type === 'INSTAGRAM_AUTH_ERROR') {
          notifications.show({
            title: t('notifications.connectionFailed', 'Connection Failed'),
            message: event.data.message || t('notifications.connectionFailedMessage', 'Failed to connect Instagram account.'),
            color: 'red',
          });
          popup?.close();
          setConnecting(false);
          teardown();
        }
      };

      window.addEventListener('message', handleMessage);

      const teardown = (): void => {
        window.removeEventListener('message', handleMessage);
        unregisterCleanup(teardown);
      };
      registerCleanup(teardown);
    } catch (error) {
      console.error('Failed to start Instagram auth:', error);
      setConnecting(false);
      notifications.show({
        title: t('notifications.connectionFailed', 'Connection Failed'),
        message: t('notifications.connectionFailedStart', 'Failed to start Instagram authentication.'),
        color: 'red',
      });
    }
  }, [loadInstagramLimits, t, refreshAccounts, selectAccount, handleSuccess, registerCleanup, unregisterCleanup]);

  // ---------- Facebook ----------

  const handleConnectFacebook = useCallback(async (isReconnect: boolean = false): Promise<void> => {
    setChannelSelectOpen(false);

    if (!isReconnect) {
      // Load fresh limits to avoid stale state
      const currentLimits = await loadFacebookLimits();

      if (!currentLimits.canAddMore) {
        notifications.show({
          title: t('notifications.accountLimitReached', 'Account Limit Reached'),
          message: currentLimits.limit === 1
            ? t('notifications.singleAccountLimit', 'You can only connect one account per channel.')
            : t('notifications.platformLimitReached', {
              limit: currentLimits.limit,
              platform: 'Facebook',
              defaultValue: `You've reached your limit of ${currentLimits.limit} Facebook pages.`,
            }),
          color: 'orange',
        });
        return;
      }
    }

    setConnecting(true);
    try {
      const popup = window.open(
        'about:blank',
        'facebook-auth',
        'width=600,height=700,scrollbars=yes,resizable=yes'
      );

      const result = await facebookApiService.startAuth();
      const { authorizationUrl } = (result || {}) as { authorizationUrl?: string };

      if (!authorizationUrl) {
        popup?.close();
        setConnecting(false);
        notifications.show({
          title: t('notifications.connectionFailed', 'Connection Failed'),
          message: t('notifications.noAuthUrl', 'Failed to get Facebook authorization URL.'),
          color: 'red',
        });
        return;
      }

      if (popup) {
        popup.location.href = authorizationUrl;
      } else {
        setConnecting(false);
        notifications.show({
          title: t('notifications.popupBlocked', 'Popup Blocked'),
          message: t('notifications.popupBlockedFacebook', 'Please allow popups for this site to connect Facebook.'),
          color: 'orange',
        });
        return;
      }

      const handleMessage = (event: AuthMessageEvent): void => {
        if (!event.data) return;
        if (!isAllowedOrigin(event)) return;

        if (event.data.type === 'FACEBOOK_AUTH_SUCCESS') {
          notifications.show({
            title: t('notifications.pagesConnected', 'Pages Connected!'),
            message: `Successfully connected ${event.data.pageCount || 1} Facebook page(s)`,
            color: 'green',
          });
          const firstPageId = event.data.pages?.[0]?.id;
          refreshAccounts().then(() => {
            if (firstPageId) selectAccount(firstPageId);
          });
          handleSuccess('facebook', firstPageId);
          popup?.close();
          setConnecting(false);
          teardown();
        } else if (event.data.type === 'FACEBOOK_AUTH_ERROR') {
          notifications.show({
            title: t('notifications.connectionFailed', 'Connection Failed'),
            message: event.data.message || t('notifications.connectionFailedMessage', 'Failed to connect Facebook account.'),
            color: 'red',
          });
          popup?.close();
          setConnecting(false);
          teardown();
        }
      };

      window.addEventListener('message', handleMessage);

      const checkClosed = setInterval(() => {
        if (popup && popup.closed) {
          setConnecting(false);
          teardown();
        }
      }, 1000);

      const teardown = (): void => {
        window.removeEventListener('message', handleMessage);
        clearInterval(checkClosed);
        unregisterCleanup(teardown);
      };
      registerCleanup(teardown);
    } catch (error) {
      console.error('Failed to start Facebook auth:', error);
      setConnecting(false);
      notifications.show({
        title: t('notifications.connectionFailed', 'Connection Failed'),
        message: t('notifications.connectionFailedStart', 'Failed to start Facebook authentication.'),
        color: 'red',
      });
    }
  }, [loadFacebookLimits, t, refreshAccounts, selectAccount, handleSuccess, registerCleanup, unregisterCleanup]);

  // ---------- Bluesky ----------

  const handleOpenBlueskyConnect = useCallback(async (isReconnect: boolean = false): Promise<void> => {
    setChannelSelectOpen(false);

    if (!isReconnect) {
      // Load fresh limits to avoid stale state
      const currentLimits = await loadBlueskyLimits();

      if (!currentLimits.canAddMore) {
        notifications.show({
          title: t('notifications.accountLimitReached', 'Account Limit Reached'),
          message: currentLimits.limit === 1
            ? t('notifications.upgradeToPremiumBluesky', 'Upgrade to Premium to connect multiple Bluesky accounts.')
            : t('notifications.platformLimitReached', {
              limit: currentLimits.limit,
              platform: 'Bluesky',
              defaultValue: `You've reached your limit of ${currentLimits.limit} Bluesky accounts.`,
            }),
          color: 'orange',
        });
        return;
      }
    }

    setBlueskyModalOpen(true);
  }, [loadBlueskyLimits, t]);

  const handleConnectBlueskyAccount = useCallback(async (identifier: string, appPassword: string): Promise<void> => {
    if (!identifier || !appPassword) {
      notifications.show({
        title: t('notifications.missingInfo', 'Missing Information'),
        message: t('notifications.blueskyMissingFields', 'Please enter your Bluesky handle and app password.'),
        color: 'orange',
      });
      return;
    }

    setBlueskyConnecting(true);
    try {
      const result = await blueskyApiService.connectAccount(identifier, appPassword, false);

      notifications.show({
        title: t('notifications.accountConnected', 'Account Connected!'),
        message: `Successfully connected @${result.account?.handle || identifier}`,
        color: 'green',
      });

      setBlueskyModalOpen(false);

      await refreshAccounts();
      const connectedId = result.account?.id as string | undefined;
      if (connectedId) {
        selectAccount(connectedId);
      }
      handleSuccess('bluesky', connectedId);
    } catch (error) {
      console.error('Failed to connect Bluesky account:', (error as Error).message);
      notifications.show({
        title: t('notifications.connectionFailed', 'Connection Failed'),
        message: (error as Error).message || t('notifications.blueskyConnectionFailed', 'Failed to connect Bluesky account. Please check your credentials.'),
        color: 'red',
      });
      throw error;
    } finally {
      setBlueskyConnecting(false);
    }
  }, [t, refreshAccounts, selectAccount, handleSuccess]);

  // ---------- Mastodon ----------

  const handleOpenMastodonConnect = useCallback(async (isReconnect: boolean = false): Promise<void> => {
    setChannelSelectOpen(false);

    if (!isReconnect) {
      // Load fresh limits to avoid stale state
      const currentLimits = await loadMastodonLimits();

      if (!currentLimits.canAddMore) {
        notifications.show({
          title: t('notifications.accountLimitReached', 'Account Limit Reached'),
          message: currentLimits.limit === 1
            ? t('notifications.upgradeToPremiumMastodon', 'Upgrade to Premium to connect multiple Mastodon accounts.')
            : t('notifications.platformLimitReached', {
              limit: currentLimits.limit,
              platform: 'Mastodon',
              defaultValue: `You've reached your limit of ${currentLimits.limit} Mastodon accounts.`,
            }),
          color: 'orange',
        });
        return;
      }
    }

    setMastodonModalOpen(true);
  }, [loadMastodonLimits, t]);

  const handleConnectMastodonAccount = useCallback(async (instanceUrl: string): Promise<void> => {
    const error = validateMastodonInstance(instanceUrl);
    if (error) {
      notifications.show({
        title: t('notifications.invalidInstance', 'Invalid Instance'),
        message: error,
        color: 'orange',
      });
      throw new Error(error);
    }

    setMastodonConnecting(true);
    try {
      const cleanedInstance = instanceUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
      const result = await mastodonApiService.startAuth(cleanedInstance);
      const { authorizationUrl } = result || {};

      if (!authorizationUrl) {
        throw new Error('Failed to get authorization URL');
      }

      const popup = window.open(
        authorizationUrl,
        'mastodon-auth',
        'width=600,height=700,scrollbars=yes,resizable=yes'
      );

      if (!popup) {
        notifications.show({
          title: t('notifications.popupBlocked', 'Popup Blocked'),
          message: t('notifications.popupBlockedMastodon', 'Please allow popups for this site to connect Mastodon.'),
          color: 'orange',
        });
        setMastodonConnecting(false);
        throw new Error('Popup blocked');
      }

      setMastodonModalOpen(false);

      const handleMessage = (event: AuthMessageEvent): void => {
        if (!event.data) return;
        if (!isAllowedOrigin(event)) return;

        if (event.data.type === 'MASTODON_AUTH_SUCCESS') {
          notifications.show({
            title: t('notifications.accountConnected', 'Account Connected!'),
            message: `Successfully connected @${event.data.account?.handle || 'Mastodon account'}`,
            color: 'green',
          });
          const newAccountId = event.data.account?.accountId || event.data.account?.id;
          refreshAccounts().then(() => {
            if (newAccountId) selectAccount(newAccountId);
          });
          handleSuccess('mastodon', newAccountId);
          popup?.close();
          teardown();
        } else if (event.data.type === 'MASTODON_AUTH_ERROR') {
          notifications.show({
            title: t('notifications.connectionFailed', 'Connection Failed'),
            message: event.data.message || t('notifications.mastodonConnectionFailed', 'Failed to connect Mastodon account.'),
            color: 'red',
          });
          popup?.close();
          teardown();
        }
      };

      window.addEventListener('message', handleMessage);

      const teardown = (): void => {
        window.removeEventListener('message', handleMessage);
        unregisterCleanup(teardown);
      };
      registerCleanup(teardown);
    } catch (err) {
      console.error('Failed to connect Mastodon account:', err);
      notifications.show({
        title: t('notifications.connectionFailed', 'Connection Failed'),
        message: (err as Error).message || t('notifications.mastodonConnectionFailed', 'Failed to connect Mastodon account.'),
        color: 'red',
      });
      throw err;
    } finally {
      setMastodonConnecting(false);
    }
  }, [t, refreshAccounts, selectAccount, handleSuccess, registerCleanup, unregisterCleanup]);

  // ---------- Telegram ----------

  const handleOpenTelegramConnect = useCallback(async (isReconnect: boolean = false): Promise<void> => {
    setChannelSelectOpen(false);

    if (!isReconnect) {
      // Load fresh limits to avoid stale state
      const currentLimits = await loadTelegramLimits();

      if (!currentLimits.canAddMore) {
        notifications.show({
          title: t('notifications.accountLimitReached', 'Account Limit Reached'),
          message: currentLimits.limit === 1
            ? t('notifications.telegramSingleLimit', 'You can only connect one Telegram bot per account.')
            : t('notifications.platformLimitReached', {
              limit: currentLimits.limit,
              platform: 'Telegram',
              defaultValue: `You've reached your limit of ${currentLimits.limit} Telegram bots.`,
            }),
          color: 'orange',
        });
        return;
      }
    }

    setTelegramModalOpen(true);
  }, [loadTelegramLimits, t]);

  const handleConnectTelegramAccount = useCallback(async (botToken: string, channelId: string): Promise<void> => {
    const tokenError = validateTelegramBotToken(botToken);
    const channelError = validateTelegramChannelId(channelId);

    if (tokenError) {
      notifications.show({ title: t('notifications.invalidBotToken', 'Invalid Bot Token'), message: tokenError, color: 'orange' });
      throw new Error(tokenError);
    }
    if (channelError) {
      notifications.show({ title: t('notifications.invalidChannelId', 'Invalid Channel ID'), message: channelError, color: 'orange' });
      throw new Error(channelError);
    }

    setTelegramConnecting(true);
    try {
      const result = await telegramApiService.connectAccount(botToken, channelId, false);

      notifications.show({
        title: t('notifications.botConnected', 'Bot Connected!'),
        message: `Successfully connected Telegram bot to channel ${result.account?.channelId || channelId}`,
        color: 'green',
      });

      setTelegramModalOpen(false);

      await refreshAccounts();
      if (result.account?.id) {
        selectAccount(result.account.id);
      }
      handleSuccess('telegram', result.account?.id);
    } catch (err) {
      console.error('Failed to connect Telegram account:', err);
      notifications.show({
        title: t('notifications.connectionFailed', 'Connection Failed'),
        message: (err as Error).message || t('notifications.telegramConnectionFailed', 'Failed to connect Telegram bot. Please check your bot token and channel ID.'),
        color: 'red',
      });
      throw err;
    } finally {
      setTelegramConnecting(false);
    }
  }, [t, refreshAccounts, selectAccount, handleSuccess]);

  // ---------- channel router ----------

  const handleChannelSelect = useCallback((channelId: string): void => {
    switch (channelId) {
      case 'threads':
        handleConnectThreads();
        break;
      case 'bluesky':
        handleOpenBlueskyConnect();
        break;
      case 'mastodon':
        handleOpenMastodonConnect();
        break;
      case 'instagram':
        handleConnectInstagram();
        break;
      case 'facebook':
        handleConnectFacebook();
        break;
      case 'telegram':
        handleOpenTelegramConnect();
        break;
      default:
        console.error('Unknown channel:', channelId);
    }
  }, [handleConnectThreads, handleOpenBlueskyConnect, handleOpenMastodonConnect, handleConnectInstagram, handleConnectFacebook, handleOpenTelegramConnect]);

  /** Open the channel-selection modal (loads limits first). */
  const openChannelSelect = useCallback((): void => {
    loadAllLimits();
    setChannelSelectOpen(true);
  }, [loadAllLimits]);

  /**
   * Main entry point — connect a specific channel by id.
   * If no channelId is provided, opens the channel selection modal.
   * Each handler loads its own limits fresh to avoid stale state.
   */
  const connectChannel = useCallback((channelId?: string | null): void => {
    if (!channelId) {
      openChannelSelect();
      return;
    }
    handleChannelSelect(channelId);
  }, [openChannelSelect, handleChannelSelect]);

  /**
   * Reconnect / re-authenticate an existing connected account.
   * Bypasses the plan channel limit check since this account is already linked.
   */
  const reconnectAccount = useCallback(async (account: ChannelAccount): Promise<void> => {
    setReconnectingAccount(account);
    reconnectingAccountRef.current = account;
    const channelType = account.channelType;
    switch (channelType) {
      case 'threads':
        await handleConnectThreads(true);
        break;
      case 'instagram':
        await handleConnectInstagram(true);
        break;
      case 'facebook':
        await handleConnectFacebook(true);
        break;
      case 'bluesky':
        await handleOpenBlueskyConnect(true);
        break;
      case 'mastodon':
        await handleOpenMastodonConnect(true);
        break;
      case 'telegram':
        await handleOpenTelegramConnect(true);
        break;
      default:
        console.warn('Unknown channel type for reconnect:', channelType);
        handleChannelSelect(channelType);
    }
  }, [handleConnectThreads, handleConnectInstagram, handleConnectFacebook, handleOpenBlueskyConnect, handleOpenMastodonConnect, handleOpenTelegramConnect, handleChannelSelect]);

  /**
   * Generates and copies an authorization URL to clipboard.
   * Allows users to paste it into an Incognito / Private window to authenticate a specific profile
   * without logging out of their primary browser session.
   */
  const copyReconnectLink = useCallback(async (account?: ChannelAccount): Promise<string | null> => {
    try {
      const targetAccount = account || reconnectingAccount || reconnectingAccountRef.current;
      if (targetAccount) {
        setReconnectingAccount(targetAccount);
        reconnectingAccountRef.current = targetAccount;
      }
      const authResult = await threadsApiService.startThreadsAuth(false);
      const url = authResult?.authorizationUrl;
      if (url) {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
        }
        const handle = (targetAccount?.handle || targetAccount?.displayName || '').replace(/^@/, '');
        notifications.show({
          title: t('notifications.linkCopied', 'Link Copied!'),
          message: handle
            ? t('notifications.linkCopiedForAccount', {
                handle,
                defaultValue: `Authorization link copied. Paste it into a Private / Incognito window to sign into @${handle} directly.`,
              })
            : t(
                'notifications.linkCopiedIncognitoMessage',
                'Authorization link copied. Paste it into a Private / Incognito window to sign in without logging out here.'
              ),
          color: 'green',
          autoClose: 7000,
        });
        return url;
      }
      return null;
    } catch (err) {
      console.error('Failed to copy reconnect link:', err);
      notifications.show({
        title: t('notifications.connectionFailed', 'Connection Failed'),
        message: (err as Error).message || t('notifications.connectionFailedMessage', 'Failed to generate authorization link.'),
        color: 'red',
      });
      return null;
    }
  }, [reconnectingAccount, t]);

  return {
    // Main API
    connectChannel,
    reconnectAccount,
    copyReconnectLink,
    reconnectingAccount,
    setReconnectingAccount,
    connecting,

    // Channel selection modal
    channelSelectOpen,
    setChannelSelectOpen,
    openChannelSelect,
    handleChannelSelect,

    // Bluesky credential modal
    blueskyModalOpen,
    setBlueskyModalOpen,
    blueskyConnecting,
    handleConnectBlueskyAccount,

    // Mastodon credential modal
    mastodonModalOpen,
    setMastodonModalOpen,
    mastodonConnecting,
    handleConnectMastodonAccount,

    // Telegram credential modal
    telegramModalOpen,
    setTelegramModalOpen,
    telegramConnecting,
    handleConnectTelegramAccount,

    // Threads logout confirmation flow
    pendingAuth,
    logoutModalOpen,
    setLogoutModalOpen,
    handleContinueAuth,

    // Limits (for ChannelSelectionModal)
    channelLimits: {
      bluesky: blueskyLimits,
      instagram: instagramLimits,
      facebook: facebookLimits,
      mastodon: mastodonLimits,
      telegram: telegramLimits,
    },
  };
}
