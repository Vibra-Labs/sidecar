import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth';
import { FirestoreDAO } from '../dao/firestore';
import logger from '../utils/logger';

/**
 * Middleware to require a brand profile before allowing content creation
 * Returns 400 error if no brand profile exists, prompting user to create one
 */
export function requireBrandProfile(dao: FirestoreDAO) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.effectiveUserId || req.user?.uid;
      const accountId = req.body?.accountId || req.query?.accountId;

      // Check if brand profile exists for this user/account
      const brandProfile = await dao.getBrandProfile(userId, accountId as string);

      if (!brandProfile || !brandProfile.setupCompleted) {
        res.status(400).json({
          code: 'BRAND_PROFILE_REQUIRED',
          message: 'Please create a brand profile before generating content. A brand profile helps us create content that matches your brand voice and style.',
          action: 'create_brand_profile',
          setupUrl: '/brand/setup'
        });
        return;
      }

      // Brand profile exists and is complete, continue to next middleware/handler
      next();
    } catch (error) {
      logger.error('Error checking brand profile:', error);
      res.status(500).json({
        code: 'BRAND_PROFILE_CHECK_FAILED',
        message: 'Failed to verify brand profile'
      });
    }
  };
}
