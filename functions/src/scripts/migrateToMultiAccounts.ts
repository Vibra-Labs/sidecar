import * as admin from 'firebase-admin';
import { encrypt, readCredential } from '../utils/crypto';
import { FirestoreDAO } from '../dao/firestore';

// Migration script to convert legacy single accounts to multi-account structure
export async function migrateToMultiAccounts(dryRun: boolean = true): Promise<{
  usersProcessed: number;
  accountsMigrated: number;
  errors: string[];
}> {
  const db = admin.firestore();
  const dao = new FirestoreDAO(db);
  const results = {
    usersProcessed: 0,
    accountsMigrated: 0,
    errors: []
  };

  console.log(`Starting multi-account migration (dry run: ${dryRun})`);

  try {
    // Get all users
    const usersSnapshot = await db.collection('users').get();

    for (const userDoc of usersSnapshot.docs) {
      const userId = userDoc.id;
      const userData = userDoc.data();

      // Always increment usersProcessed for every user in the collection
      results.usersProcessed++;

      try {
        console.log(`Processing user: ${userId}`);

        // Check if user already has multi-account structure
        const existingAccountsSnapshot = await db
          .collection('users')
          .doc(userId)
          .collection('threadsAccounts')
          .get();

        if (!existingAccountsSnapshot.empty) {
          console.log(`User ${userId} already has multi-account structure, skipping`);
          continue;
        }

        // Look for legacy connected account info in user document
        const connectedAccount = userData.connectedAccount;
        if (!connectedAccount || !connectedAccount.threadsUserId) {
          console.log(`User ${userId} has no legacy connected account, skipping`);
          continue;
        }

        console.log(`Migrating user ${userId} with legacy account @${connectedAccount.handle}`);

        if (!dryRun) {
          // Create new multi-account structure
          const accountId = `${userId}_${connectedAccount.threadsUserId}`;

          // Create the account document
          await db
            .collection('users')
            .doc(userId)
            .collection('threadsAccounts')
            .doc(accountId)
            .set({
              userId: userId,
              threadsUserId: connectedAccount.threadsUserId,
              handle: connectedAccount.handle,
              displayName: connectedAccount.displayName,
              avatarUrl: connectedAccount.avatarUrl || null,
              status: 'active',
              isPrimary: true,
              connectedAt: connectedAccount.connectedAt || admin.firestore.FieldValue.serverTimestamp(),
              lastSyncedAt: null,
              createdAt: connectedAccount.connectedAt || admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              // Legacy field mapping
              tokenExpiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000), // 60 days from now
            });

          // Update user document with primary account reference
          await db.collection('users').doc(userId).update({
            primaryAccountId: accountId,
            defaultAccountId: accountId,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            // Keep connectedAccount for backward compatibility during transition
            // Remove this later after migration is complete and tested
          });

          // Migrate any legacy tokens if they exist
          await migrateLegacyTokensForUser(db, userId, accountId);

          console.log(`✅ Successfully migrated user ${userId}`);
        } else {
          console.log(`[DRY RUN] Would migrate user ${userId} with account @${connectedAccount.handle}`);
        }

        results.accountsMigrated++;
      } catch (error) {
        const errorMsg = `Failed to migrate user ${userId}: ${error.message}`;
        console.error(errorMsg);
        results.errors.push(errorMsg);
      }
    }

    console.log(`Migration completed. Processed: ${results.usersProcessed}, Migrated: ${results.accountsMigrated}, Errors: ${results.errors.length}`);

    if (results.errors.length > 0) {
      console.error('Errors encountered:');
      results.errors.forEach(error => console.error(`  - ${error}`));
    }

  } catch (error) {
    console.error('Migration failed:', error);
    results.errors.push(`Migration script error: ${error.message}`);
  }

  return results;
}

async function migrateLegacyTokensForUser(db: admin.firestore.Firestore, userId: string, accountId: string): Promise<void> {
  try {
    // Look for legacy tokens in various possible locations
    const legacyTokenLocations = [
      // Global threadsTokens collection (old structure)
      { collection: 'threadsTokens', docId: accountId },
      { collection: 'threadsTokens', docId: userId },
      // User-specific token collections
      { collection: `users/${userId}/tokens`, docId: 'threads' },
      { collection: `users/${userId}/threadsTokens`, docId: accountId },
    ];

    for (const location of legacyTokenLocations) {
      try {
        let tokenDoc;
        if (location.collection.includes('/')) {
          // User subcollection
          const pathParts = location.collection.split('/');
          tokenDoc = await db.collection(pathParts[0]).doc(pathParts[1]).collection(pathParts[2]).doc(location.docId).get();
        } else {
          // Global collection
          tokenDoc = await db.collection(location.collection).doc(location.docId).get();
        }

        if (tokenDoc.exists) {
          const tokenData = tokenDoc.data()!;
          const accessToken = readCredential(tokenData.encAccessToken ?? tokenData.accessToken);
          if (!accessToken) {
            console.warn(`  No readable token in ${location.collection}/${location.docId}`);
            continue;
          }

          // Migrate to new user-scoped token location
          await db
            .collection('users')
            .doc(userId)
            .collection('threadsTokens')
            .doc(accountId)
            .set({
              accountId: accountId,
              encAccessToken: encrypt(accessToken),
              permissions: tokenData.permissions || ['threads_basic', 'threads_content_publish'],
              expiresAt: tokenData.expiresAt || new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
              createdAt: tokenData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

          console.log(`  Migrated token from ${location.collection}/${location.docId}`);
          break; // Found and migrated token, stop looking
        }
      } catch (error) {
        // Continue to next location if this one fails
        console.warn(`  Could not check token location ${location.collection}/${location.docId}: ${error.message}`);
      }
    }
  } catch (error) {
    console.warn(`  Token migration failed for user ${userId}: ${error.message}`);
    // Don't fail the entire user migration if token migration fails
  }
}

// Helper function to rollback migration (for testing)
export async function rollbackMultiAccountMigration(dryRun: boolean = true): Promise<{
  usersProcessed: number;
  accountsRemoved: number;
  errors: string[];
}> {
  const db = admin.firestore();
  const results = {
    usersProcessed: 0,
    accountsRemoved: 0,
    errors: []
  };

  console.log(`Starting multi-account migration rollback (dry run: ${dryRun})`);

  try {
    // Get all users with multi-account structure
    const usersSnapshot = await db.collection('users').get();

    for (const userDoc of usersSnapshot.docs) {
      const userId = userDoc.id;

      // Always increment usersProcessed for every user in the collection
      results.usersProcessed++;

      try {
        // Check if user has multi-account structure
        const accountsSnapshot = await db
          .collection('users')
          .doc(userId)
          .collection('threadsAccounts')
          .get();

        if (accountsSnapshot.empty) {
          continue;
        }

        console.log(`Rolling back user: ${userId}`);

        if (!dryRun) {
          // Remove multi-account collections
          const batch = db.batch();

          // Delete all account documents
          accountsSnapshot.docs.forEach(doc => {
            batch.delete(doc.ref);
          });

          // Delete all token documents
          const tokensSnapshot = await db
            .collection('users')
            .doc(userId)
            .collection('threadsTokens')
            .get();

          tokensSnapshot.docs.forEach(doc => {
            batch.delete(doc.ref);
          });

          // Remove multi-account fields from user document
          batch.update(db.collection('users').doc(userId), {
            primaryAccountId: admin.firestore.FieldValue.delete(),
            defaultAccountId: admin.firestore.FieldValue.delete(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });

          await batch.commit();
        }

        results.accountsRemoved += accountsSnapshot.docs.length;
      } catch (error) {
        const errorMsg = `Failed to rollback user ${userId}: ${error.message}`;
        console.error(errorMsg);
        results.errors.push(errorMsg);
      }
    }

    console.log(`Rollback completed. Processed: ${results.usersProcessed}, Removed: ${results.accountsRemoved}, Errors: ${results.errors.length}`);

  } catch (error) {
    console.error('Rollback failed:', error);
    results.errors.push(`Rollback script error: ${error.message}`);
  }

  return results;
}

// CLI execution if run directly
if (require.main === module) {
  admin.initializeApp();

  const dryRun = process.argv.includes('--dry-run') || !process.argv.includes('--execute');
  const rollback = process.argv.includes('--rollback');

  if (rollback) {
    rollbackMultiAccountMigration(dryRun)
      .then(results => {
        console.log('Migration rollback results:', results);
        process.exit(results.errors.length > 0 ? 1 : 0);
      })
      .catch(error => {
        console.error('Migration rollback script failed:', error);
        process.exit(1);
      });
  } else {
    migrateToMultiAccounts(dryRun)
      .then(results => {
        console.log('Migration results:', results);
        process.exit(results.errors.length > 0 ? 1 : 0);
      })
      .catch(error => {
        console.error('Migration script failed:', error);
        process.exit(1);
      });
  }
}