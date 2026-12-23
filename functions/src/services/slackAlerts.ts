/**
 * Slack Alerts Service
 *
 * Sends critical error alerts to Slack webhook for immediate notification.
 * Only alerts on critical failures: publishing, authentication, payments.
 */

import logger from '../utils/logger';

// Alert types for categorization
export type AlertType = 'PUBLISH_FAILED' | 'AUTH_FAILED' | 'PAYMENT_FAILED' | 'SYSTEM_ERROR' | 'TEST' | 'USER_CREATED' | 'FEEDBACK' | 'AI_GENERATION_FAILED' | 'EMBEDDING_FAILED';

export interface AlertContext {
  userId?: string;
  userEmail?: string;
  accountId?: string;
  accountHandle?: string;
  displayName?: string;
  postId?: string;
  channelType?: string;
  error: string;
  errorCode?: string;
  metadata?: Record<string, unknown>;
}

// Emoji mapping for alert types
const ALERT_EMOJI: Record<AlertType, string> = {
  PUBLISH_FAILED: '🚨',
  AUTH_FAILED: '🔐',
  PAYMENT_FAILED: '💳',
  SYSTEM_ERROR: '⚠️',
  TEST: '🧪',
  USER_CREATED: '🎉',
  FEEDBACK: '💬',
  AI_GENERATION_FAILED: '🤖',
  EMBEDDING_FAILED: '🧮',
};

// Color mapping for Slack attachment
const ALERT_COLOR: Record<AlertType, string> = {
  PUBLISH_FAILED: '#dc3545', // Red
  AUTH_FAILED: '#fd7e14', // Orange
  PAYMENT_FAILED: '#6f42c1', // Purple
  SYSTEM_ERROR: '#ffc107', // Yellow
  TEST: '#28a745', // Green
  USER_CREATED: '#17a2b8', // Teal/Info
  FEEDBACK: '#0d6efd', // Blue
  AI_GENERATION_FAILED: '#e83e8c', // Pink
  EMBEDDING_FAILED: '#6610f2', // Indigo
};

// Channel display mapping
function getChannelDisplay(channelType: string): string {
  switch (channelType) {
    case 'bluesky':
      return '🦋 Bluesky';
    case 'threads':
      return '🧵 Threads';
    case 'mastodon':
      return '🐘 Mastodon';
    case 'facebook':
      return '📘 Facebook';
    case 'instagram':
      return '📸 Instagram';
    case 'twitter':
    case 'x':
      return '𝕏 X/Twitter';
    case 'linkedin':
      return '💼 LinkedIn';
    default:
      return `📱 ${channelType}`;
  }
}

/**
 * Send an alert to Slack webhook
 */
export async function sendSlackAlert(
  type: AlertType,
  context: AlertContext
): Promise<void> {
  const webhookUrl = process.env.SLACK_ALERT_WEBHOOK_URL;

  if (!webhookUrl) {
    logger.warn('[SlackAlerts] SLACK_ALERT_WEBHOOK_URL not configured, skipping alert');
    return;
  }

  const emoji = ALERT_EMOJI[type];
  const color = ALERT_COLOR[type];
  const timestamp = new Date().toISOString();
  const environment = process.env.NODE_ENV === 'production' ? 'Production' : 'Development';

  // Build user/account display string
  const userDisplay = context.userEmail
    ? `${context.userEmail}`
    : context.userId || 'Unknown';

  const accountDisplay = context.accountHandle
    ? `@${context.accountHandle}${context.displayName ? ` (${context.displayName})` : ''}`
    : context.accountId || 'Unknown';

  // Build fields array (only include if non-empty)
  const fields = [
    ...(context.userId || context.userEmail ? [{
      type: 'mrkdwn',
      text: `*User:*\n${userDisplay}${context.userId && context.userEmail ? `\n\`${context.userId}\`` : ''}`,
    }] : []),
    ...(context.accountId || context.accountHandle ? [{
      type: 'mrkdwn',
      text: `*Account:*\n${accountDisplay}${context.accountId && context.accountHandle ? `\n\`${context.accountId}\`` : ''}`,
    }] : []),
    ...(context.postId ? [{
      type: 'mrkdwn',
      text: `*Post ID:*\n\`${context.postId}\``,
    }] : []),
    ...(context.channelType ? [{
      type: 'mrkdwn',
      text: `*Channel:*\n${getChannelDisplay(context.channelType)}`,
    }] : []),
  ];

  // Build the Slack message payload
  const payload = {
    text: `${emoji} *${type.replace('_', ' ')}* in Sidecar (${environment})`,
    attachments: [
      {
        color,
        blocks: [
          // Only include fields section if we have fields
          ...(fields.length > 0 ? [{
            type: 'section',
            fields,
          }] : []),
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*Error:*\n\`\`\`${context.error}\`\`\``,
            },
          },
          ...(context.errorCode ? [{
            type: 'context',
            elements: [{
              type: 'mrkdwn',
              text: `Error Code: \`${context.errorCode}\``,
            }],
          }] : []),
          {
            type: 'context',
            elements: [{
              type: 'mrkdwn',
              text: `🕐 ${timestamp}`,
            }],
          },
        ],
      },
    ],
  };

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      logger.error('[SlackAlerts] Failed to send alert:', response.status, await response.text());
    } else {
      logger.info(`[SlackAlerts] Alert sent: ${type}`);
    }
  } catch (error) {
    logger.error('[SlackAlerts] Error sending alert:', error);
  }
}

/**
 * Alert when a post fails to publish
 */
export async function alertPublishFailed(context: {
  userId: string;
  userEmail?: string;
  accountId: string;
  accountHandle?: string;
  displayName?: string;
  postId?: string;
  channelType: string;
  error: string;
  errorCode?: string;
  isScheduled?: boolean;
}): Promise<void> {
  await sendSlackAlert('PUBLISH_FAILED', {
    userId: context.userId,
    userEmail: context.userEmail,
    accountId: context.accountId,
    accountHandle: context.accountHandle,
    displayName: context.displayName,
    postId: context.postId,
    channelType: context.channelType,
    error: context.error,
    errorCode: context.errorCode,
    metadata: {
      isScheduled: context.isScheduled ?? false,
    },
  });
}

/**
 * Send a test alert to verify Slack integration
 */
export async function sendTestAlert(): Promise<void> {
  await sendSlackAlert('TEST', {
    error: 'This is a test alert to verify Slack integration is working correctly.',
    errorCode: 'TEST_ALERT',
    metadata: {
      test: true,
      timestamp: new Date().toISOString(),
    },
  });
}

/**
 * Alert when authentication fails (token refresh, account connection)
 */
export async function alertAuthFailed(context: {
  userId: string;
  accountId?: string;
  channelType?: string;
  error: string;
  errorCode?: string;
}): Promise<void> {
  await sendSlackAlert('AUTH_FAILED', {
    userId: context.userId,
    accountId: context.accountId,
    channelType: context.channelType,
    error: context.error,
    errorCode: context.errorCode,
  });
}

/**
 * Alert when a payment/subscription operation fails
 */
export async function alertPaymentFailed(context: {
  userId?: string;
  customerId?: string;
  error: string;
  eventType?: string;
}): Promise<void> {
  await sendSlackAlert('PAYMENT_FAILED', {
    userId: context.userId,
    error: context.error,
    errorCode: context.eventType,
    metadata: {
      customerId: context.customerId,
    },
  });
}

/**
 * Alert when a new user is created (temporary - remove when extension is approved)
 */
export async function alertUserCreated(context: {
  userId: string;
  email?: string;
  displayName?: string;
  createdAt?: Date;
  authProvider?: string;
}): Promise<void> {
  const timestamp = context.createdAt?.toISOString() || new Date().toISOString();

  await sendSlackAlert('USER_CREATED', {
    userId: context.userId,
    userEmail: context.email,
    error: `New user signed up via ${context.authProvider || 'unknown'}`,
    errorCode: 'NEW_SIGNUP',
    metadata: {
      displayName: context.displayName,
      createdAt: timestamp,
      authProvider: context.authProvider,
    },
  });
}

/**
 * Alert when AI content generation fails
 */
export async function alertAIGenerationFailed(context: {
  userId: string;
  userEmail?: string;
  accountId?: string;
  accountHandle?: string;
  error: string;
  errorCode?: string;
  endpoint?: string;
  provider?: string;
}): Promise<void> {
  await sendSlackAlert('AI_GENERATION_FAILED', {
    userId: context.userId,
    userEmail: context.userEmail,
    accountId: context.accountId,
    accountHandle: context.accountHandle,
    error: context.error,
    errorCode: context.errorCode,
    metadata: {
      endpoint: context.endpoint,
      provider: context.provider,
    },
  });
}

/**
 * Alert when embedding generation fails
 */
export async function alertEmbeddingFailed(context: {
  userId?: string;
  error: string;
  errorCode?: string;
  contentType?: string;
  failedCount?: number;
}): Promise<void> {
  await sendSlackAlert('EMBEDDING_FAILED', {
    userId: context.userId,
    error: context.error,
    errorCode: context.errorCode,
    metadata: {
      contentType: context.contentType,
      failedCount: context.failedCount,
    },
  });
}
