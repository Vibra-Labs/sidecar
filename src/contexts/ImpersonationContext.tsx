import React, { createContext, useContext, useState, useEffect } from 'react';
import adminService from '../services/adminService';
import { BrandProfile } from '../services/api';

/** The looked-up user an admin chooses to impersonate. */
export interface ImpersonationUserInfo {
  userId: string;
  email?: string;
  displayName?: string;
  accounts?: unknown[];
  brandProfile?: BrandProfile | null;
  /** The admin lookup returns a status string such as 'active'. */
  subscriptionStatus?: unknown;
}

/** The active impersonation session, persisted to sessionStorage under 'impersonation'. */
export interface ImpersonationState {
  sessionId: string;
  targetUserId: string;
  targetEmail?: string;
  targetDisplayName?: string;
  accounts?: unknown[];
  brandProfile?: BrandProfile | null;
  subscriptionStatus?: unknown;
  expiresAt: string;
  startedAt: string;
}

export interface ImpersonationContextValue {
  impersonationState: ImpersonationState | null;
  isImpersonating: boolean;
  loading: boolean;
  startImpersonation: (userInfo: ImpersonationUserInfo, reason?: string) => Promise<ImpersonationState>;
  endImpersonation: () => Promise<void>;
  getTargetUserId: () => string | null;
  getTargetUserInfo: () => ImpersonationUserInfo | null;
}

const ImpersonationContext = createContext<ImpersonationContextValue | null>(null);

export const useImpersonation = (): ImpersonationContextValue => {
  const context = useContext(ImpersonationContext);
  if (!context) {
    throw new Error('useImpersonation must be used within ImpersonationProvider');
  }
  return context;
};

export const ImpersonationProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const [impersonationState, setImpersonationState] = useState<ImpersonationState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  // Load impersonation state from sessionStorage on mount
  useEffect(() => {
    const savedState = sessionStorage.getItem('impersonation');
    if (savedState) {
      try {
        const parsed = JSON.parse(savedState) as ImpersonationState;
        // Check if session is still valid (not expired)
        if (parsed.expiresAt && new Date(parsed.expiresAt) > new Date()) {
          setImpersonationState(parsed);
        } else {
          // Expired, clear it
          sessionStorage.removeItem('impersonation');
        }
      } catch (error) {
        console.error('Failed to parse impersonation state:', error);
        sessionStorage.removeItem('impersonation');
      }
    }
    setLoading(false);
  }, []);

  // Save impersonation state to sessionStorage whenever it changes
  useEffect(() => {
    if (impersonationState) {
      sessionStorage.setItem('impersonation', JSON.stringify(impersonationState));
    } else {
      sessionStorage.removeItem('impersonation');
    }
  }, [impersonationState]);

  const startImpersonation = async (
    userInfo: ImpersonationUserInfo,
    reason: string = 'Testing'
  ): Promise<ImpersonationState> => {
    try {
      // Create impersonation session on backend
      const session = await adminService.createImpersonationSession(userInfo.userId, reason);

      const state: ImpersonationState = {
        sessionId: session.sessionId as string,
        targetUserId: userInfo.userId,
        targetEmail: userInfo.email,
        targetDisplayName: userInfo.displayName,
        accounts: userInfo.accounts,
        brandProfile: userInfo.brandProfile,
        subscriptionStatus: userInfo.subscriptionStatus,
        expiresAt: session.expiresAt as string,
        startedAt: new Date().toISOString(),
      };

      setImpersonationState(state);
      return state;
    } catch (error) {
      console.error('Failed to start impersonation:', error);
      throw error;
    }
  };

  const endImpersonation = async (): Promise<void> => {
    if (!impersonationState?.sessionId) return;

    try {
      // End session on backend
      await adminService.endImpersonationSession(impersonationState.sessionId);
    } catch (error) {
      console.error('Failed to end impersonation session:', error);
      // Continue anyway to clear local state
    }

    // Clear state
    setImpersonationState(null);
    sessionStorage.removeItem('impersonation');

    // Reload to clear any cached data
    window.location.reload();
  };

  const isImpersonating = !!impersonationState;

  const getTargetUserId = (): string | null => {
    return impersonationState?.targetUserId || null;
  };

  const getTargetUserInfo = (): ImpersonationUserInfo | null => {
    if (!impersonationState) return null;
    return {
      userId: impersonationState.targetUserId,
      email: impersonationState.targetEmail,
      displayName: impersonationState.targetDisplayName,
      accounts: impersonationState.accounts,
      brandProfile: impersonationState.brandProfile,
      subscriptionStatus: impersonationState.subscriptionStatus,
    };
  };

  const value: ImpersonationContextValue = {
    impersonationState,
    isImpersonating,
    loading,
    startImpersonation,
    endImpersonation,
    getTargetUserId,
    getTargetUserInfo,
  };

  return (
    <ImpersonationContext.Provider value={value}>
      {children}
    </ImpersonationContext.Provider>
  );
};
