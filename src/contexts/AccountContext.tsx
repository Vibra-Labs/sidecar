import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { useImpersonation } from './ImpersonationContext';
import threadsApiService, { ThreadsAccountLimits } from '../services/threadsApi';
import blueskyApiService from '../services/blueskyApi';
import facebookApiService from '../services/facebookApi';
import instagramApiService from '../services/instagramApi';
import mastodonApiService from '../services/mastodonApi';
import telegramApiService from '../services/telegramApi';
import { ChannelAccount } from '../services/channelApi';
import { pickInitialAccountId } from '../utils/initialAccountSelection';

/** The virtual account selected when the user picks "All Accounts" (id 'all'). */
export interface AllAccountsSelection {
  accountId: 'all';
  handle: string;
  displayName: string;
  avatarUrl: null;
  channelType: 'all';
  isAllAccounts: true;
  accountsList: ChannelAccount[];
}

export type AccountPlatform = 'threads' | 'bluesky' | 'facebook' | 'instagram' | 'mastodon' | 'telegram';

/** Load error per platform, or null when that platform loaded fine. */
export type AccountErrors = Record<AccountPlatform, string | null>;

export interface AccountContextValue {
  accounts: ChannelAccount[];
  selectedAccountId: string | null;
  selectedAccount: ChannelAccount | AllAccountsSelection | null;
  primaryAccount: ChannelAccount | null;
  limits: ThreadsAccountLimits;
  loading: boolean;
  errors: AccountErrors;
  hasErrors: boolean;
  errorCount: number;
  selectAccount: (accountId: string | null) => void;
  refreshAccounts: () => Promise<void>;
  loadAccounts: () => Promise<void>;
  isAllAccounts: boolean;
  isAllAccountsMode: boolean;
  ALL_ACCOUNTS_ID: string;
}

const AccountContext = createContext<AccountContextValue | null>(null);

// Special constant for "All Accounts" selection
// Note: Cannot use __ prefix/suffix as Firestore doesn't allow field names starting/ending with __
export const ALL_ACCOUNTS_ID = '_all_accounts_';

const DEFAULT_LIMITS: ThreadsAccountLimits = { current: 0, max: 1, canAddMore: false };

const getErrorMessage = (err: unknown): string | undefined => (
  typeof err === 'object' && err !== null ? (err as { message?: string }).message : undefined
);

export const useAccount = (): AccountContextValue => {
  const context = useContext(AccountContext);
  if (!context) {
    throw new Error('useAccount must be used within an AccountProvider');
  }
  return context;
};

export const AccountProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { user } = useAuth();
  const { isImpersonating, impersonationState } = useImpersonation();
  const [accounts, setAccounts] = useState<ChannelAccount[]>([]);
  // Initialize selectedAccountId from localStorage immediately to prevent flash
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('selectedAccountId');
    } catch (error) {
      console.error('Failed to read selected account from storage:', error);
      return null;
    }
  });
  const [limits, setLimits] = useState<ThreadsAccountLimits>({ ...DEFAULT_LIMITS });
  const [loading, setLoading] = useState<boolean>(true); // Start as true to indicate initial load
  // Track errors for each platform so UI can show warnings
  const [errors, setErrors] = useState<AccountErrors>({
    threads: null,
    bluesky: null,
    facebook: null,
    instagram: null,
    mastodon: null,
    telegram: null,
  });

  // Check if "All Accounts" mode is selected
  const isAllAccountsMode = selectedAccountId === ALL_ACCOUNTS_ID;

  const loadAccounts = async (): Promise<void> => {
    // Always call the API - it will respect impersonation via headers
    if (!user) {
      setAccounts([]);
      setSelectedAccountId(null);
      setLimits({ ...DEFAULT_LIMITS });
      return;
    }

    try {
      setLoading(true);
      // Reset errors at the start of each load
      const newErrors: AccountErrors = {
        threads: null,
        bluesky: null,
        facebook: null,
        instagram: null,
        mastodon: null,
        telegram: null,
      };

      // Load all platform accounts in parallel, tracking errors
      const [threadsData, blueskyData, facebookData, instagramData, mastodonData, telegramData] = await Promise.all([
        threadsApiService.getAccounts().catch((err: unknown) => {
          console.error('Failed to load Threads accounts:', err);
          newErrors.threads = getErrorMessage(err) || 'Failed to load Threads accounts';
          return { accounts: [], limits: { ...DEFAULT_LIMITS } };
        }),
        blueskyApiService.getAccounts().catch((err: unknown) => {
          console.error('Failed to load Bluesky accounts:', err);
          newErrors.bluesky = getErrorMessage(err) || 'Failed to load Bluesky accounts';
          return { accounts: [], limits: { current: 0, limit: 1, canAddMore: false } };
        }),
        facebookApiService.getPages().catch((err: unknown) => {
          console.error('Failed to load Facebook pages:', err);
          newErrors.facebook = getErrorMessage(err) || 'Failed to load Facebook pages';
          return { pages: [], limits: { current: 0, limit: 1, canAddMore: false } };
        }),
        instagramApiService.getAccounts().catch((err: unknown) => {
          console.error('Failed to load Instagram accounts:', err);
          newErrors.instagram = getErrorMessage(err) || 'Failed to load Instagram accounts';
          return { accounts: [], limits: { current: 0, limit: 1, canAddMore: false } };
        }),
        mastodonApiService.getAccounts().catch((err: unknown) => {
          console.error('Failed to load Mastodon accounts:', err);
          newErrors.mastodon = getErrorMessage(err) || 'Failed to load Mastodon accounts';
          return { accounts: [], limits: { current: 0, limit: 1, canAddMore: false } };
        }),
        telegramApiService.getAccounts().catch((err: unknown) => {
          console.error('Failed to load Telegram accounts:', err);
          newErrors.telegram = getErrorMessage(err) || 'Failed to load Telegram accounts';
          return { accounts: [], limits: { current: 0, limit: 1, canAddMore: false } };
        })
      ]);

      // Update errors state
      setErrors(newErrors);

      // Combine accounts from all platforms
      const threadsAccounts: ChannelAccount[] = (threadsData.accounts || []).map(acc => ({
        ...acc,
        channelType: 'threads'
      }));

      const blueskyAccounts: ChannelAccount[] = (blueskyData.accounts || []).map(acc => ({
        ...acc,
        channelType: 'bluesky',
        // Normalize Bluesky account structure to match Threads
        accountId: acc.id as string | undefined
      }));

      const facebookAccounts: ChannelAccount[] = (facebookData.pages || []).map(page => ({
        ...page,
        channelType: 'facebook',
        // Normalize Facebook page structure
        accountId: page.id,
        handle: page.name,
        displayName: page.name,
        avatarUrl: page.pictureUrl
      }));

      const instagramAccounts: ChannelAccount[] = (instagramData.accounts || []).map(acc => ({
        ...acc,
        channelType: 'instagram',
        // Normalize Instagram account structure
        accountId: acc.accountId,
        handle: acc.username,
        displayName: acc.name || acc.username,
        avatarUrl: acc.profilePictureUrl
      }));

      const mastodonAccounts: ChannelAccount[] = (mastodonData.accounts || []).map(acc => ({
        ...acc,
        channelType: 'mastodon',
        // Normalize Mastodon account structure
        accountId: (acc.id as string | undefined) || acc.accountId,
        handle: acc.handle,
        displayName: (acc.displayName as string | undefined) || acc.handle,
        avatarUrl: acc.avatarUrl as string | null | undefined
      }));

      const telegramAccounts: ChannelAccount[] = (telegramData.accounts || []).map(acc => ({
        ...acc,
        channelType: 'telegram',
        // Normalize Telegram account structure
        accountId: acc.id || acc.accountId,
        handle: acc.handle || acc.botUsername,
        displayName: acc.channelTitle || acc.channelUsername || acc.botUsername,
        avatarUrl: null // Telegram Bot API doesn't provide avatar URLs
      }));

      const accountsList: ChannelAccount[] = [...threadsAccounts, ...blueskyAccounts, ...facebookAccounts, ...instagramAccounts, ...mastodonAccounts, ...telegramAccounts];

      setAccounts(accountsList);

      // Use Threads limits for the overall account limit (since it's the primary platform)
      setLimits(threadsData.limits || { ...DEFAULT_LIMITS });

      // Auto-select account logic
      // Don't use localStorage when impersonating to avoid conflicts
      const savedAccountId = !isImpersonating ? localStorage.getItem('selectedAccountId') : null;

      const accountId: string | null = pickInitialAccountId(savedAccountId, accountsList);
      setSelectedAccountId(accountId);
      if (!isImpersonating) {
        if (accountId) {
          localStorage.setItem('selectedAccountId', accountId);
        } else {
          localStorage.removeItem('selectedAccountId');
        }
      }
    } catch (error) {
      console.error('Failed to load accounts:', error);
      setAccounts([]);
      setSelectedAccountId(null);
      setLimits({ ...DEFAULT_LIMITS });
    } finally {
      setLoading(false);
    }
  };

  // Load accounts when user changes OR impersonation state changes
  useEffect(() => {
    loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isImpersonating, impersonationState]);

  const selectAccount = (accountId: string | null): void => {
    setSelectedAccountId(accountId);
    if (accountId) {
      localStorage.setItem('selectedAccountId', accountId);
    } else {
      localStorage.removeItem('selectedAccountId');
    }
  };

  const refreshAccounts = async (): Promise<void> => {
    await loadAccounts();
  };

  // Check if "All Accounts" is selected
  const isAllAccounts = selectedAccountId === 'all';

  // Get current selected account object
  // When 'all' is selected, create a virtual aggregated account
  const selectedAccount = useMemo((): ChannelAccount | AllAccountsSelection | null => {
    if (selectedAccountId === 'all' && accounts.length > 0) {
      // Create aggregated "All Accounts" virtual account
      return {
        accountId: 'all',
        handle: 'All Accounts',
        displayName: 'All Accounts',
        avatarUrl: null,
        channelType: 'all',
        isAllAccounts: true,
        accountsList: accounts, // Include all accounts for reference
      };
    }
    return accounts.find(acc => acc.accountId === selectedAccountId || (acc as { id?: string }).id === selectedAccountId) || null;
  }, [selectedAccountId, accounts]);

  // Get primary account
  const primaryAccount = accounts.find(acc => acc.isPrimary) || null;

  // Check if any platform had errors
  const hasErrors = Object.values(errors).some(e => e !== null);
  const errorCount = Object.values(errors).filter(e => e !== null).length;

  const value: AccountContextValue = {
    accounts,
    selectedAccountId,
    selectedAccount,
    primaryAccount,
    limits,
    loading,
    // Error state - allows UI to show warnings for failed platforms
    errors,
    hasErrors,
    errorCount,
    selectAccount,
    refreshAccounts,
    loadAccounts,
    // "All Accounts" mode helpers
    isAllAccounts,
    isAllAccountsMode,
    ALL_ACCOUNTS_ID,
  };

  return (
    <AccountContext.Provider value={value}>
      {children}
    </AccountContext.Provider>
  );
};
