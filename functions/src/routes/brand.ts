import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import logger from '../utils/logger';

export function createBrandRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // POST /brand/profile - Save or update brand profile
  router.post('/profile', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const brandProfile = req.body;

      // Ensure userId matches authenticated user
      brandProfile.userId = userId;


      await dao.saveBrandProfile(brandProfile);

      res.json({
        success: true,
        message: 'Brand profile saved successfully'
      });
    } catch (error) {
      logger.error('Error saving brand profile:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to save brand profile'
      });
    }
  });

  // GET /brand/profile/:userId - Get brand profile
  router.get('/profile/:userId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const effectiveUserId = authReq.effectiveUserId || authReq.user.uid;
      const { userId } = req.params;
      const { brandSetId, accountId } = req.query;

      // brandSetId takes priority over accountId
      const lookupId = (brandSetId || accountId) as string | undefined;
      logger.info(`[GET /brand/profile] userId param: ${userId}, brandSetId: ${brandSetId}, accountId: ${accountId}, lookupId: ${lookupId}, effectiveUserId: ${effectiveUserId}`);

      // Users can only access their own brand profile
      if (userId !== effectiveUserId) {
        logger.info(`[GET /brand/profile] Access denied: userId=${userId} !== effectiveUserId=${effectiveUserId}`);
        res.status(403).json({
          success: false,
          error: 'Access denied'
        });
        return;
      }

      const brandProfile = await dao.getBrandProfile(userId, lookupId);

      if (!brandProfile) {
        res.status(404).json({
          success: false,
          error: 'Brand profile not found'
        });
        return;
      }

      res.json({
        success: true,
        data: brandProfile
      });
    } catch (error) {
      logger.error('Error getting brand profile:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get brand profile'
      });
    }
  });

  // GET /brand/setup-status/:userId - Check if brand setup is completed
  router.get('/setup-status/:userId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const effectiveUserId = authReq.effectiveUserId || authReq.user.uid;
      const { userId } = req.params;

      // Users can only check their own setup status
      if (userId !== effectiveUserId) {
        res.status(403).json({
          success: false,
          error: 'Access denied'
        });
        return;
      }

      const setupCompleted = await dao.isBrandSetupCompleted(userId);

      res.json({
        success: true,
        setupCompleted
      });
    } catch (error) {
      logger.error('Error checking brand setup status:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to check setup status'
      });
    }
  });

  return router;
}