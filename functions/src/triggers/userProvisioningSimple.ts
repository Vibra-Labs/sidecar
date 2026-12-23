import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onCall } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';
import { FirestoreDAO } from '../dao/firestore';
import { enqueueWelcomeSequence } from '../services/emailSequence';
import logger from '../utils/logger';

/**
 * Cloud Function triggered when a new user document is created
 * This is simpler than auth triggers and works reliably
 */
export const checkUserProvisioning = onDocumentCreated('users/{userId}', async (event) => {
  const dao = new FirestoreDAO(getFirestore());

  try {
    const userData = event.data?.data();
    if (!userData || !userData.email) {
      logger.info('No user data or email, skipping provisioning check');
      return;
    }

    const userId = event.params.userId;
    const userEmail = userData.email;

    logger.info(`Checking provisioning for new user: ${userId} (${userEmail})`);

    // Enqueue welcome email sequence for ALL users (before provisioning check)
    try {
      await enqueueWelcomeSequence(
        userId,
        userEmail,
        userData.displayName || userEmail.split('@')[0],
        new Date()
      );
      logger.info(`📧 Welcome email sequence enqueued for ${userEmail}`);
    } catch (emailError) {
      logger.error(`Failed to enqueue welcome sequence for ${userEmail}:`, emailError);
      // Don't fail user creation if email enqueueing fails
    }

    // Check if user was pre-provisioned
    const provisionedResult = await dao.getProvisionedUser(userEmail);

    if (!provisionedResult.exists) {
      logger.info(`No provisioning data found for ${userEmail}`);
      return;
    }

    logger.info(`Found provisioning data for ${userEmail}, applying...`);

    const provisionedData = provisionedResult.data;
    if (!provisionedData) {
      logger.error('Provisioned document exists but has no data');
      return;
    }

    // Update the user document with provisioned data
    const updates: any = {};

    // Apply subscription settings
    if (provisionedData.subscription) {
      updates.subscription = {
        ...userData.subscription,
        status: provisionedData.subscription.status || userData.subscription?.status || 'inactive',
        plan: provisionedData.subscription.plan || userData.subscription?.plan || 'free',
        provider: provisionedData.subscription.provider || userData.subscription?.provider || null,
        endDate: provisionedData.subscription.endDate || null,
        weeklyPassDays: provisionedData.subscription.weeklyPassDays || null
      };

      // Set start date if subscription is active
      if (updates.subscription.status === 'active' && !userData.subscription?.startDate) {
        updates.subscription.startDate = new Date();
      }
    }

    // Apply permissions
    if (provisionedData.permissions) {
      if (provisionedData.permissions.isAdmin !== undefined) {
        updates.isAdmin = provisionedData.permissions.isAdmin;
      }

      if (provisionedData.permissions.features) {
        updates.features = {
          ...userData.features,
          ...provisionedData.permissions.features
        };
      }
    }

    // Add provisioning metadata
    updates.provisioned = {
      wasProvisioned: true,
      provisionedAt: provisionedData.provisionedAt,
      appliedAt: new Date()
    };

    updates.updatedAt = new Date();

    // Apply the updates
    await dao.updateUserDoc(userId, updates);

    // Update the provisioned document status
    await dao.updateProvisionedUser(userEmail, {
      status: 'applied',
      appliedAt: new Date(),
      appliedToUid: userId
    });

    // Log the provisioning
    logger.info(`✅ User provisioned successfully: ${userEmail}`);
    logger.info(`   Plan: ${updates.subscription?.plan || 'free'}`);
    logger.info(`   Premium: ${updates.subscription?.status === 'active'}`);
    logger.info(`   Admin: ${updates.isAdmin || false}`);

    // Send welcome notification (optional)
    if (updates.subscription?.status === 'active') {
      if (updates.subscription?.plan === 'weekly-pass') {
        logger.info(`📅 Weekly pass user ${userEmail} has been auto-provisioned (${updates.subscription.weeklyPassDays} days)`);
      } else {
        logger.info(`🎯 Premium user ${userEmail} has been auto-provisioned`);
      }
    }

    // Note: Welcome email already enqueued above for all users

  } catch (error) {
    logger.error(`❌ Error checking provisioning for user:`, error);
  }
});

/**
 * Utility function to manually apply provisioning to existing users
 */
export const applyProvisioningToUser = onCall(async (request) => {
  try {
    const { userEmail } = request.data;
    if (!userEmail) {
      throw new Error('userEmail is required');
    }

    const dao = new FirestoreDAO(getFirestore());

    // Find the user by email
    const usersResults = await dao.queryUsersByEmailExact(userEmail);

    if (usersResults.length === 0) {
      throw new Error(`User not found: ${userEmail}`);
    }

    const userDoc = usersResults[0];
    const userData = userDoc;
    const userId = userDoc.id;

    // Check if user has provisioning data
    const provisionedResult = await dao.getProvisionedUser(userEmail);

    if (!provisionedResult.exists) {
      throw new Error(`No provisioning data found for ${userEmail}`);
    }

    const provisionedData = provisionedResult.data;
    if (!provisionedData) {
      throw new Error('Provisioned document has no data');
    }

    // Apply the provisioning
    const updates: any = {
      subscription: {
        ...userData.subscription,
        status: provisionedData.subscription?.status || userData.subscription?.status,
        plan: provisionedData.subscription?.plan || userData.subscription?.plan,
        provider: provisionedData.subscription?.provider || userData.subscription?.provider,
        endDate: provisionedData.subscription?.endDate || null,
        weeklyPassDays: provisionedData.subscription?.weeklyPassDays || null
      },
      isAdmin: provisionedData.permissions?.isAdmin || userData.isAdmin || false,
      features: {
        ...userData.features,
        ...provisionedData.permissions?.features
      },
      provisioned: {
        wasProvisioned: true,
        provisionedAt: provisionedData.provisionedAt,
        appliedAt: new Date(),
        appliedBy: 'manual-function'
      },
      updatedAt: new Date()
    };

    await dao.updateUserDoc(userId, updates);

    // Update provisioned document
    await dao.updateProvisionedUser(userEmail, {
      status: 'applied-manual',
      appliedAt: new Date(),
      appliedToUid: userId
    });

    return {
      success: true,
      message: `Provisioning applied to ${userEmail}`,
      updates
    };

  } catch (error) {
    logger.error('Error in manual provisioning:', error);
    throw error;
  }
});