import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { apiService, ThreadsAccount } from '../services/api';
import { useAuth } from './AuthContext';

interface AccountContextType {
  accounts: ThreadsAccount[];
  selectedAccount: ThreadsAccount | null;
  loading: boolean;
  error: string | null;
  selectAccount: (account: ThreadsAccount) => void;
  refreshAccounts: () => Promise<void>;
}

const AccountContext = createContext<AccountContextType | null>(null);

interface AccountProviderProps {
  children: ReactNode;
}

export function AccountProvider({ children }: AccountProviderProps) {
  const { user } = useAuth();
  const [accounts, setAccounts] = useState<ThreadsAccount[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<ThreadsAccount | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshAccounts = useCallback(async () => {
    if (!user) {
      setAccounts([]);
      setSelectedAccount(null);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const fetchedAccounts = await apiService.getAccounts();
      console.log('[AccountContext] Fetched accounts:', fetchedAccounts);
      setAccounts(fetchedAccounts);

      // Auto-select first account if none selected
      if (!selectedAccount && fetchedAccounts.length > 0) {
        console.log('[AccountContext] Auto-selecting first account:', fetchedAccounts[0]);
        setSelectedAccount(fetchedAccounts[0]);
      }
    } catch (err: any) {
      console.error('Failed to fetch accounts:', err);
      setError(err.message || 'Failed to load accounts');
    } finally {
      setLoading(false);
    }
  }, [user, selectedAccount]);

  // Fetch accounts when user changes
  useEffect(() => {
    if (user) {
      refreshAccounts();
    } else {
      setAccounts([]);
      setSelectedAccount(null);
    }
  }, [user]);

  const selectAccount = (account: ThreadsAccount) => {
    setSelectedAccount(account);
  };

  const value: AccountContextType = {
    accounts,
    selectedAccount,
    loading,
    error,
    selectAccount,
    refreshAccounts,
  };

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextType {
  const context = useContext(AccountContext);
  if (!context) {
    throw new Error('useAccount must be used within an AccountProvider');
  }
  return context;
}

export default AccountContext;
