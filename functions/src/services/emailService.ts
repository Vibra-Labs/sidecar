/**
 * Email Service using Resend
 *
 * Handles all email communications: transactional emails, digests, and alerts.
 * Templates are rendered inline for simplicity.
 */

import { Resend } from 'resend';
import { EMAIL_FROM } from '../config/app';
import logger from '../utils/logger';
import { emailTemplates, EmailTemplateData } from './emailTemplates';

// Initialize Resend client (will be set from secret)
let resendClient: Resend | null = null;
let resendApiKey: string | null = null;

/**
 * Initialize the email service with the Resend API key
 * Must be called before sending emails (called by schedulers/triggers)
 */
export function initializeEmailService(apiKey: string): void {
  resendApiKey = apiKey;
  resendClient = null; // Reset client to force re-initialization with new key
}

function getResendClient(): Resend {
  if (!resendClient) {
    if (!resendApiKey) {
      throw new Error('Email service not initialized. Call initializeEmailService() first.');
    }
    resendClient = new Resend(resendApiKey);
  }
  return resendClient;
}

export interface EmailAttachment {
  filename: string;
  content?: Buffer | string; // File content as buffer or base64 string
  path?: string; // URL to file
  contentType?: string;
}

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
  tags?: { name: string; value: string }[];
  attachments?: EmailAttachment[];
}

export interface SendEmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Send an email using Resend
 */
export async function sendEmail(options: EmailOptions): Promise<SendEmailResult> {
  try {
    const resend = getResendClient();

    const emailPayload: any = {
      from: options.from || EMAIL_FROM,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      replyTo: options.replyTo,
      tags: options.tags,
    };

    // Add attachments if provided
    if (options.attachments && options.attachments.length > 0) {
      emailPayload.attachments = options.attachments.map(att => ({
        filename: att.filename,
        content: att.content,
        path: att.path,
        content_type: att.contentType,
      }));
    }

    const { data, error } = await resend.emails.send(emailPayload);

    if (error) {
      logger.error('[EmailService] Failed to send email:', error);
      return { success: false, error: error.message };
    }

    logger.info(`[EmailService] Email sent successfully: ${data?.id}`);
    return { success: true, messageId: data?.id };
  } catch (err) {
    logger.error('[EmailService] Error sending email:', err);
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

/**
 * Send a templated email
 */
export async function sendTemplatedEmail(
  template: keyof typeof emailTemplates,
  to: string,
  data: EmailTemplateData
): Promise<SendEmailResult> {
  const templateFn = emailTemplates[template];
  if (!templateFn) {
    return { success: false, error: `Unknown template: ${template}` };
  }

  const { subject, html, text } = templateFn(data);

  return sendEmail({
    to,
    subject,
    html,
    text,
    tags: [
      { name: 'template', value: template },
      { name: 'user_id', value: data.userId || 'unknown' },
    ],
  });
}

/**
 * Send welcome email to new user
 */
export async function sendWelcomeEmail(
  email: string,
  displayName: string,
  userId: string
): Promise<SendEmailResult> {
  return sendTemplatedEmail('welcome', email, {
    userName: displayName || 'there',
    userId,
  });
}

/**
 * Send weekly digest email
 */
export async function sendWeeklyDigest(
  email: string,
  userId: string,
  data: {
    userName: string;
    periodStart: Date;
    periodEnd: Date;
    totalPosts: number;
    totalEngagement: number;
    topPosts: Array<{
      content: string;
      platform: string;
      likes: number;
      comments: number;
    }>;
    upcomingPosts: number;
    channelStats: Array<{
      platform: string;
      posts: number;
      engagement: number;
    }>;
  }
): Promise<SendEmailResult> {
  return sendTemplatedEmail('weeklyDigest', email, {
    ...data,
    userId,
  });
}

/**
 * Send milestone alert email
 */
export async function sendMilestoneAlert(
  email: string,
  userId: string,
  data: {
    userName: string;
    milestoneType: 'followers' | 'engagement' | 'posts';
    milestoneValue: number;
    platform?: string;
    message: string;
  }
): Promise<SendEmailResult> {
  return sendTemplatedEmail('milestoneAlert', email, {
    ...data,
    userId,
  });
}

/**
 * Send account issue alert email
 */
export async function sendAccountAlert(
  email: string,
  userId: string,
  data: {
    userName: string;
    platform: string;
    accountHandle: string;
    issueType: 'disconnected' | 'token_expired' | 'rate_limited';
    actionRequired: string;
  }
): Promise<SendEmailResult> {
  return sendTemplatedEmail('accountAlert', email, {
    ...data,
    userId,
  });
}

/**
 * Send post failure alert email
 */
export async function sendPostFailureAlert(
  email: string,
  userId: string,
  data: {
    userName: string;
    platform: string;
    postContent: string;
    errorMessage: string;
    scheduledTime?: Date;
  }
): Promise<SendEmailResult> {
  return sendTemplatedEmail('postFailure', email, {
    ...data,
    userId,
  });
}

/**
 * Send weekly wrap-up email (ROI proof for retention)
 */
export async function sendWeeklyWrapup(
  email: string,
  userId: string,
  data: {
    userName: string;
    periodStart: Date;
    periodEnd: Date;
    evergreenPostsPublished: number;
    totalPostsPublished: number;
    predictionLift: number;
    hasOptimizedPosts: boolean;
    consistencyStreak: number;
    topPlatform?: string;
    totalEngagement: number;
    scheduledForNextWeek: number;
  }
): Promise<SendEmailResult> {
  return sendTemplatedEmail('weeklyWrapup', email, {
    ...data,
    userId,
  });
}

/**
 * Send lead magnet email (Social Media Success Kit)
 * For exit intent captures and other lead generation
 * Attaches the PDF guide
 */
export async function sendLeadMagnetEmail(
  email: string
): Promise<SendEmailResult> {
  const templateFn = emailTemplates.leadMagnet;
  const { subject, html, text } = templateFn({});

  // PDF attachment - hosted publicly in Firebase Storage
  const pdfUrl = process.env.LEAD_MAGNET_PDF_URL || 'https://storage.googleapis.com/your-project-id.firebasestorage.app/public/Social-Media-Success-Kit.pdf';

  return sendEmail({
    to: email,
    subject,
    html,
    text,
    attachments: [
      {
        filename: 'Social-Media-Success-Kit.pdf',
        path: pdfUrl, // URL to the PDF file
        contentType: 'application/pdf',
      }
    ],
    tags: [
      { name: 'template', value: 'leadMagnet' },
      { name: 'user_id', value: 'lead' },
    ],
  });
}

/**
 * Send welcome sequence email - Day 0
 */
export async function sendWelcomeSequenceDay0(
  email: string,
  userId: string,
  userName: string
): Promise<SendEmailResult> {
  return sendTemplatedEmail('welcomeSequenceDay0', email, {
    userId,
    userName,
  });
}

/**
 * Send welcome sequence email - Day 1
 */
export async function sendWelcomeSequenceDay1(
  email: string,
  userId: string,
  userName: string
): Promise<SendEmailResult> {
  return sendTemplatedEmail('welcomeSequenceDay1', email, {
    userId,
    userName,
  });
}

/**
 * Send welcome sequence email - Day 3
 */
export async function sendWelcomeSequenceDay3(
  email: string,
  userId: string,
  userName: string
): Promise<SendEmailResult> {
  return sendTemplatedEmail('welcomeSequenceDay3', email, {
    userId,
    userName,
  });
}

/**
 * Send welcome sequence email - Day 7
 */
export async function sendWelcomeSequenceDay7(
  email: string,
  userId: string,
  data: {
    userName: string;
    hasConnectedAccounts: boolean;
  }
): Promise<SendEmailResult> {
  return sendTemplatedEmail('welcomeSequenceDay7', email, {
    userId,
    ...data,
  });
}

/**
 * Send welcome sequence email - Day 14
 */
export async function sendWelcomeSequenceDay14(
  email: string,
  userId: string,
  data: {
    userName: string;
    isFreeTier: boolean;
  }
): Promise<SendEmailResult> {
  return sendTemplatedEmail('welcomeSequenceDay14', email, {
    userId,
    ...data,
  });
}
