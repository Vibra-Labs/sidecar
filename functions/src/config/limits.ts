/**
 * Centralized Limits Configuration
 *
 * This file contains all usage limits for the application.
 * Update these values to change limits across the entire system.
 */

export const LIMITS = {
  // Premium tier limits (per billing period)
  PREMIUM: {
    AI_ANALYSES: 12,
    CONTENT_GENERATION: 180,
    TEXT_IMPROVEMENTS: 2000, // Safety cap - effectively "unlimited"
    BASE_BRAND_SETS: 1,      // 1 brand set included with Pro
  },

  // Free tier limits (AI credits reset each calendar month)
  FREE_TIER: {
    AI_ANALYSES: 3,
    CONTENT_GENERATION: 15,
    TEXT_IMPROVEMENTS: 10,
    MAX_SCHEDULED_POSTS: 5,  // Queued (pending/scheduled) posts at one time
    MAX_BRAND_SETS: 0,       // Free users don't have brand sets
  },

  // Brand Set pricing (monthly)
  BRAND_SETS: {
    ADD_ON_PRICE_MONTHLY: 10,   // $10/month per additional set
    ADD_ON_PRICE_ANNUAL: 96,    // $96/year per additional set (20% off)
  },
} as const;

// Helper functions to get limits
export const getPremiumLimits = () => LIMITS.PREMIUM;
export const getFreeTierLimits = () => LIMITS.FREE_TIER;

// Export individual limits for backward compatibility
export const MONTHLY_AI_ANALYSIS_LIMIT = LIMITS.PREMIUM.AI_ANALYSES;
export const MONTHLY_CONTENT_GENERATION_LIMIT = LIMITS.PREMIUM.CONTENT_GENERATION;
export const MONTHLY_TEXT_IMPROVEMENT_LIMIT = LIMITS.PREMIUM.TEXT_IMPROVEMENTS;
export const FREE_TIER_ANALYSES_LIMIT = LIMITS.FREE_TIER.AI_ANALYSES;
export const FREE_TIER_POSTS_LIMIT = LIMITS.FREE_TIER.CONTENT_GENERATION;
export const FREE_TIER_IMPROVEMENTS_LIMIT = LIMITS.FREE_TIER.TEXT_IMPROVEMENTS;
export const FREE_TIER_MAX_SCHEDULED_POSTS = LIMITS.FREE_TIER.MAX_SCHEDULED_POSTS;
