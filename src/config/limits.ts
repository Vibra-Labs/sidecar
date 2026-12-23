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
  },

  // Free tier limits (per calendar month; scheduled posts is a cap on posts queued at once)
  FREE_TIER: {
    AI_ANALYSES: 3,
    CONTENT_GENERATION: 15,
    MAX_SCHEDULED_POSTS: 5,
  },
} as const;
