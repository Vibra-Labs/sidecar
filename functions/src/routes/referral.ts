import { Router } from 'express';
import { FirestoreDAO } from '../dao/firestore';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { standardRateLimit } from '../middleware/rateLimiter';
import logger from '../utils/logger';
import { toReferralHistoryItem } from '../utils/referralHistory';

const REFERRAL_HISTORY_LIMIT = 50;

export function createReferralRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  /**
   * GET /referral/code
   * Get or generate a referral code for the authenticated user
   */
  router.get('/code', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      const code = await dao.generateReferralCode(user.uid);

      res.json({
        success: true,
        code,
        shareUrl: `${getOrigin(req)}/?ref=${code}`,
      });
    } catch (err: any) {
      logger.error('Generate referral code error:', err);
      res.status(500).json({
        success: false,
        code: 'REFERRAL_ERROR',
        message: err?.message || 'Failed to generate referral code',
      });
    }
  });

  /**
   * GET /referral/stats
   * Get referral statistics for the authenticated user
   */
  router.get('/stats', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      const stats = await dao.getReferralStats(user.uid);

      res.json({
        success: true,
        stats: {
          ...stats,
          // Include reward info for display
          rewards: {
            perMonthlyReferral: '1 free month',
            perAnnualReferral: '1 free year (12 months)',
            yearlyCapMonths: 12,
          },
        },
      });
    } catch (err: any) {
      logger.error('Get referral stats error:', err);
      res.status(500).json({
        success: false,
        code: 'STATS_ERROR',
        message: err?.message || 'Failed to get referral stats',
      });
    }
  });

  /**
   * GET /referral/history
   * The authenticated user's last 50 referrals, newest first, with masked identities
   */
  router.get('/history', requireAuth, standardRateLimit, async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.effectiveUserId || authReq.user.uid;
    try {
      const records = await dao.getReferralHistory(userId, REFERRAL_HISTORY_LIMIT);
      res.json({ success: true, data: records.map(toReferralHistoryItem) });
    } catch (err) {
      logger.error('Get referral history error:', err);
      res.status(500).json({
        success: false,
        code: 'HISTORY_ERROR',
        error: 'Failed to load referral history',
      });
    }
  });

  /**
   * POST /referral/validate
   * Validate a referral code (public endpoint for signup flow)
   */
  router.post('/validate', async (req, res) => {
    try {
      const { code } = req.body;

      if (!code) {
        res.status(400).json({
          success: false,
          valid: false,
          message: 'Referral code is required',
        });
        return;
      }

      const result = await dao.validateReferralCode(code);

      res.json({
        success: true,
        valid: result.valid,
        message: result.message,
      });
    } catch (err: any) {
      logger.error('Validate referral code error:', err);
      res.status(500).json({
        success: false,
        valid: false,
        message: 'Failed to validate referral code',
      });
    }
  });

  /**
   * POST /referral/apply
   * Store a referral code for a user (to be processed after payment completes)
   *
   * Safeguards applied:
   * - Self-referral prevention (safeguard #1)
   * - Circular referral check (safeguard #4)
   * - Already referred check (safeguard #5)
   */
  router.post('/apply', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      const { code } = req.body;

      if (!code) {
        res.status(400).json({
          success: false,
          message: 'Referral code is required',
        });
        return;
      }

      // Validate the code first
      const validation = await dao.validateReferralCode(code);
      if (!validation.valid) {
        res.status(400).json({
          success: false,
          message: validation.message,
        });
        return;
      }

      // Safeguard #1: Make sure user isn't using their own code
      if (validation.referrerId === user.uid) {
        res.status(400).json({
          success: false,
          code: 'SELF_REFERRAL',
          message: 'You cannot use your own referral code',
        });
        return;
      }

      // Safeguard #4: Check for circular referral
      const circularCheck = await dao.checkCircularReferral(validation.referrerId!, user.uid);
      if (circularCheck.isCircular) {
        res.status(400).json({
          success: false,
          code: 'CIRCULAR_REFERRAL',
          message: circularCheck.message || 'This referral is not allowed',
        });
        return;
      }

      // Safeguard #5: Check if user was already referred
      const alreadyReferredCheck = await dao.checkAlreadyReferred(user.uid);
      if (alreadyReferredCheck.alreadyReferred) {
        res.status(400).json({
          success: false,
          code: 'ALREADY_REFERRED',
          message: 'You have already been referred by someone else',
        });
        return;
      }

      // Store the referral code for processing after payment
      await dao.storeReferralCodeForUser(user.uid, code);

      res.json({
        success: true,
        message: 'Referral code applied! Your referrer will receive their reward after your first billing cycle.',
      });
    } catch (err: any) {
      logger.error('Apply referral code error:', err);
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to apply referral code',
      });
    }
  });

  /**
   * GET /referral/program-info
   * Get information about the referral program (public)
   */
  router.get('/program-info', async (_req, res) => {
    res.json({
      success: true,
      program: {
        name: 'Refer & Earn',
        description: 'Share your referral code with friends. When they subscribe, you both win!',
        rewards: {
          monthly: {
            referrerGets: '1 free month',
            referrerValue: '$15',
          },
          annual: {
            referrerGets: '1 free year',
            referrerValue: '$150',
          },
        },
        rules: [
          'Your friend must complete their first billing cycle before you receive your reward',
          'Maximum of 12 free months can be earned per year',
          'Each referred user must use a unique payment method',
          'Rewards are credited as account credit (not cash)',
        ],
        terms: 'Referral rewards are applied as subscription credits. Abuse of the referral program may result in disqualification.',
      },
    });
  });

  return router;
}

function getOrigin(req: any): string {
  const origin = req.headers.origin;
  if (origin) return origin;
  const proto = (req.headers['x-forwarded-proto'] || 'https') as string;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
  return `${proto}://${host}`;
}
