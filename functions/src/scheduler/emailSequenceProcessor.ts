/**
 * Email Sequence Processor Scheduler
 *
 * Processes the email queue and sends scheduled emails from welcome sequences.
 * Runs every 15 minutes to check for due emails.
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { getDueEmails, processEmailQueueEntry } from '../services/emailSequence';
import { initializeEmailService } from '../services/emailService';
import { sendSlackAlert } from '../services/slackAlerts';
import logger from '../utils/logger';

const resendApiKey = defineSecret('RESEND_API_KEY');
// Signs the unsubscribe links in emails
const sessionKey = defineSecret('SESSION_KEY');

// Runs every 15 minutes
export const processEmailQueue = onSchedule({
  schedule: 'every 15 minutes',
  timeZone: 'Etc/UTC',
  timeoutSeconds: 540, // 9 minutes
  memory: '512MiB',
  secrets: [resendApiKey, sessionKey],
}, async () => {
  logger.info('[EmailSequenceProcessor] Starting email queue processing');

  // Initialize email service with the secret value
  initializeEmailService(resendApiKey.value());

  try {
    // Get up to 50 due emails
    const dueEmails = await getDueEmails(50);

    if (dueEmails.length === 0) {
      logger.info('[EmailSequenceProcessor] No emails due for processing');
      return;
    }

    logger.info(`[EmailSequenceProcessor] Found ${dueEmails.length} emails to process`);

    let successCount = 0;
    let failureCount = 0;
    let skippedCount = 0;

    // Process each email
    for (const { id, data } of dueEmails) {
      try {
        const success = await processEmailQueueEntry(id, data);
        if (success) {
          successCount++;
        } else {
          // Check if it was skipped or failed
          if (data.status === 'skipped') {
            skippedCount++;
          } else {
            failureCount++;
          }
        }

        // Add a small delay between emails to avoid rate limits
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (error) {
        logger.error(`[EmailSequenceProcessor] Error processing email ${id}:`, error);
        failureCount++;
      }
    }

    logger.info(
      `[EmailSequenceProcessor] Complete. ` +
      `Sent: ${successCount}, Failed: ${failureCount}, Skipped: ${skippedCount}`
    );
  } catch (error) {
    logger.error('[EmailSequenceProcessor] Fatal error:', error);
    await sendSlackAlert('SYSTEM_ERROR', {
      error: `Email sequence processor fatal error: ${(error as Error).message}`,
      errorCode: 'EMAIL_PROCESSOR_FATAL',
    });
    throw error;
  }
});

/**
 * Manual trigger for testing - processes a single batch immediately
 */
export async function manualProcessEmailQueue(): Promise<void> {
  logger.info('[EmailSequenceProcessor] Manual trigger started');

  const dueEmails = await getDueEmails(10); // Process 10 for manual testing

  if (dueEmails.length === 0) {
    logger.info('[EmailSequenceProcessor] No emails due for processing');
    return;
  }

  logger.info(`[EmailSequenceProcessor] Processing ${dueEmails.length} emails manually`);

  for (const { id, data } of dueEmails) {
    try {
      await processEmailQueueEntry(id, data);
    } catch (error) {
      logger.error(`[EmailSequenceProcessor] Error processing email ${id}:`, error);
    }
  }

  logger.info('[EmailSequenceProcessor] Manual processing complete');
}
