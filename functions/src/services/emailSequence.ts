/**
 * Email Sequence Service
 *
 * Manages welcome email sequences for new users.
 * Handles scheduling, state tracking, and delivery of automated email sequences.
 */

import * as admin from 'firebase-admin';
import { sendTemplatedEmail } from './emailService';
import logger from '../utils/logger';

export type EmailSequenceType = 'welcome';
export type EmailSequenceDay = 0 | 1 | 3 | 7 | 14;

export interface EmailSequenceEntry {
  userId: string;
  email: string;
  sequenceType: EmailSequenceType;
  day: EmailSequenceDay;
  scheduledFor: Date;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  sentAt?: Date;
  error?: string;
  retryCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmailSequenceState {
  userId: string;
  sequenceType: EmailSequenceType;
  startedAt: Date;
  completedAt?: Date;
  emailsSent: EmailSequenceDay[];
  emailsSkipped: EmailSequenceDay[];
  unsubscribed: boolean;
  lastEmailSentAt?: Date;
}

/**
 * Enqueue a complete welcome email sequence for a new user
 */
export async function enqueueWelcomeSequence(
  userId: string,
  email: string,
  displayName: string,
  signupDate: Date = new Date()
): Promise<void> {
  const db = admin.firestore();
  const batch = db.batch();

  // Create sequence state document. If it already exists (trigger fired twice),
  // do nothing: re-creating it would reset `unsubscribed` and duplicate the queue.
  const stateRef = db.collection('emailSequences').doc(userId);
  const existingState = await stateRef.get();
  if (existingState.exists) {
    logger.info(`[EmailSequence] Welcome sequence already exists for user ${userId}, not re-enqueuing`);
    return;
  }
  const state: EmailSequenceState = {
    userId,
    sequenceType: 'welcome',
    startedAt: signupDate,
    emailsSent: [],
    emailsSkipped: [],
    unsubscribed: false,
  };
  batch.set(stateRef, state);

  // Define the sequence schedule (days after signup)
  const sequenceDays: EmailSequenceDay[] = [0, 1, 3, 7, 14];

  // Create queue entries for each email
  for (const day of sequenceDays) {
    const scheduledFor = new Date(signupDate);
    scheduledFor.setDate(scheduledFor.getDate() + day);
    scheduledFor.setHours(9, 0, 0, 0); // Send at 9 AM local time (UTC)

    const queueRef = db.collection('emailQueue').doc();
    const entry: EmailSequenceEntry = {
      userId,
      email,
      sequenceType: 'welcome',
      day,
      scheduledFor,
      status: 'pending',
      retryCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    batch.set(queueRef, entry);
  }

  await batch.commit();
  logger.info(`[EmailSequence] Enqueued welcome sequence for user ${userId} (${sequenceDays.length} emails)`);
}

/**
 * Process a single email from the queue
 */
export async function processEmailQueueEntry(
  queueId: string,
  entry: EmailSequenceEntry
): Promise<boolean> {
  const db = admin.firestore();

  try {
    // Check if user has unsubscribed
    const stateDoc = await db.collection('emailSequences').doc(entry.userId).get();
    const state = stateDoc.data() as EmailSequenceState | undefined;

    if (!state) {
      logger.info(`[EmailSequence] No sequence state found for user ${entry.userId}, skipping`);
      await markEmailAsSkipped(queueId, 'No sequence state');
      return false;
    }

    if (state.unsubscribed) {
      logger.info(`[EmailSequence] User ${entry.userId} has unsubscribed, skipping`);
      await markEmailAsSkipped(queueId, 'User unsubscribed');
      return false;
    }

    // Check if this email was already sent
    if (state.emailsSent.includes(entry.day)) {
      logger.info(`[EmailSequence] Day ${entry.day} already sent for user ${entry.userId}, skipping`);
      await markEmailAsSkipped(queueId, 'Already sent');
      return false;
    }

    // Check if user has upgraded (skip Day 14 upgrade prompt if already upgraded)
    if (entry.day === 14) {
      const userDoc = await db.collection('users').doc(entry.userId).get();
      const userData = userDoc.data();
      const isSubscribed = userData?.subscription?.status === 'active' ||
                          userData?.subscription?.status === 'trialing';

      if (isSubscribed) {
        logger.info(`[EmailSequence] User ${entry.userId} already subscribed, skipping upgrade email`);
        await markEmailAsSkipped(queueId, 'User already upgraded');
        return false;
      }
    }

    // Get additional data for personalization
    const templateData = await getTemplateData(entry.userId, entry.day);

    // Send the email using the appropriate template
    const templateName = getTemplateName(entry.sequenceType, entry.day);
    const result = await sendTemplatedEmail(
      templateName as any,
      entry.email,
      templateData
    );

    if (result.success) {
      // Mark as sent in queue
      await db.collection('emailQueue').doc(queueId).update({
        status: 'sent',
        sentAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Update sequence state
      await db.collection('emailSequences').doc(entry.userId).update({
        emailsSent: admin.firestore.FieldValue.arrayUnion(entry.day),
        lastEmailSentAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      logger.info(`[EmailSequence] Successfully sent day ${entry.day} email to user ${entry.userId}`);
      return true;
    } else {
      // Mark as failed and increment retry count
      const newRetryCount = entry.retryCount + 1;
      const shouldRetry = newRetryCount < 3; // Max 3 retries

      await db.collection('emailQueue').doc(queueId).update({
        status: shouldRetry ? 'pending' : 'failed',
        retryCount: newRetryCount,
        error: result.error,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      logger.error(`[EmailSequence] Failed to send day ${entry.day} email to user ${entry.userId}:`, result.error);
      return false;
    }
  } catch (error) {
    logger.error(`[EmailSequence] Error processing queue entry ${queueId}:`, error);

    // Mark as failed
    await db.collection('emailQueue').doc(queueId).update({
      status: 'failed',
      error: error instanceof Error ? error.message : 'Unknown error',
      retryCount: entry.retryCount + 1,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return false;
  }
}

/**
 * Mark an email as skipped
 */
async function markEmailAsSkipped(queueId: string, reason: string): Promise<void> {
  const db = admin.firestore();
  await db.collection('emailQueue').doc(queueId).update({
    status: 'skipped',
    error: reason,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

/**
 * Get template name for a specific sequence and day
 */
function getTemplateName(sequenceType: EmailSequenceType, day: EmailSequenceDay): string {
  if (sequenceType === 'welcome') {
    return `welcomeSequenceDay${day}`;
  }
  throw new Error(`Unknown sequence type: ${sequenceType}`);
}

/**
 * Get personalized template data for the email
 */
async function getTemplateData(userId: string, day: EmailSequenceDay): Promise<Record<string, unknown>> {
  const db = admin.firestore();
  const userDoc = await db.collection('users').doc(userId).get();
  const userData = userDoc.data();

  if (!userData) {
    return {
      userId,
      userName: 'there',
    };
  }

  const baseData = {
    userId,
    userName: userData.displayName || userData.email?.split('@')[0] || 'there',
  };

  // Add day-specific data
  if (day === 7) {
    // Check if user has connected accounts
    const accountsSnapshot = await db
      .collection('users')
      .doc(userId)
      .collection('accounts')
      .limit(1)
      .get();

    return {
      ...baseData,
      hasConnectedAccounts: !accountsSnapshot.empty,
    };
  }

  if (day === 14) {
    // Check subscription status
    const isFreeTier = !userData.subscription?.status ||
                       userData.subscription?.status === 'canceled' ||
                       userData.subscription?.status === 'incomplete';

    return {
      ...baseData,
      isFreeTier,
    };
  }

  return baseData;
}

/**
 * Unsubscribe a user from email sequences
 */
export async function unsubscribeFromSequence(
  userId: string,
  sequenceType: EmailSequenceType = 'welcome'
): Promise<void> {
  const db = admin.firestore();

  // Update sequence state
  await db.collection('emailSequences').doc(userId).update({
    unsubscribed: true,
  });

  // Cancel all pending emails for this user
  const pendingEmails = await db
    .collection('emailQueue')
    .where('userId', '==', userId)
    .where('sequenceType', '==', sequenceType)
    .where('status', '==', 'pending')
    .get();

  const batch = db.batch();
  pendingEmails.docs.forEach(doc => {
    batch.update(doc.ref, {
      status: 'skipped',
      error: 'User unsubscribed',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  await batch.commit();

  logger.info(`[EmailSequence] User ${userId} unsubscribed from ${sequenceType} sequence (${pendingEmails.size} emails canceled)`);
}

/**
 * Get due emails from the queue (for scheduler)
 */
export async function getDueEmails(limit: number = 50): Promise<Array<{ id: string; data: EmailSequenceEntry }>> {
  const db = admin.firestore();
  const now = new Date();

  const snapshot = await db
    .collection('emailQueue')
    .where('status', '==', 'pending')
    .where('scheduledFor', '<=', now)
    .orderBy('scheduledFor', 'asc')
    .limit(limit)
    .get();

  return snapshot.docs.map(doc => ({
    id: doc.id,
    data: doc.data() as EmailSequenceEntry,
  }));
}

/**
 * Get sequence state for a user
 */
export async function getSequenceState(userId: string): Promise<EmailSequenceState | null> {
  const db = admin.firestore();
  const doc = await db.collection('emailSequences').doc(userId).get();

  if (!doc.exists) {
    return null;
  }

  return doc.data() as EmailSequenceState;
}

/**
 * Check if a user has completed a sequence
 */
export async function hasCompletedSequence(
  userId: string,
  sequenceType: EmailSequenceType = 'welcome'
): Promise<boolean> {
  const state = await getSequenceState(userId);

  if (!state || state.sequenceType !== sequenceType) {
    return false;
  }

  // Welcome sequence has 5 emails (days 0, 1, 3, 7, 14)
  const expectedEmails: EmailSequenceDay[] = [0, 1, 3, 7, 14];
  const allSent = expectedEmails.every(day =>
    state.emailsSent.includes(day) || state.emailsSkipped.includes(day)
  );

  if (allSent && !state.completedAt) {
    // Mark as completed
    const db = admin.firestore();
    await db.collection('emailSequences').doc(userId).update({
      completedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  return allSent;
}
