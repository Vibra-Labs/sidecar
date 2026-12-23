import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { FREE_LIMITS } from '../config/pricing';
import { useAuth } from './AuthContext';
import { useImpersonation } from './ImpersonationContext';
import billingService from '../services/billingService';
import { checkBetaPremiumAccess } from '../services/betaUsers';
import { getApiBaseUrl } from '../services/api';

/** The subscription object returned by GET /billing/status. */
export interface Subscription {
  plan?: string;
  status?: string;
  introUsed?: boolean;
  [field: string]: unknown;
}

export interface FreeTierUsage {
  analysesUsed: number;
  postsGenerated: number;
  analysesRemaining: number;
  postsRemaining: number;
  analysesLimit: number;
  postsLimit: number;
  hasUsedFreeAnalysis: boolean;
  hasUsedAllFreePosts: boolean;
}

export interface UsageCounter {
  used?: number;
  limit?: number;
  remaining?: number;
  [field: string]: unknown;
}

export interface PremiumUsage {
  analysis?: UsageCounter;
  contentGeneration?: UsageCounter;
  billingPeriod?: { periodEnd?: string; [field: string]: unknown };
}

export interface FreeTierLimits {
  maxScheduledPosts: number;
  aiGenerationAllowed: boolean;
  aiAnalysisAllowed: boolean;
  monthlyAnalyses: number;
  monthlyPosts: number;
  analysesRemaining: number;
  postsRemaining: number;
}

export interface BillingContextValue {
  subscription: Subscription | null;
  loading: boolean;
  error: string | null;
  isPremium: boolean;
  isBetaUser: boolean;
  hasUsedIntro: boolean;
  isFreeTier: boolean;
  freeTierLimits: FreeTierLimits;
  freeTierUsage: FreeTierUsage | null;
  premiumUsage: PremiumUsage | null;
  refreshSubscription: () => Promise<void>;
  refreshFreeTierUsage: () => Promise<void>;
  refreshUsageInfo: () => Promise<void>;
}

/** The body of GET /analysis/usage. */
interface UsageResponse {
  isFreeTier?: boolean;
  isPremium?: boolean;
  freeTier?: Omit<FreeTierUsage, 'hasUsedFreeAnalysis' | 'hasUsedAllFreePosts'>;
  analysis?: UsageCounter;
  contentGeneration?: UsageCounter;
  billingPeriod?: PremiumUsage['billingPeriod'];
}

const BillingContext = createContext<BillingContextValue | null>(null);

export const useBilling = (): BillingContextValue => {
  const context = useContext(BillingContext);
  if (!context) {
    throw new Error('useBilling must be used within a BillingProvider');
  }
  return context;
};

export const BillingProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { user } = useAuth();
  const { isImpersonating } = useImpersonation();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isBetaUser, setIsBetaUser] = useState<boolean>(false);
  const [freeTierUsage, setFreeTierUsage] = useState<FreeTierUsage | null>(null);
  const [premiumUsage, setPremiumUsage] = useState<PremiumUsage | null>(null);

  const loadSubscription = async (): Promise<void> => {
    if (!user) {
      setSubscription(null);
      setIsBetaUser(false);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // Beta access is checked by email, which would be the admin's while impersonating
      const betaStatus = isImpersonating ? false : await checkBetaPremiumAccess(user.email);
      setIsBetaUser(betaStatus);

      // While impersonating, the API returns the impersonated customer's subscription
      const { subscription } = await billingService.getStatus();
      setSubscription(subscription as Subscription | null);
    } catch (err) {
      console.error('Failed to load subscription:', err);
      setError(err instanceof Error ? err.message : null);
      setSubscription(null);
      setIsBetaUser(false);
    } finally {
      setLoading(false);
    }
  };

  // Fetch usage info from API (works for both free and premium users)
  const loadUsageInfo = useCallback(async (): Promise<void> => {
    if (!user) {
      setFreeTierUsage(null);
      setPremiumUsage(null);
      return;
    }

    try {
      const token = await user.getIdToken();
      const baseUrl = getApiBaseUrl();
      const response = await fetch(`${baseUrl}/analysis/usage`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        const data = (await response.json()) as UsageResponse;
        if (data.isFreeTier && data.freeTier) {
          setFreeTierUsage({
            analysesUsed: data.freeTier.analysesUsed,
            postsGenerated: data.freeTier.postsGenerated,
            analysesRemaining: data.freeTier.analysesRemaining,
            postsRemaining: data.freeTier.postsRemaining,
            analysesLimit: data.freeTier.analysesLimit,
            postsLimit: data.freeTier.postsLimit,
            hasUsedFreeAnalysis: data.freeTier.analysesRemaining === 0,
            hasUsedAllFreePosts: data.freeTier.postsRemaining === 0,
          });
          setPremiumUsage(null);
        } else if (data.isPremium) {
          // Store premium usage info
          setPremiumUsage({
            analysis: data.analysis,
            contentGeneration: data.contentGeneration,
            billingPeriod: data.billingPeriod,
          });
          setFreeTierUsage(null);
        } else {
          setFreeTierUsage(null);
          setPremiumUsage(null);
        }
      }
    } catch (err) {
      console.error('Failed to load usage info:', err);
    }
  }, [user]);

  // Backward compatibility alias
  const loadFreeTierUsage = loadUsageInfo;

  useEffect(() => {
    loadSubscription();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isImpersonating]);

  // Align premium detection with backend logic (plan contains "professional" and status is active/trialing/past_due)
  const planLc = (subscription?.plan || '').toString().toLowerCase();
  const statusLc = (subscription?.status || '').toString().toLowerCase();
  const isProfessionalPlan = planLc === 'professional'
    || planLc.startsWith('professional-')
    || planLc.includes('professional');
  const isActiveStatus = ['active', 'trialing', 'past_due'].includes(statusLc);

  // Grant premium access if either:
  // 1. User has an active professional subscription, OR
  // 2. User is a beta user (automatic premium features)
  const isPremium = (isProfessionalPlan && isActiveStatus) || isBetaUser;

  // Check if user has used their intro offer
  const hasUsedIntro = subscription?.introUsed === true;

  // Free tier configuration - now with AI features (limited)
  const isFreeTier = !isPremium && !!user; // Logged in but not premium

  // Load usage info for both free tier and premium users
  useEffect(() => {
    if (user) {
      loadUsageInfo();
    } else {
      setFreeTierUsage(null);
      setPremiumUsage(null);
    }
  }, [user, isPremium, loadUsageInfo]);

  // Free tier limits. AI credits refill each calendar month; the backend reports the live numbers.
  const analysesLimit = freeTierUsage?.analysesLimit ?? FREE_LIMITS.analysesPerMonth;
  const postsLimit = freeTierUsage?.postsLimit ?? FREE_LIMITS.aiPostsPerMonth;
  const freeTierLimits: FreeTierLimits = {
    maxScheduledPosts: FREE_LIMITS.scheduledPosts,
    aiGenerationAllowed: !freeTierUsage?.hasUsedAllFreePosts,
    aiAnalysisAllowed: !freeTierUsage?.hasUsedFreeAnalysis,
    monthlyAnalyses: analysesLimit,
    monthlyPosts: postsLimit,
    analysesRemaining: freeTierUsage?.analysesRemaining ?? analysesLimit,
    postsRemaining: freeTierUsage?.postsRemaining ?? postsLimit,
  };

  const value: BillingContextValue = {
    subscription,
    loading,
    error,
    isPremium,
    isBetaUser,
    hasUsedIntro,
    isFreeTier,
    freeTierLimits,
    freeTierUsage,
    premiumUsage,
    refreshSubscription: loadSubscription,
    refreshFreeTierUsage: loadFreeTierUsage,
    refreshUsageInfo: loadUsageInfo,
  };

  return (
    <BillingContext.Provider value={value}>
      {children}
    </BillingContext.Provider>
  );
};
