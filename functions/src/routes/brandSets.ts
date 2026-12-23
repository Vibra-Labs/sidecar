import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { deleteBrandSetLogo } from '../utils/imageStorage';
import logger from '../utils/logger';

export function createBrandSetsRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // GET /brand-sets - List all brand sets for user
  router.get('/', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const brandSets = await dao.getBrandSets(userId);
      const canCreate = await dao.canCreateBrandSet(userId);

      logger.info(`GET /brand-sets: Found ${brandSets.length} sets for user ${userId}`);

      res.json({
        brandSets: brandSets.map(set => ({
          ...set,
          createdAt: set.createdAt?.toISOString?.() || set.createdAt,
          updatedAt: set.updatedAt?.toISOString?.() || set.updatedAt,
        })),
        limits: {
          current: canCreate.current,
          max: canCreate.max,
          canCreate: canCreate.allowed,
        },
      });
    } catch (error) {
      logger.error('Get brand sets error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch brand sets' });
    }
  });

  // GET /brand-sets/:setId - Get a single brand set
  router.get('/:setId', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { setId } = req.params;

      const brandSet = await dao.getBrandSet(userId, setId);

      if (!brandSet) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Brand set not found' });
        return;
      }

      res.json({
        brandSet: {
          ...brandSet,
          createdAt: brandSet.createdAt?.toISOString?.() || brandSet.createdAt,
          updatedAt: brandSet.updatedAt?.toISOString?.() || brandSet.updatedAt,
        },
      });
    } catch (error) {
      logger.error('Get brand set error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch brand set' });
    }
  });

  // POST /brand-sets - Create a new brand set
  router.post('/', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { name, description, color, logoUrl } = req.body;

      if (!name || typeof name !== 'string' || name.trim().length === 0) {
        res.status(400).json({ code: 'INVALID_NAME', message: 'Brand set name is required' });
        return;
      }

      // Check if user can create more brand sets
      const canCreate = await dao.canCreateBrandSet(userId);
      if (!canCreate.allowed) {
        res.status(403).json({
          code: 'LIMIT_REACHED',
          message: canCreate.reason || 'Cannot create more brand sets',
          limits: {
            current: canCreate.current,
            max: canCreate.max,
          },
        });
        return;
      }

      const setId = await dao.createBrandSet(userId, {
        name: name.trim(),
        description: description?.trim(),
        color,
        logoUrl,
      });

      const brandSet = await dao.getBrandSet(userId, setId);

      logger.info(`POST /brand-sets: Created set ${setId} for user ${userId}`);

      res.status(201).json({
        success: true,
        brandSet: {
          ...brandSet,
          createdAt: brandSet?.createdAt?.toISOString?.() || brandSet?.createdAt,
          updatedAt: brandSet?.updatedAt?.toISOString?.() || brandSet?.updatedAt,
        },
      });
    } catch (error: any) {
      logger.error('Create brand set error:', error);
      res.status(500).json({
        code: 'CREATE_FAILED',
        message: 'Failed to create brand set',
        details: error?.message || String(error)
      });
    }
  });

  // PUT /brand-sets/:setId - Update a brand set
  router.put('/:setId', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { setId } = req.params;
      const { name, description, color, logoUrl } = req.body;

      // Verify brand set exists and belongs to user
      const existingSet = await dao.getBrandSet(userId, setId);
      if (!existingSet) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Brand set not found' });
        return;
      }

      const updates: { name?: string; description?: string; color?: string; logoUrl?: string } = {};
      if (name !== undefined) updates.name = name.trim();
      if (description !== undefined) updates.description = description?.trim();
      if (color !== undefined) updates.color = color;
      if (logoUrl !== undefined) updates.logoUrl = logoUrl;

      await dao.updateBrandSet(userId, setId, updates);

      const updatedSet = await dao.getBrandSet(userId, setId);

      logger.info(`PUT /brand-sets/${setId}: Updated for user ${userId}`);

      res.json({
        success: true,
        brandSet: {
          ...updatedSet,
          createdAt: updatedSet?.createdAt?.toISOString?.() || updatedSet?.createdAt,
          updatedAt: updatedSet?.updatedAt?.toISOString?.() || updatedSet?.updatedAt,
        },
      });
    } catch (error) {
      logger.error('Update brand set error:', error);
      res.status(500).json({ code: 'UPDATE_FAILED', message: 'Failed to update brand set' });
    }
  });

  // DELETE /brand-sets/:setId - Delete a brand set
  router.delete('/:setId', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { setId } = req.params;

      // Verify brand set exists and belongs to user
      const existingSet = await dao.getBrandSet(userId, setId);
      if (!existingSet) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Brand set not found' });
        return;
      }

      // Delete the logo from storage if it exists
      if (existingSet.logoUrl) {
        try {
          await deleteBrandSetLogo(existingSet.logoUrl);
        } catch (logoError) {
          logger.warn(`Failed to delete logo for brand set ${setId}:`, logoError);
          // Don't fail the request if logo deletion fails
        }
      }

      await dao.deleteBrandSet(userId, setId);

      logger.info(`DELETE /brand-sets/${setId}: Deleted for user ${userId}`);

      res.json({ success: true, message: 'Brand set deleted successfully' });
    } catch (error) {
      logger.error('Delete brand set error:', error);
      res.status(500).json({ code: 'DELETE_FAILED', message: 'Failed to delete brand set' });
    }
  });

  // POST /brand-sets/:setId/assign/:accountId - Assign account to brand set
  router.post('/:setId/assign/:accountId', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { setId, accountId } = req.params;
      const { channelType } = req.body;

      if (!channelType) {
        res.status(400).json({ code: 'MISSING_CHANNEL_TYPE', message: 'Channel type is required' });
        return;
      }

      // Verify brand set exists
      const brandSet = await dao.getBrandSet(userId, setId);
      if (!brandSet) {
        res.status(404).json({ code: 'SET_NOT_FOUND', message: 'Brand set not found' });
        return;
      }

      await dao.assignAccountToBrandSet(userId, setId, accountId, channelType);

      const updatedSet = await dao.getBrandSet(userId, setId);

      logger.info(`POST /brand-sets/${setId}/assign/${accountId}: Assigned ${channelType} account for user ${userId}`);

      res.json({
        success: true,
        message: `Account assigned to ${brandSet.name}`,
        brandSet: {
          ...updatedSet,
          createdAt: updatedSet?.createdAt?.toISOString?.() || updatedSet?.createdAt,
          updatedAt: updatedSet?.updatedAt?.toISOString?.() || updatedSet?.updatedAt,
        },
      });
    } catch (error: any) {
      logger.error('Assign account to brand set error:', error);
      if (error.message?.includes('already occupied')) {
        res.status(409).json({ code: 'SLOT_OCCUPIED', message: error.message });
      } else {
        res.status(500).json({ code: 'ASSIGN_FAILED', message: 'Failed to assign account' });
      }
    }
  });

  // DELETE /brand-sets/:setId/accounts/:accountId - Remove account from brand set
  router.delete('/:setId/accounts/:accountId', requireAuth, async (req, res) => {
    try {
      const authReq = (req as AuthenticatedRequest);
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { setId, accountId } = req.params;

      // Verify brand set exists
      const brandSet = await dao.getBrandSet(userId, setId);
      if (!brandSet) {
        res.status(404).json({ code: 'SET_NOT_FOUND', message: 'Brand set not found' });
        return;
      }

      await dao.removeAccountFromBrandSet(userId, accountId);

      const updatedSet = await dao.getBrandSet(userId, setId);

      logger.info(`DELETE /brand-sets/${setId}/accounts/${accountId}: Removed account for user ${userId}`);

      res.json({
        success: true,
        message: 'Account removed from brand set',
        brandSet: {
          ...updatedSet,
          createdAt: updatedSet?.createdAt?.toISOString?.() || updatedSet?.createdAt,
          updatedAt: updatedSet?.updatedAt?.toISOString?.() || updatedSet?.updatedAt,
        },
      });
    } catch (error) {
      logger.error('Remove account from brand set error:', error);
      res.status(500).json({ code: 'REMOVE_FAILED', message: 'Failed to remove account' });
    }
  });

  return router;
}
