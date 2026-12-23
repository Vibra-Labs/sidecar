import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { sendSlackAlert, AlertType } from '../services/slackAlerts';
import logger from '../utils/logger';

// Allowed feedback categories (whitelist)
const ALLOWED_CATEGORIES = ['general', 'bug', 'feature', 'ui', 'performance'];

// Allowed preference keys (whitelist)
const ALLOWED_PREFERENCE_KEYS = [
  'mantine-color-scheme',
  'language',
  'dashboardPrefs',
  'queueSlots',
  'sidecar_saved_prompts',
  'selectedAccountId',
];

// Max preference object size (10KB)
const MAX_PREFERENCE_SIZE = 10 * 1024;

// Rate limiting: max submissions per user per hour
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

// In-memory rate limit store (consider Redis for production scale)
const rateLimitStore: Map<string, { count: number; resetAt: number }> = new Map();

/**
 * Sanitize text for Slack to prevent injection attacks
 * - Escapes @mentions, #channels, and special Slack formatting
 * - Removes potential malicious URLs with misleading display text
 */
function sanitizeForSlack(text: string): string {
  return text
    // Escape @ mentions (prevents @channel, @here, @user)
    .replace(/@/g, '＠')
    // Escape # channel references
    .replace(/#/g, '＃')
    // Escape < > which Slack uses for links and special formatting
    .replace(/</g, '＜')
    .replace(/>/g, '＞')
    // Escape backticks to prevent code block injection
    .replace(/`/g, "'")
    // Remove null bytes and control characters
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    // Limit consecutive newlines
    .replace(/\n{3,}/g, '\n\n');
}

/**
 * Validate page path format
 */
function isValidPagePath(page: string): boolean {
  if (typeof page !== 'string' || page.length > 200) return false;
  // Allow common URL path characters
  return /^[a-zA-Z0-9\-_\/\.?&=]*$/.test(page);
}

/**
 * Check rate limit for user
 */
function checkRateLimit(userId: string): { allowed: boolean; remaining: number; resetIn: number } {
  const now = Date.now();
  const userLimit = rateLimitStore.get(userId);

  // Clean up expired entries periodically
  if (rateLimitStore.size > 10000) {
    for (const [key, value] of rateLimitStore.entries()) {
      if (value.resetAt < now) {
        rateLimitStore.delete(key);
      }
    }
  }

  if (!userLimit || userLimit.resetAt < now) {
    // First request or window expired
    rateLimitStore.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, remaining: RATE_LIMIT_MAX - 1, resetIn: RATE_LIMIT_WINDOW_MS };
  }

  if (userLimit.count >= RATE_LIMIT_MAX) {
    return { allowed: false, remaining: 0, resetIn: userLimit.resetAt - now };
  }

  userLimit.count++;
  return { allowed: true, remaining: RATE_LIMIT_MAX - userLimit.count, resetIn: userLimit.resetAt - now };
}

/**
 * Validate preferences object
 * - Only allows whitelisted keys
 * - Enforces size limits
 * - Validates data types
 */
function validatePreferences(preferences: unknown): { valid: boolean; error?: string; sanitized?: Record<string, unknown> } {
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
    return { valid: false, error: 'Preferences must be a non-null object' };
  }

  const prefs = preferences as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};

  // Check total size
  const jsonSize = JSON.stringify(prefs).length;
  if (jsonSize > MAX_PREFERENCE_SIZE) {
    return { valid: false, error: `Preferences exceed maximum size of ${MAX_PREFERENCE_SIZE / 1024}KB` };
  }

  // Validate each key
  for (const [key, value] of Object.entries(prefs)) {
    if (!ALLOWED_PREFERENCE_KEYS.includes(key)) {
      // Skip unknown keys silently (don't leak allowed keys in error)
      continue;
    }

    // Type validation per key
    switch (key) {
      case 'mantine-color-scheme':
        if (typeof value !== 'string' || !['light', 'dark', 'auto'].includes(value)) {
          return { valid: false, error: 'Invalid color scheme value' };
        }
        break;
      case 'language':
        if (typeof value !== 'string' || value.length > 10) {
          return { valid: false, error: 'Invalid language value' };
        }
        break;
      case 'dashboardPrefs':
        if (typeof value !== 'object' || value === null) {
          return { valid: false, error: 'Invalid dashboard preferences' };
        }
        // Limit nested object depth
        if (JSON.stringify(value).length > 5000) {
          return { valid: false, error: 'Dashboard preferences too large' };
        }
        break;
      case 'queueSlots':
        if (!Array.isArray(value) && typeof value !== 'string') {
          return { valid: false, error: 'Invalid queue slots format' };
        }
        break;
      case 'sidecar_saved_prompts':
        if (!Array.isArray(value)) {
          return { valid: false, error: 'Saved prompts must be an array' };
        }
        if (value.length > 50) {
          return { valid: false, error: 'Too many saved prompts (max 50)' };
        }
        break;
      case 'selectedAccountId':
        if (typeof value !== 'string' || value.length > 100) {
          return { valid: false, error: 'Invalid account ID' };
        }
        break;
    }

    sanitized[key] = value;
  }

  return { valid: true, sanitized };
}

export function createFeedbackRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // POST /feedback - Submit user feedback
  router.post('/', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const userEmail = authReq.user.email || 'unknown';

      // Check rate limit
      const rateLimit = checkRateLimit(userId);
      if (!rateLimit.allowed) {
        res.status(429).json({
          code: 'RATE_LIMITED',
          message: 'Too many feedback submissions. Please try again later.',
          retryAfter: Math.ceil(rateLimit.resetIn / 1000),
        });
        return;
      }

      const { feedback, category, page, userAgent } = req.body;

      // Validate feedback text
      if (!feedback || typeof feedback !== 'string' || feedback.trim().length === 0) {
        res.status(400).json({ code: 'INVALID_FEEDBACK', message: 'Feedback text is required' });
        return;
      }

      if (feedback.length > 5000) {
        res.status(400).json({ code: 'FEEDBACK_TOO_LONG', message: 'Feedback must be less than 5000 characters' });
        return;
      }

      // Validate category (whitelist)
      const validCategory = ALLOWED_CATEGORIES.includes(category) ? category : 'general';

      // Validate page path
      const validPage = isValidPagePath(page) ? page : 'unknown';

      // Limit userAgent length
      const validUserAgent = typeof userAgent === 'string' ? userAgent.substring(0, 500) : 'unknown';

      // Store feedback in Firestore
      const feedbackDoc = {
        userId,
        userEmail,
        feedback: feedback.trim(),
        category: validCategory,
        page: validPage,
        userAgent: validUserAgent,
        createdAt: new Date(),
        status: 'new',
      };

      const docRef = await dao.getCollectionRef('feedback').add(feedbackDoc);

      // Send Slack notification with sanitized content
      const sanitizedFeedback = sanitizeForSlack(feedback.trim().substring(0, 500));
      await sendSlackAlert('FEEDBACK' as AlertType, {
        userId,
        userEmail,
        error: sanitizedFeedback + (feedback.length > 500 ? '...' : ''),
        errorCode: validCategory,
        metadata: {
          feedbackId: docRef.id,
          page: validPage,
          fullLength: feedback.length,
        },
      });

      res.json({
        success: true,
        feedbackId: docRef.id,
        message: 'Feedback submitted successfully',
        remaining: rateLimit.remaining,
      });
    } catch (error) {
      logger.error('Feedback submission error:', error);
      res.status(500).json({ code: 'SUBMISSION_FAILED', message: 'Failed to submit feedback' });
    }
  });

  // POST /feedback/preferences - Save user preferences to profile
  router.post('/preferences', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const { preferences } = req.body;

      // Validate preferences with whitelist
      const validation = validatePreferences(preferences);
      if (!validation.valid) {
        res.status(400).json({ code: 'INVALID_PREFERENCES', message: validation.error });
        return;
      }

      // Update user document with validated preferences via DAO
      await dao.updateUserDocMerge(userId, {
        preferences: {
          ...validation.sanitized,
          lastUpdated: new Date().toISOString(),
        }
      });

      res.json({
        success: true,
        message: 'Preferences saved successfully',
      });
    } catch (error) {
      logger.error('Preferences save error:', error);
      res.status(500).json({ code: 'SAVE_FAILED', message: 'Failed to save preferences' });
    }
  });

  // GET /feedback/preferences - Get user preferences from profile
  router.get('/preferences', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      // Get user profile via DAO
      const userProfile = await dao.getUserProfile(userId);

      if (!userProfile) {
        res.json({ preferences: {} });
        return;
      }

      res.json({
        preferences: userProfile.preferences || {},
      });
    } catch (error) {
      logger.error('Preferences fetch error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch preferences' });
    }
  });

  return router;
}
