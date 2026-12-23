import {
  MONTHLY_PRICE,
  ANNUAL_PRICE,
  ANNUAL_SAVINGS_PERCENT,
  TRIAL_DAYS,
  GUARANTEE_DAYS,
  PLAN_NAME,
  FREE_LIMITS,
  PRO_LIMITS,
  getPlanValue,
} from '../../config/pricing';
import { LIMITS } from '../../../functions/src/config/limits';

describe('pricing config', () => {
  test('annual savings is derived from the two prices', () => {
    expect(MONTHLY_PRICE).toBe(15);
    expect(ANNUAL_PRICE).toBe(150);
    expect(ANNUAL_SAVINGS_PERCENT).toBe(17);
  });

  test('trial and guarantee are both 7 days', () => {
    expect(TRIAL_DAYS).toBe(7);
    expect(GUARANTEE_DAYS).toBe(7);
  });

  test('plan name and limits match the backend', () => {
    expect(PLAN_NAME).toBe('Professional');
    expect(FREE_LIMITS).toEqual({
      scheduledPosts: 5,
      analysesPerMonth: 3,
      aiPostsPerMonth: 15,
      linkInBioPages: 1,
      linksPerPage: 5,
      mediaItems: 20,
    });
    expect(PRO_LIMITS.linkInBioPages).toBe(5);
    expect(PRO_LIMITS.linksPerPage).toBe(100);
  });

  test('limits shown in the UI are the ones the backend enforces', () => {
    expect(FREE_LIMITS.scheduledPosts).toBe(LIMITS.FREE_TIER.MAX_SCHEDULED_POSTS);
    expect(FREE_LIMITS.analysesPerMonth).toBe(LIMITS.FREE_TIER.AI_ANALYSES);
    expect(FREE_LIMITS.aiPostsPerMonth).toBe(LIMITS.FREE_TIER.CONTENT_GENERATION);
    expect(PRO_LIMITS.analysesPerMonth).toBe(LIMITS.PREMIUM.AI_ANALYSES);
    expect(PRO_LIMITS.aiPostsPerMonth).toBe(LIMITS.PREMIUM.CONTENT_GENERATION);
  });

  test('plan value reports the real annual price for conversion tracking', () => {
    expect(getPlanValue('monthly')).toBe(15);
    expect(getPlanValue('annual')).toBe(150);
    expect(getPlanValue('yearly')).toBe(150);
    expect(getPlanValue('unknown')).toBe(15);
  });
});
