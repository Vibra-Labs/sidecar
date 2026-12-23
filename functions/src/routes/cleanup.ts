import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import logger from '../utils/logger';

export function createCleanupRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // POST /cleanup/disconnected-accounts
  router.post('/disconnected-accounts', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      
      logger.info(`Cleaning up disconnected accounts for user: ${user.uid}`);
      
      // Get all accounts for the user
      const accountsSnapshot = await dao['_db']
        .collection('users')
        .doc(user.uid)
        .collection('threadsAccounts')
        .get();
      
      logger.info(`Found ${accountsSnapshot.docs.length} account records`);
      
      const accountsToDelete = [];
      
      // Check each account for valid tokens
      for (const accountDoc of accountsSnapshot.docs) {
        const accountData = accountDoc.data();
        const accountId = `${accountData.userId}_${accountData.threadsUserId}`;
        
        logger.info(`Checking account: ${accountData.handle} (${accountId})`);
        
        // Check if token exists
        const tokenDoc = await dao['_db']
          .collection('users')
          .doc(user.uid)
          .collection('threadsTokens')
          .doc(accountId)
          .get();
        
        if (!tokenDoc.exists) {
          logger.info(`  → No token found, marking for deletion`);
          accountsToDelete.push({
            docId: accountDoc.id,
            accountId,
            handle: accountData.handle
          });
        } else {
          logger.info(`  → Token exists, keeping account`);
        }
      }
      
      // Delete accounts without tokens
      if (accountsToDelete.length > 0) {
        logger.info(`Deleting ${accountsToDelete.length} disconnected accounts`);
        
        for (const account of accountsToDelete) {
          logger.info(`  Deleting account: ${account.handle} (${account.accountId})`);
          
          await dao['_db']
            .collection('users')
            .doc(user.uid)
            .collection('threadsAccounts')
            .doc(account.docId)
            .delete();
        }
        
        res.json({ 
          success: true, 
          message: `Cleaned up ${accountsToDelete.length} disconnected accounts`,
          deletedAccounts: accountsToDelete.map(a => ({ handle: a.handle, accountId: a.accountId }))
        });
      } else {
        res.json({ 
          success: true, 
          message: 'No orphaned accounts found',
          deletedAccounts: []
        });
      }
      
    } catch (error) {
      logger.error('Cleanup error:', error);
      res.status(500).json({ code: 'CLEANUP_FAILED', message: 'Failed to cleanup disconnected accounts' });
    }
  });

  // POST /cleanup/oauth-states-migration
  router.post('/oauth-states-migration', requireAuth, async (req, res) => {
    try {
      const user = (req as AuthenticatedRequest).user;
      
      // Only allow admin users to run this migration (you can add admin check here)
      logger.info(`OAuth states migration requested by user: ${user.uid}`);
      
      // Get all OAuth states from the old top-level collection
      const oldStatesSnapshot = await dao['_db']
        .collection('oauthStates')
        .get();
      
      logger.info(`Found ${oldStatesSnapshot.docs.length} OAuth states in old collection`);
      
      let migratedCount = 0;
      const batch = dao['_db'].batch();
      
      for (const doc of oldStatesSnapshot.docs) {
        const stateData = doc.data();
        const { uid, state } = stateData;
        
        if (!uid || !state) {
          logger.info(`Skipping invalid state document: ${doc.id}`);
          continue;
        }
        
        // Create new document in user subcollection with platform structure
        const newDocRef = dao['_db']
          .collection('users')
          .doc(uid)
          .collection('oauthStates')
          .doc('threads')
          .collection('states')
          .doc(state);
        
        batch.set(newDocRef, { ...stateData, platform: 'threads' });
        
        // Mark old document for deletion
        batch.delete(doc.ref);
        
        migratedCount++;
        
        // Commit batch every 50 operations (Firestore limit is 500)
        if (migratedCount % 50 === 0) {
          await batch.commit();
          logger.info(`Migrated ${migratedCount} OAuth states...`);
        }
      }
      
      // Commit remaining operations
      if (migratedCount % 50 !== 0) {
        await batch.commit();
      }
      
      logger.info(`OAuth states migration completed: ${migratedCount} states migrated`);
      
      res.json({
        success: true,
        message: `Migrated ${migratedCount} OAuth states to user subcollections`,
        migratedCount
      });
      
    } catch (error) {
      logger.error('OAuth states migration error:', error);
      res.status(500).json({ 
        code: 'MIGRATION_FAILED', 
        message: 'Failed to migrate OAuth states' 
      });
    }
  });

  return router;
}