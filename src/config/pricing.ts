/**
 * Single source of truth for prices, plan naming, guarantees, and plan limits shown in the UI.
 * Backend enforcement lives in functions/src (config/limits.ts, dao/firestore.ts); keep in sync.
 */
export const MONTHLY_PRICE: number = 15;
export const ANNUAL_PRICE: number = 150;
export const ANNUAL_SAVINGS_PERCENT: number = Math.round((1 - ANNUAL_PRICE / (MONTHLY_PRICE * 12)) * 100);
export const ANNUAL_MONTHLY_EQUIVALENT: string = (ANNUAL_PRICE / 12).toFixed(2);

export const TRIAL_DAYS: number = 7;
export const GUARANTEE_DAYS: number = 7;
export const PLAN_NAME: string = 'Professional';

export const FREE_LIMITS = {
  scheduledPosts: 5,
  analysesPerMonth: 3,
  aiPostsPerMonth: 15,
  linkInBioPages: 1,
  linksPerPage: 5,
  mediaItems: 20,
} as const;

export const PRO_LIMITS = {
  analysesPerMonth: 12,
  aiPostsPerMonth: 180,
  linkInBioPages: 5,
  linksPerPage: 100,
} as const;

export type PlanType = 'monthly' | 'annual' | 'yearly';

const PLAN_VALUES: Record<PlanType, number> = { monthly: MONTHLY_PRICE, annual: ANNUAL_PRICE, yearly: ANNUAL_PRICE };

export function getPlanValue(planType: string): number {
  return PLAN_VALUES[planType as PlanType] ?? MONTHLY_PRICE;
}
