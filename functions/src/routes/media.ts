/**
 * Media Library Routes
 *
 * API endpoints for managing user's media library - uploaded images and videos
 * that can be browsed, organized, and reused across posts.
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import logger from '../utils/logger';

export function createMediaRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // ============================================
  // MEDIA ITEM ENDPOINTS
  // ============================================

  /**
   * GET /media - List user's media library with pagination and filters
   */
  router.get('/', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const {
        limit,
        startAfter,
        folderId,
        tags,
        contentType,
        sortBy,
        sortOrder,
        isEvergreen,
      } = req.query;

      const result = await dao.getUserMediaLibrary(userId, {
        limit: limit ? parseInt(limit as string, 10) : undefined,
        startAfter: startAfter as string,
        folderId: folderId as string,
        tags: tags ? (tags as string).split(',') : undefined,
        contentType: contentType as string,
        sortBy: sortBy as 'uploadedAt' | 'lastUsedAt' | 'usageCount' | 'filename',
        sortOrder: sortOrder as 'asc' | 'desc',
        isEvergreen: isEvergreen === 'true' ? true : isEvergreen === 'false' ? false : undefined,
      });

      res.json({
        success: true,
        data: result.items,
        hasMore: result.hasMore,
      });
    } catch (error) {
      logger.error('[Media] Error listing media library:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to list media library',
      });
    }
  });

  /**
   * GET /media/check-duplicates - Check if filenames already exist in library
   */
  router.get('/check-duplicates', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { filenames } = req.query;

      if (!filenames) {
        res.json({ success: true, duplicates: [] });
        return;
      }

      const filenameList = (filenames as string).split(',').map(f => f.trim()).filter(Boolean);

      if (filenameList.length === 0) {
        res.json({ success: true, duplicates: [] });
        return;
      }

      // Get all media items and check for matching filenames
      const result = await dao.getUserMediaLibrary(userId, { limit: 1000 });
      const existingFilenames = new Set(result.items.map(item => item.filename?.toLowerCase()));

      const duplicates = filenameList.filter(filename =>
        existingFilenames.has(filename.toLowerCase())
      );

      res.json({
        success: true,
        duplicates,
      });
    } catch (error) {
      logger.error('[Media] Error checking duplicates:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to check duplicates',
      });
    }
  });

  /**
   * GET /media/:mediaId - Get a single media item
   */
  router.get('/:mediaId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { mediaId } = req.params;

      const mediaItem = await dao.getMediaItem(userId, mediaId);

      if (!mediaItem) {
        res.status(404).json({
          success: false,
          error: 'Media item not found',
        });
        return;
      }

      res.json({
        success: true,
        data: mediaItem,
      });
    } catch (error) {
      logger.error('[Media] Error getting media item:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to get media item',
      });
    }
  });

  /**
   * POST /media - Register a new media item in the library
   * Called after uploading to Firebase Storage
   */
  router.post('/', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const {
        url,
        storagePath,
        thumbnailUrl,
        filename,
        contentType,
        size,
        width,
        height,
        folderId,
        tags,
        description,
      } = req.body;

      // Validate required fields
      if (!url || !storagePath || !filename || !contentType || size === undefined) {
        res.status(400).json({
          success: false,
          error: 'Missing required fields: url, storagePath, filename, contentType, size',
        });
        return;
      }

      const mediaId = await dao.saveMediaItem(userId, {
        url,
        storagePath,
        thumbnailUrl,
        filename,
        contentType,
        size: parseInt(size, 10),
        width: width ? parseInt(width, 10) : undefined,
        height: height ? parseInt(height, 10) : undefined,
        folderId: folderId || undefined,
        tags: tags || [],
        description,
        usedInPosts: [],
        usageCount: 0,
      });

      // Update folder count if assigned to a folder
      if (folderId) {
        await dao.updateFolderMediaCount(userId, folderId, 1);
      }

      res.json({
        success: true,
        data: { id: mediaId },
      });
    } catch (error) {
      logger.error('[Media] Error saving media item:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to save media item',
      });
    }
  });

  /**
   * PATCH /media/:mediaId - Update media item metadata
   */
  router.patch('/:mediaId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { mediaId } = req.params;

      const { folderId, tags, description, isEvergreen, evergreenCategory } = req.body;

      // Get current item to check folder change
      const currentItem = await dao.getMediaItem(userId, mediaId);
      if (!currentItem) {
        res.status(404).json({
          success: false,
          error: 'Media item not found',
        });
        return;
      }

      // Handle folder count updates if folder changed
      if (folderId !== undefined && currentItem.folderId !== folderId) {
        // Decrement old folder count
        if (currentItem.folderId) {
          await dao.updateFolderMediaCount(userId, currentItem.folderId, -1);
        }
        // Increment new folder count
        if (folderId) {
          await dao.updateFolderMediaCount(userId, folderId, 1);
        }
      }

      await dao.updateMediaItem(userId, mediaId, {
        folderId,
        tags,
        description,
        isEvergreen,
        evergreenCategory,
      });

      res.json({
        success: true,
        message: 'Media item updated',
      });
    } catch (error) {
      logger.error('[Media] Error updating media item:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update media item',
      });
    }
  });

  /**
   * DELETE /media/:mediaId - Delete media item from library
   * Note: Does NOT delete from Firebase Storage (frontend should handle that)
   */
  router.delete('/:mediaId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { mediaId } = req.params;

      // Get item to update folder count
      const item = await dao.getMediaItem(userId, mediaId);
      if (item && item.folderId) {
        await dao.updateFolderMediaCount(userId, item.folderId, -1);
      }

      await dao.deleteMediaItem(userId, mediaId);

      res.json({
        success: true,
        message: 'Media item deleted',
      });
    } catch (error) {
      logger.error('[Media] Error deleting media item:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to delete media item',
      });
    }
  });

  /**
   * POST /media/:mediaId/track-usage - Track media usage in a post
   */
  router.post('/:mediaId/track-usage', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { mediaId } = req.params;
      const { postId, action } = req.body;

      if (!postId || !action || !['add', 'remove'].includes(action)) {
        res.status(400).json({
          success: false,
          error: 'Missing or invalid fields: postId, action (add/remove)',
        });
        return;
      }

      await dao.trackMediaUsage(userId, mediaId, postId, action);

      res.json({
        success: true,
        message: `Media usage ${action === 'add' ? 'tracked' : 'removed'}`,
      });
    } catch (error) {
      logger.error('[Media] Error tracking media usage:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to track media usage',
      });
    }
  });

  // ============================================
  // MEDIA FOLDER ENDPOINTS
  // ============================================

  /**
   * GET /media/folders - List all folders for user
   */
  router.get('/folders/list', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const folders = await dao.getUserMediaFolders(userId);

      res.json({
        success: true,
        data: folders,
      });
    } catch (error) {
      logger.error('[Media] Error listing folders:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to list folders',
      });
    }
  });

  /**
   * POST /media/folders - Create a new folder
   */
  router.post('/folders', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const { name, color, parentId } = req.body;

      if (!name || !name.trim()) {
        res.status(400).json({
          success: false,
          error: 'Folder name is required',
        });
        return;
      }

      const folderId = await dao.createMediaFolder(userId, {
        name: name.trim(),
        color,
        parentId,
      });

      res.json({
        success: true,
        data: { id: folderId },
      });
    } catch (error) {
      logger.error('[Media] Error creating folder:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create folder',
      });
    }
  });

  /**
   * PATCH /media/folders/:folderId - Update a folder
   */
  router.patch('/folders/:folderId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { folderId } = req.params;
      const { name, color } = req.body;

      await dao.updateMediaFolder(userId, folderId, {
        name: name?.trim(),
        color,
      });

      res.json({
        success: true,
        message: 'Folder updated',
      });
    } catch (error) {
      logger.error('[Media] Error updating folder:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to update folder',
      });
    }
  });

  /**
   * DELETE /media/folders/:folderId - Delete a folder (moves media to root)
   */
  router.delete('/folders/:folderId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { folderId } = req.params;

      await dao.deleteMediaFolder(userId, folderId);

      res.json({
        success: true,
        message: 'Folder deleted',
      });
    } catch (error) {
      logger.error('[Media] Error deleting folder:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to delete folder',
      });
    }
  });

  // ============================================
  // MIGRATION ENDPOINT
  // ============================================

  /**
   * POST /media/migrate - Import existing media from posts into the library
   * Scans scheduledPosts for media URLs and creates library entries
   */
  router.post('/migrate', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      logger.info('[Media] Starting media migration for user:', userId);

      // Get existing library URLs to avoid duplicates
      const existingLibrary = await dao.getUserMediaLibrary(userId, { limit: 1000 });
      const existingUrls = new Set(existingLibrary.items.map(item => item.url));

      let imported = 0;
      let skipped = 0;
      const errors: string[] = [];

      // Scan scheduledPosts subcollection via DAO
      const scheduledPostsRef = dao.getCollectionRef(`users/${userId}/scheduledPosts`);

      const postsSnapshot = await scheduledPostsRef.get();
      logger.info(`[Media] Found ${postsSnapshot.docs.length} scheduled posts to scan`);

      for (const doc of postsSnapshot.docs) {
        const post = doc.data();
        const media = post.media || post.images || [];

        for (const item of media) {
          const url = typeof item === 'string' ? item : item.url;
          if (!url) continue;

          // Skip if already in library
          if (existingUrls.has(url)) {
            skipped++;
            continue;
          }

          try {
            // Extract metadata from the media item
            const storagePath = typeof item === 'object' ? item.path || item.storagePath : '';
            const filename = typeof item === 'object'
              ? item.filename || item.name || url.split('/').pop()?.split('?')[0] || 'image'
              : url.split('/').pop()?.split('?')[0] || 'image';
            const contentType = typeof item === 'object'
              ? item.contentType || item.type || 'image/jpeg'
              : 'image/jpeg';

            await dao.saveMediaItem(userId, {
              url,
              storagePath: storagePath || `migrated/${filename}`,
              filename,
              contentType,
              size: typeof item === 'object' ? item.size || 0 : 0,
              width: typeof item === 'object' ? item.width : undefined,
              height: typeof item === 'object' ? item.height : undefined,
              tags: ['migrated'],
              description: `Migrated from post: ${doc.id}`,
              usedInPosts: [doc.id],
              usageCount: 1,
            });

            existingUrls.add(url); // Prevent duplicates within this run
            imported++;
          } catch (err) {
            logger.error('[Media] Error importing media item:', err);
            errors.push(`Failed to import: ${url}`);
          }
        }
      }

      logger.info(`[Media] Migration complete: ${imported} imported, ${skipped} skipped`);

      res.json({
        success: true,
        data: {
          imported,
          skipped,
          errors: errors.slice(0, 10), // Limit error list
        },
        message: `Imported ${imported} media items, skipped ${skipped} duplicates`,
      });
    } catch (error) {
      logger.error('[Media] Error during migration:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to migrate media',
      });
    }
  });

  return router;
}
