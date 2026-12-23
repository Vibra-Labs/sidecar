/**
 * Admin Config Routes
 *
 * Handles admin configuration management (sale config, AI model settings).
 * All routes require admin authentication.
 */

import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../../middleware/auth';
import { FirestoreDAO } from '../../dao/firestore';
import { adminRateLimit } from '../../middleware/rateLimiter';
import logger from '../../utils/logger';
import { ADMIN_MODEL_OPTIONS } from '../../config/aiModels';
import { normalizeAIModelConfig } from '../../services/aiModelConfig';

/**
 * Create config routes with admin middleware
 */
export function createConfigRoutes(
  dao: FirestoreDAO,
  requireAdmin: (req: any, res: any, next: any) => Promise<void>
): Router {
  const router = Router();

  // GET /sale - Get current sale configuration
  router.get('/sale', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const config = await dao.getConfig('sale');

      if (!config) {
        res.json({
          name: '',
          endDate: '',
          isActive: false
        });
        return;
      }

      // Calculate if sale is active
      const now = new Date();
      let isActive = false;

      if (config.endDate && config.name) {
        const endDate = new Date(config.endDate);
        if (!isNaN(endDate.getTime()) && endDate > now) {
          isActive = true;
        }
      }

      res.json({
        name: config.name || '',
        endDate: config.endDate || '',
        isActive,
        updatedAt: config.updatedAt || null,
        updatedBy: config.updatedBy || null
      });
    } catch (error: unknown) {
      logger.error('Error fetching sale config', error as Error);
      res.status(500).json({
        code: 'GET_SALE_ERROR',
        message: 'Failed to fetch sale configuration',
        error: (error as Error).message
      });
    }
  });

  // POST /sale - Update sale configuration
  router.post('/sale', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const adminUser = (req as AuthenticatedRequest).user;
      const { name, endDate } = req.body;

      // Validate endDate format if provided
      if (endDate && endDate !== '') {
        const date = new Date(endDate);
        if (isNaN(date.getTime())) {
          res.status(400).json({
            code: 'INVALID_DATE',
            message: 'endDate must be a valid ISO 8601 date string'
          });
          return;
        }
      }

      const saleConfig = {
        name: name || '',
        endDate: endDate || '',
        updatedAt: new Date().toISOString(),
        updatedBy: adminUser?.uid || 'unknown',
        updatedByEmail: adminUser?.email || 'unknown'
      };

      await dao.setConfig('sale', saleConfig);

      // Log the change
      await dao.addAdminAuditLog({
        action: 'SALE_CONFIG_UPDATE',
        adminUserId: adminUser?.uid,
        adminEmail: adminUser?.email,
        changes: saleConfig,
        timestamp: new Date(),
        ipAddress: req.ip || req.connection.remoteAddress
      });

      // Calculate if sale is now active
      const now = new Date();
      let isActive = false;
      if (saleConfig.name && saleConfig.endDate) {
        const end = new Date(saleConfig.endDate);
        if (!isNaN(end.getTime()) && end > now) {
          isActive = true;
        }
      }

      res.json({
        success: true,
        ...saleConfig,
        isActive,
        message: isActive
          ? `Sale "${saleConfig.name}" is now active until ${new Date(saleConfig.endDate).toLocaleString()}`
          : 'Sale has been deactivated'
      });
    } catch (error: unknown) {
      logger.error('Error updating sale config', error as Error);
      res.status(500).json({
        code: 'UPDATE_SALE_ERROR',
        message: 'Failed to update sale configuration',
        error: (error as Error).message
      });
    }
  });

  // GET /ai-model - Get current AI model configuration
  // Stored model IDs are passed through resolve*, so retired models show (and behave) as the current default.
  router.get('/ai-model', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const config = await dao.getConfig('ai-model');

      res.json({
        ...normalizeAIModelConfig(config),
        options: ADMIN_MODEL_OPTIONS,
        updatedAt: config?.updatedAt || null,
        updatedBy: config?.updatedBy || null,
        updatedByEmail: config?.updatedByEmail || null,
      });
    } catch (error: unknown) {
      logger.error('Error fetching AI model config', error as Error);
      res.status(500).json({
        code: 'GET_AI_MODEL_ERROR',
        message: 'Failed to fetch AI model configuration',
        error: (error as Error).message
      });
    }
  });

  // POST /ai-model - Update AI model configuration
  router.post('/ai-model', adminRateLimit, requireAuth, requireAdmin, async (req, res): Promise<void> => {
    try {
      const adminUser = (req as AuthenticatedRequest).user;
      const { provider, geminiModel, openaiModel } = req.body || {};

      if (!provider || !['gemini', 'openai'].includes(provider)) {
        res.status(400).json({
          code: 'INVALID_PROVIDER',
          message: 'provider must be either "gemini" or "openai"'
        });
        return;
      }

      const isKnown = (options: { value: string }[], model: unknown): boolean =>
        model === undefined || model === null || model === '' || options.some((option) => option.value === model);
      if (!isKnown(ADMIN_MODEL_OPTIONS.openai, openaiModel) || !isKnown(ADMIN_MODEL_OPTIONS.gemini, geminiModel)) {
        res.status(400).json({
          code: 'INVALID_MODEL',
          message: 'Unknown model. Pick one of the listed options.',
          options: ADMIN_MODEL_OPTIONS,
        });
        return;
      }

      const config = {
        ...normalizeAIModelConfig({ provider, geminiModel, openaiModel }),
        updatedAt: new Date().toISOString(),
        updatedBy: adminUser?.uid || 'unknown',
        updatedByEmail: adminUser?.email || 'unknown'
      };

      await dao.setConfig('ai-model', config);

      // Log the change
      await dao.addAdminAuditLog({
        action: 'AI_MODEL_CONFIG_UPDATE',
        adminUserId: adminUser?.uid,
        adminEmail: adminUser?.email,
        changes: config,
        timestamp: new Date(),
        ipAddress: req.ip || req.connection.remoteAddress
      });

      res.json({
        success: true,
        ...config,
        options: ADMIN_MODEL_OPTIONS,
        message: `AI provider set to ${provider}`
      });
    } catch (error: unknown) {
      logger.error('Error updating AI model config', error as Error);
      res.status(500).json({
        code: 'UPDATE_AI_MODEL_ERROR',
        message: 'Failed to update AI model configuration',
        error: (error as Error).message
      });
    }
  });

  return router;
}
