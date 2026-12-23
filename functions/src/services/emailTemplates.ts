/**
 * Email Templates
 *
 * HTML email templates for all notification types.
 * Uses inline styles for maximum email client compatibility.
 */

import { APP_URL } from '../config/app';
import { generateUnsubscribeToken } from '../utils/unsubscribeToken';

export interface EmailTemplateData {
  userId?: string;
  userName?: string;
  [key: string]: unknown;
}

interface EmailTemplate {
  subject: string;
  html: string;
  text: string;
}

// Common styles
const styles = {
  container: `
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
    max-width: 600px;
    margin: 0 auto;
    padding: 20px;
    background-color: #ffffff;
  `,
  header: `
    text-align: center;
    padding: 20px 0;
    border-bottom: 1px solid #e8e4de;
  `,
  logo: `
    padding-left: 10px;
    font-size: 24px;
    font-weight: 650;
    letter-spacing: -0.02em;
    color: #1c1917;
  `,
  content: `
    padding: 30px 20px;
  `,
  h1: `
    font-size: 24px;
    color: #1c1917;
    margin: 0 0 20px 0;
  `,
  h2: `
    font-size: 20px;
    color: #1c1917;
    margin: 0 0 15px 0;
  `,
  p: `
    font-size: 16px;
    line-height: 1.6;
    color: #44403c;
    margin: 0 0 15px 0;
  `,
  button: `
    display: inline-block;
    padding: 12px 24px;
    background-color: #c2410c;
    color: #ffffff;
    text-decoration: none;
    border-radius: 6px;
    font-weight: 600;
    font-size: 16px;
  `,
  card: `
    background-color: #f8f7f4;
    border-radius: 8px;
    padding: 20px;
    margin: 15px 0;
  `,
  stat: `
    text-align: center;
    padding: 10px;
  `,
  statValue: `
    font-size: 32px;
    font-weight: bold;
    color: #c2410c;
  `,
  statLabel: `
    font-size: 14px;
    color: #5c5650;
  `,
  footer: `
    text-align: center;
    padding: 20px;
    border-top: 1px solid #e8e4de;
    color: #5c5650;
    font-size: 14px;
  `,
  alert: `
    background-color: #fff3cd;
    border: 1px solid #ffc107;
    border-radius: 8px;
    padding: 15px;
    margin: 15px 0;
  `,
  alertError: `
    background-color: #f8d7da;
    border: 1px solid #dc3545;
    border-radius: 8px;
    padding: 15px;
    margin: 15px 0;
  `,
  success: `
    background-color: #d4edda;
    border: 1px solid #28a745;
    border-radius: 8px;
    padding: 15px;
    margin: 15px 0;
  `,
};

const baseUrl = APP_URL;

function wrapTemplate(content: string, userId?: string): string {
  // Generate unsubscribe token for this user
  const unsubscribeToken = userId ? generateUnsubscribeToken(userId) : '';
  const unsubscribeUrl = userId ? `${baseUrl}/api/email-preferences/unsubscribe/${userId}/${unsubscribeToken}` : '';

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sidecar</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8f7f4;">
  <div style="${styles.container}">
    <div style="${styles.header}">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto;">
        <tr>
          <td style="width: 22px; height: 22px; background-color: #f97316; border-radius: 6px; font-size: 0; line-height: 0;">&nbsp;</td>
          <td style="${styles.logo}">Sidecar</td>
        </tr>
      </table>
    </div>
    <div style="${styles.content}">
      ${content}
    </div>
    <div style="${styles.footer}">
      <p style="margin: 0 0 10px 0;">
        <a href="${baseUrl}" style="color: #c2410c; text-decoration: none;">Sidecar</a> - Social Media Management
      </p>
      <p style="margin: 0 0 5px 0; font-size: 12px;">
        <a href="${baseUrl}/settings" style="color: #5c5650;">Manage notification preferences</a>
      </p>
      ${unsubscribeUrl ? `
        <p style="margin: 0; font-size: 12px;">
          <a href="${unsubscribeUrl}" style="color: #5c5650;">Unsubscribe from these emails</a>
        </p>
      ` : ''}
    </div>
  </div>
</body>
</html>
  `;
}


// Platform emoji mapping
const platformEmoji: Record<string, string> = {
  threads: '🧵',
  bluesky: '🦋',
  mastodon: '🐘',
  facebook: '📘',
  instagram: '📸',
  twitter: '𝕏',
  x: '𝕏',
  linkedin: '💼',
};

function getPlatformEmoji(platform: string): string {
  return platformEmoji[platform.toLowerCase()] || '📱';
}

export const emailTemplates = {
  /**
   * Welcome email for new users
   */
  welcome: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Welcome to Sidecar! 🎉</h1>
      <p style="${styles.p}">Hi ${userName},</p>
      <p style="${styles.p}">
        Thanks for joining Sidecar! We're excited to help you manage your social media presence
        across multiple platforms from one place.
      </p>
      <div style="${styles.card}">
        <h2 style="${styles.h2}">Get Started</h2>
        <p style="${styles.p}; margin-bottom: 0;">
          • Connect your social accounts<br>
          • Schedule your first post<br>
          • Set up your posting calendar<br>
          • Explore AI-powered content suggestions
        </p>
      </div>
      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/dashboard" style="${styles.button}">Go to Dashboard</a>
      </p>
      <p style="${styles.p}">
        If you have any questions, just reply to this email. We're here to help!
      </p>
      <p style="${styles.p}">
        Best,<br>
        The Sidecar Team
      </p>
    `);

    const text = `
Welcome to Sidecar! 🎉

Hi ${userName},

Thanks for joining Sidecar! We're excited to help you manage your social media presence across multiple platforms from one place.

Get Started:
• Connect your social accounts
• Schedule your first post
• Set up your posting calendar
• Explore AI-powered content suggestions

Go to Dashboard: ${baseUrl}/dashboard

If you have any questions, just reply to this email. We're here to help!

Best,
The Sidecar Team
    `;

    return {
      subject: 'Welcome to Sidecar! 🚀',
      html,
      text,
    };
  },

  /**
   * Weekly performance digest
   */
  weeklyDigest: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const periodStart = data.periodStart as Date;
    const periodEnd = data.periodEnd as Date;
    const totalPosts = data.totalPosts as number || 0;
    const totalEngagement = data.totalEngagement as number || 0;
    const topPosts = data.topPosts as Array<{
      content: string;
      platform: string;
      likes: number;
      comments: number;
    }> || [];
    const upcomingPosts = data.upcomingPosts as number || 0;
    const channelStats = data.channelStats as Array<{
      platform: string;
      posts: number;
      engagement: number;
    }> || [];

    const formatDate = (d: Date) => d?.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    }) || '';

    const topPostsHtml = topPosts.slice(0, 3).map(post => `
      <div style="border-bottom: 1px solid #e8e4de; padding: 10px 0;">
        <p style="margin: 0 0 5px 0; font-size: 14px;">
          ${getPlatformEmoji(post.platform)} ${post.platform}
        </p>
        <p style="margin: 0 0 5px 0; color: #44403c;">
          ${post.content.substring(0, 100)}${post.content.length > 100 ? '...' : ''}
        </p>
        <p style="margin: 0; font-size: 14px; color: #5c5650;">
          ❤️ ${post.likes} likes • 💬 ${post.comments} comments
        </p>
      </div>
    `).join('');

    const channelStatsHtml = channelStats.map(ch => `
      <div style="display: inline-block; width: 30%; text-align: center; padding: 10px;">
        <div style="font-size: 24px;">${getPlatformEmoji(ch.platform)}</div>
        <div style="font-size: 14px; color: #44403c;">${ch.platform}</div>
        <div style="font-size: 14px; color: #5c5650;">${ch.posts} posts</div>
      </div>
    `).join('');

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Your Weekly Digest 📊</h1>
      <p style="${styles.p}">Hi ${userName}, here's how you did this week!</p>
      <p style="${styles.p}; color: #5c5650; font-size: 14px;">
        ${formatDate(periodStart)} - ${formatDate(periodEnd)}
      </p>

      <div style="display: table; width: 100%; margin: 20px 0;">
        <div style="display: table-cell; width: 50%; ${styles.stat}">
          <div style="${styles.statValue}">${totalPosts}</div>
          <div style="${styles.statLabel}">Posts Published</div>
        </div>
        <div style="display: table-cell; width: 50%; ${styles.stat}">
          <div style="${styles.statValue}">${totalEngagement.toLocaleString()}</div>
          <div style="${styles.statLabel}">Total Engagement</div>
        </div>
      </div>

      ${topPosts.length > 0 ? `
        <div style="${styles.card}">
          <h2 style="${styles.h2}">🏆 Top Performing Posts</h2>
          ${topPostsHtml}
        </div>
      ` : ''}

      ${channelStats.length > 0 ? `
        <div style="${styles.card}">
          <h2 style="${styles.h2}">📱 By Platform</h2>
          ${channelStatsHtml}
        </div>
      ` : ''}

      ${upcomingPosts > 0 ? `
        <div style="${styles.card}">
          <h2 style="${styles.h2}">📅 Coming Up</h2>
          <p style="${styles.p}; margin-bottom: 0;">
            You have <strong>${upcomingPosts}</strong> posts scheduled for next week.
          </p>
        </div>
      ` : ''}

      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/analytics" style="${styles.button}">View Full Analytics</a>
      </p>
    `);

    const text = `
Your Weekly Digest 📊

Hi ${userName}, here's how you did this week!
${formatDate(periodStart)} - ${formatDate(periodEnd)}

📊 Summary:
• ${totalPosts} Posts Published
• ${totalEngagement.toLocaleString()} Total Engagement
• ${upcomingPosts} Upcoming Posts

View full analytics: ${baseUrl}/analytics
    `;

    return {
      subject: `📊 Your Week in Review: ${totalPosts} posts, ${totalEngagement.toLocaleString()} engagement`,
      html,
      text,
    };
  },

  /**
   * Milestone achievement alert
   */
  milestoneAlert: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const milestoneType = data.milestoneType as string;
    const milestoneValue = data.milestoneValue as number;
    const platform = data.platform as string;
    const message = data.message as string;

    const milestoneEmoji = {
      followers: '👥',
      engagement: '🔥',
      posts: '📝',
    }[milestoneType] || '🎉';

    const html = wrapTemplate(`
      <div style="text-align: center; padding: 20px 0;">
        <div style="font-size: 64px; margin-bottom: 10px;">${milestoneEmoji}</div>
        <h1 style="${styles.h1}">Congratulations! 🎉</h1>
      </div>
      <p style="${styles.p}">Hi ${userName},</p>
      <div style="${styles.success}">
        <p style="${styles.p}; margin-bottom: 0;">
          <strong>${message}</strong>
        </p>
        ${platform ? `<p style="margin: 10px 0 0 0; font-size: 14px;">${getPlatformEmoji(platform)} on ${platform}</p>` : ''}
      </div>
      <p style="${styles.p}">
        Keep up the great work! Your consistency is paying off.
      </p>
      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/analytics" style="${styles.button}">View Your Progress</a>
      </p>
    `);

    const text = `
Congratulations! 🎉

Hi ${userName},

${message}
${platform ? `on ${platform}` : ''}

Keep up the great work! Your consistency is paying off.

View your progress: ${baseUrl}/analytics
    `;

    return {
      subject: `${milestoneEmoji} Milestone: ${message}`,
      html,
      text,
    };
  },

  /**
   * Account connection issue alert
   */
  accountAlert: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const platform = data.platform as string;
    const accountHandle = data.accountHandle as string;
    const issueType = data.issueType as string;
    const actionRequired = data.actionRequired as string;

    const issueMessages = {
      disconnected: 'Your account has been disconnected',
      token_expired: 'Your account access has expired',
      rate_limited: 'Your account has been temporarily limited',
    };

    const issueMessage = issueMessages[issueType as keyof typeof issueMessages] || 'There\'s an issue with your account';

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Account Attention Required ⚠️</h1>
      <p style="${styles.p}">Hi ${userName},</p>
      <div style="${styles.alert}">
        <p style="${styles.p}; margin-bottom: 10px;">
          <strong>${issueMessage}</strong>
        </p>
        <p style="margin: 0; font-size: 14px;">
          ${getPlatformEmoji(platform)} ${platform} - @${accountHandle}
        </p>
      </div>
      <p style="${styles.p}">
        <strong>What to do:</strong><br>
        ${actionRequired}
      </p>
      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/settings" style="${styles.button}">Reconnect Account</a>
      </p>
      <p style="${styles.p}; font-size: 14px; color: #5c5650;">
        Note: Scheduled posts to this account will be paused until the issue is resolved.
      </p>
    `);

    const text = `
Account Attention Required ⚠️

Hi ${userName},

${issueMessage}
${platform} - @${accountHandle}

What to do:
${actionRequired}

Reconnect your account: ${baseUrl}/settings

Note: Scheduled posts to this account will be paused until the issue is resolved.
    `;

    return {
      subject: `⚠️ Action Required: ${platform} account needs attention`,
      html,
      text,
    };
  },

  /**
   * Post failure notification
   */
  postFailure: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const platform = data.platform as string;
    const postContent = data.postContent as string;
    const errorMessage = data.errorMessage as string;
    const scheduledTime = data.scheduledTime as Date;

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Post Failed to Publish 😔</h1>
      <p style="${styles.p}">Hi ${userName},</p>
      <div style="${styles.alertError}">
        <p style="${styles.p}; margin-bottom: 10px;">
          <strong>A scheduled post failed to publish</strong>
        </p>
        <p style="margin: 0; font-size: 14px;">
          ${getPlatformEmoji(platform)} ${platform}
          ${scheduledTime ? ` • Scheduled for ${scheduledTime.toLocaleString()}` : ''}
        </p>
      </div>
      <div style="${styles.card}">
        <p style="font-size: 14px; color: #5c5650; margin: 0 0 10px 0;">Post content:</p>
        <p style="${styles.p}; margin-bottom: 0;">
          "${postContent.substring(0, 200)}${postContent.length > 200 ? '...' : ''}"
        </p>
      </div>
      <p style="${styles.p}">
        <strong>Error:</strong> ${errorMessage}
      </p>
      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/queue" style="${styles.button}">View in Queue</a>
      </p>
      <p style="${styles.p}; font-size: 14px; color: #5c5650;">
        You can reschedule this post from your queue or draft it again.
      </p>
      <div style="${styles.alertError}; background-color: #fff3cd; border-color: #ffc107;">
        <p style="${styles.p}; margin: 0; font-size: 14px;">
          <strong>⚠️ Important:</strong> Only ${platform} failed. If you posted to multiple platforms at once, check your Queue before retrying — other platforms may have already published successfully.
        </p>
      </div>
    `);

    const text = `
Post Failed to Publish 😔

Hi ${userName},

A scheduled post failed to publish on ${platform}.
${scheduledTime ? `Scheduled for: ${scheduledTime.toLocaleString()}` : ''}

Post content:
"${postContent.substring(0, 200)}${postContent.length > 200 ? '...' : ''}"

Error: ${errorMessage}

⚠️ IMPORTANT: Only ${platform} failed. If you posted to multiple platforms at once, check your Queue before retrying — other platforms may have already published successfully.

View in queue: ${baseUrl}/queue

You can reschedule this post from your queue or draft it again.
    `;

    return {
      subject: `❌ Post failed to publish on ${platform}`,
      html,
      text,
    };
  },

  /**
   * Weekly Wrap-up email - ROI proof for retention
   * Shows: Time Saved, Prediction Lift, Consistency Streak
   */
  weeklyWrapup: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const periodStart = data.periodStart as Date;
    const periodEnd = data.periodEnd as Date;

    // Core metrics
    const evergreenPostsPublished = data.evergreenPostsPublished as number || 0;
    const totalPostsPublished = data.totalPostsPublished as number || 0;
    const predictionLift = data.predictionLift as number || 0; // percentage improvement
    const hasOptimizedPosts = data.hasOptimizedPosts as boolean || false;
    const consistencyStreak = data.consistencyStreak as number || 0;

    // Additional context
    const topPlatform = data.topPlatform as string || '';
    const totalEngagement = data.totalEngagement as number || 0;
    const scheduledForNextWeek = data.scheduledForNextWeek as number || 0;

    const formatDate = (d: Date) => d?.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    }) || '';

    // Build dynamic content sections
    let timeSavedSection = '';
    if (evergreenPostsPublished > 0) {
      timeSavedSection = `
        <div style="${styles.card}; border-left: 4px solid #10b981;">
          <div style="display: flex; align-items: center; margin-bottom: 10px;">
            <span style="font-size: 28px; margin-right: 12px;">⏱️</span>
            <div>
              <div style="font-size: 24px; font-weight: bold; color: #10b981;">${evergreenPostsPublished} posts</div>
              <div style="font-size: 14px; color: #5c5650;">auto-published while you were busy</div>
            </div>
          </div>
          <p style="margin: 0; font-size: 14px; color: #44403c;">
            Sidecar's Evergreen feature kept your accounts active automatically.
            <span style="color: #5c5650;">That's time you saved for more important things.</span>
          </p>
        </div>
      `;
    }

    let predictionSection = '';
    if (hasOptimizedPosts && predictionLift > 0) {
      predictionSection = `
        <div style="${styles.card}; border-left: 4px solid #c2410c;">
          <div style="display: flex; align-items: center; margin-bottom: 10px;">
            <span style="font-size: 28px; margin-right: 12px;">🎯</span>
            <div>
              <div style="font-size: 24px; font-weight: bold; color: #c2410c;">+${predictionLift}% engagement</div>
              <div style="font-size: 14px; color: #5c5650;">on AI-optimized posts vs regular posts</div>
            </div>
          </div>
          <p style="margin: 0; font-size: 14px; color: #44403c;">
            Posts you optimized with Sidecar Predictions outperformed your baseline.
            <span style="color: #5c5650;">The AI is learning your audience.</span>
          </p>
        </div>
      `;
    }

    let streakSection = '';
    if (consistencyStreak >= 2) {
      const streakEmoji = consistencyStreak >= 8 ? '🔥' : consistencyStreak >= 4 ? '⚡' : '✨';
      const streakMessage = consistencyStreak >= 8
        ? 'You\'re on fire! Keep the momentum going.'
        : consistencyStreak >= 4
          ? 'Great consistency! Your audience is noticing.'
          : 'Nice streak! Building habits that matter.';

      streakSection = `
        <div style="${styles.card}; border-left: 4px solid #f59e0b;">
          <div style="display: flex; align-items: center; margin-bottom: 10px;">
            <span style="font-size: 28px; margin-right: 12px;">${streakEmoji}</span>
            <div>
              <div style="font-size: 24px; font-weight: bold; color: #f59e0b;">${consistencyStreak} week streak!</div>
              <div style="font-size: 14px; color: #5c5650;">You've been active for ${consistencyStreak} weeks in a row</div>
            </div>
          </div>
          <p style="margin: 0; font-size: 14px; color: #44403c;">${streakMessage}</p>
        </div>
      `;
    }

    // Stats summary bar
    const statsBar = `
      <div style="display: table; width: 100%; margin: 20px 0; border: 1px solid #e8e4de; border-radius: 8px; overflow: hidden;">
        <div style="display: table-cell; width: 33%; text-align: center; padding: 15px; background: #f8f7f4; border-right: 1px solid #e8e4de;">
          <div style="font-size: 24px; font-weight: bold; color: #c2410c;">${totalPostsPublished}</div>
          <div style="font-size: 12px; color: #5c5650;">Posts Published</div>
        </div>
        <div style="display: table-cell; width: 33%; text-align: center; padding: 15px; background: #f8f7f4; border-right: 1px solid #e8e4de;">
          <div style="font-size: 24px; font-weight: bold; color: #c2410c;">${totalEngagement.toLocaleString()}</div>
          <div style="font-size: 12px; color: #5c5650;">Engagements</div>
        </div>
        <div style="display: table-cell; width: 33%; text-align: center; padding: 15px; background: #f8f7f4;">
          <div style="font-size: 24px; font-weight: bold; color: #c2410c;">${scheduledForNextWeek}</div>
          <div style="font-size: 12px; color: #5c5650;">Scheduled Ahead</div>
        </div>
      </div>
    `;

    // Call to action based on what's missing
    let ctaSection = '';
    if (evergreenPostsPublished === 0 && totalPostsPublished < 3) {
      ctaSection = `
        <div style="${styles.card}; background: #fff0e5; border: 1px solid #fbd3b6;">
          <h3 style="margin: 0 0 10px 0; font-size: 16px; color: #c2410c;">💡 Pro Tip</h3>
          <p style="margin: 0; font-size: 14px; color: #44403c;">
            Set up Evergreen posts to automatically recycle your best content.
            Your audience grows while you focus on creating new content.
          </p>
          <p style="margin: 15px 0 0 0; text-align: center;">
            <a href="${baseUrl}/queue" style="${styles.button}; background-color: #c2410c; font-size: 14px; padding: 10px 20px;">Set Up Evergreen</a>
          </p>
        </div>
      `;
    }

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Your Weekly Wrap-up 📊</h1>
      <p style="${styles.p}">Hi ${userName}, here's what Sidecar did for you this week.</p>
      <p style="${styles.p}; color: #5c5650; font-size: 14px;">
        ${formatDate(periodStart)} - ${formatDate(periodEnd)}
      </p>

      ${statsBar}

      ${timeSavedSection}
      ${predictionSection}
      ${streakSection}
      ${ctaSection}

      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/analytics" style="${styles.button}">View Full Analytics</a>
      </p>

      <p style="${styles.p}; font-size: 14px; color: #5c5650; text-align: center;">
        Keep up the great work! 🚀
      </p>
    `);

    // Plain text version
    const text = `
Your Weekly Wrap-up 📊

Hi ${userName}, here's what Sidecar did for you this week.
${formatDate(periodStart)} - ${formatDate(periodEnd)}

📊 SUMMARY
• ${totalPostsPublished} posts published
• ${totalEngagement.toLocaleString()} total engagements
• ${scheduledForNextWeek} posts scheduled for next week

${evergreenPostsPublished > 0 ? `⏱️ TIME SAVED
Sidecar auto-published ${evergreenPostsPublished} Evergreen posts for you this week while you were busy.
` : ''}
${hasOptimizedPosts && predictionLift > 0 ? `🎯 PREDICTION LIFT
Posts you optimized with Sidecar Predictions saw +${predictionLift}% higher engagement than your non-optimized posts.
` : ''}
${consistencyStreak >= 2 ? `🔥 CONSISTENCY STREAK
You've been active for ${consistencyStreak} weeks in a row! Keep it up!
` : ''}

View full analytics: ${baseUrl}/analytics

Keep up the great work! 🚀
    `;

    // Dynamic subject line
    let subject = `📊 Your Week: ${totalPostsPublished} posts published`;
    if (evergreenPostsPublished > 0) {
      subject = `⏱️ Sidecar saved you time: ${evergreenPostsPublished} auto-posts this week`;
    } else if (consistencyStreak >= 4) {
      subject = `🔥 ${consistencyStreak} week streak! Your Weekly Wrap-up`;
    } else if (predictionLift > 0) {
      subject = `🎯 +${predictionLift}% engagement with AI - Your Weekly Wrap-up`;
    }

    return {
      subject,
      html,
      text,
    };
  },

  /**
   * Welcome Sequence - Day 0: Welcome + Quick Start
   * Sent immediately upon signup
   */
  welcomeSequenceDay0: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const userId = data.userId as string;

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Welcome to Sidecar! 🚀</h1>
      <p style="${styles.p}">Hi ${userName},</p>
      <p style="${styles.p}">
        Thanks for joining Sidecar! We're excited to help you take control of your social media
        presence across all your platforms from one simple dashboard.
      </p>

      <div style="${styles.card}; background: #c2410c; color: white;">
        <h2 style="font-size: 20px; color: white; margin: 0 0 15px 0;">🎯 Quick Start Guide</h2>
        <p style="color: rgba(255,255,255,0.9); margin: 0 0 10px 0; font-size: 15px;">Get up and running in 5 minutes:</p>
        <ol style="color: rgba(255,255,255,0.9); margin: 0; padding-left: 20px; font-size: 15px; line-height: 1.8;">
          <li>Connect your first social account (Threads, Bluesky, Instagram, etc.)</li>
          <li>Create and schedule your first post</li>
          <li>Try the AI content generator for instant ideas</li>
          <li>Set up your posting schedule</li>
        </ol>
      </div>

      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/dashboard" style="${styles.button}">Go to Dashboard</a>
      </p>

      <div style="${styles.card}">
        <h2 style="${styles.h2}">💡 Pro Tip</h2>
        <p style="${styles.p}; margin-bottom: 0;">
          The best time to post varies by platform. Check your <a href="${baseUrl}/analytics" style="color: #c2410c;">Analytics</a>
          after a week to see when YOUR audience is most engaged.
        </p>
      </div>

      <p style="${styles.p}">
        Questions? Just hit reply - we read every email and we're here to help you succeed!
      </p>
      <p style="${styles.p}">
        Best,<br>
        The Sidecar Team
      </p>
    `, userId);

    const text = `
Welcome to Sidecar! 🚀

Hi ${userName},

Thanks for joining Sidecar! We're excited to help you take control of your social media presence across all your platforms from one simple dashboard.

🎯 QUICK START GUIDE
Get up and running in 5 minutes:
1. Connect your first social account (Threads, Bluesky, Instagram, etc.)
2. Create and schedule your first post
3. Try the AI content generator for instant ideas
4. Set up your posting schedule

Go to Dashboard: ${baseUrl}/dashboard

💡 Pro Tip
The best time to post varies by platform. Check your Analytics after a week to see when YOUR audience is most engaged.

Questions? Just hit reply - we read every email and we're here to help you succeed!

Best,
The Sidecar Team
    `;

    return {
      subject: 'Welcome to Sidecar! 🚀 Your Quick Start Guide',
      html,
      text,
    };
  },

  /**
   * Welcome Sequence - Day 1: Feature Highlight (AI Content)
   * Sent 24 hours after signup
   */
  welcomeSequenceDay1: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const userId = data.userId as string;

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Meet Your AI Content Assistant 🤖</h1>
      <p style="${styles.p}">Hi ${userName},</p>
      <p style="${styles.p}">
        Did you know Sidecar has built-in AI to help you create engaging content in seconds?
        Never stare at a blank screen again!
      </p>

      <div style="${styles.card}">
        <h2 style="${styles.h2}">✨ AI-Powered Features</h2>
        <p style="${styles.p}; margin-bottom: 15px;"><strong>1. Content Generator</strong></p>
        <p style="${styles.p}; margin-bottom: 15px;">
          Just describe your topic and get instant post ideas tailored to each platform.
          Perfect for when you're short on inspiration!
        </p>

        <p style="${styles.p}; margin-bottom: 15px;"><strong>2. Text Improvement</strong></p>
        <p style="${styles.p}; margin-bottom: 15px;">
          Already have a draft? Our AI can make it more engaging, fix typos,
          or adjust the tone to match your brand voice.
        </p>

        <p style="${styles.p}; margin-bottom: 0;"><strong>3. Smart Predictions</strong></p>
        <p style="${styles.p}; margin-bottom: 0;">
          Get engagement predictions and optimal posting time recommendations
          based on your audience data.
        </p>
      </div>

      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/queue" style="${styles.button}">Try AI Generator Now</a>
      </p>

      <div style="${styles.card}; background: #f8f7f4; border-left: 4px solid #10b981;">
        <p style="margin: 0; font-size: 14px; color: #44403c;">
          <strong>🎯 Quick Win:</strong> Try generating 5 posts for the week ahead.
          You can edit them, schedule them, and watch your engagement grow!
        </p>
      </div>

      <p style="${styles.p}">
        Best,<br>
        The Sidecar Team
      </p>
    `, userId);

    const text = `
Meet Your AI Content Assistant 🤖

Hi ${userName},

Did you know Sidecar has built-in AI to help you create engaging content in seconds? Never stare at a blank screen again!

✨ AI-POWERED FEATURES

1. Content Generator
Just describe your topic and get instant post ideas tailored to each platform. Perfect for when you're short on inspiration!

2. Text Improvement
Already have a draft? Our AI can make it more engaging, fix typos, or adjust the tone to match your brand voice.

3. Smart Predictions
Get engagement predictions and optimal posting time recommendations based on your audience data.

Try AI Generator: ${baseUrl}/queue

🎯 Quick Win: Try generating 5 posts for the week ahead. You can edit them, schedule them, and watch your engagement grow!

Best,
The Sidecar Team
    `;

    return {
      subject: '🤖 Never run out of content ideas again',
      html,
      text,
    };
  },

  /**
   * Welcome Sequence - Day 3: Social Proof / Success Story
   * Sent 72 hours after signup
   */
  welcomeSequenceDay3: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const userId = data.userId as string;

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">How Sarah Saved 10 Hours Per Week ⏰</h1>
      <p style="${styles.p}">Hi ${userName},</p>
      <p style="${styles.p}">
        I wanted to share a quick story about Sarah, a small business owner who was
        spending hours every day managing her social media accounts.
      </p>

      <div style="${styles.card}; background: #fff0e5; border: 1px solid #fbd3b6;">
        <p style="margin: 0 0 15px 0; font-size: 16px; color: #44403c; font-style: italic;">
          "Before Sidecar, I was logging into 5 different apps every day, manually posting the same content
          with tiny tweaks for each platform. It was exhausting and I was missing prime posting times."
        </p>
        <p style="margin: 0; font-size: 14px; color: #5c5650;">
          — Sarah M., E-commerce Owner
        </p>
      </div>

      <div style="${styles.card}">
        <h2 style="${styles.h2}">📊 Sarah's Results After 30 Days</h2>
        <div style="display: table; width: 100%; margin: 15px 0;">
          <div style="display: table-cell; width: 33%; text-align: center; padding: 10px;">
            <div style="font-size: 32px; font-weight: bold; color: #10b981;">10hrs</div>
            <div style="font-size: 14px; color: #5c5650;">Saved per week</div>
          </div>
          <div style="display: table-cell; width: 33%; text-align: center; padding: 10px;">
            <div style="font-size: 32px; font-weight: bold; color: #c2410c;">+45%</div>
            <div style="font-size: 14px; color: #5c5650;">More engagement</div>
          </div>
          <div style="display: table-cell; width: 33%; text-align: center; padding: 10px;">
            <div style="font-size: 32px; font-weight: bold; color: #f59e0b;">5x</div>
            <div style="font-size: 14px; color: #5c5650;">More consistent</div>
          </div>
        </div>
      </div>

      <div style="${styles.card}">
        <h2 style="${styles.h2}">🔑 Her Secret</h2>
        <ol style="margin: 0; padding-left: 20px; color: #44403c; line-height: 1.8;">
          <li>Batch-creates content once per week using AI assistance</li>
          <li>Schedules posts across all platforms at optimal times</li>
          <li>Uses Evergreen to automatically recycle top-performing content</li>
          <li>Checks analytics weekly instead of obsessively</li>
        </ol>
      </div>

      <p style="text-align: center; margin: 30px 0;">
        <a href="${baseUrl}/queue" style="${styles.button}">Start Scheduling Your Week</a>
      </p>

      <p style="${styles.p}; font-size: 14px; color: #5c5650; text-align: center;">
        Your success story could be next! 🚀
      </p>
    `, userId);

    const text = `
How Sarah Saved 10 Hours Per Week ⏰

Hi ${userName},

I wanted to share a quick story about Sarah, a small business owner who was spending hours every day managing her social media accounts.

"Before Sidecar, I was logging into 5 different apps every day, manually posting the same content with tiny tweaks for each platform. It was exhausting and I was missing prime posting times."
— Sarah M., E-commerce Owner

📊 SARAH'S RESULTS AFTER 30 DAYS
• 10 hours saved per week
• +45% more engagement
• 5x more consistent posting

🔑 Her Secret:
1. Batch-creates content once per week using AI assistance
2. Schedules posts across all platforms at optimal times
3. Uses Evergreen to automatically recycle top-performing content
4. Checks analytics weekly instead of obsessively

Start scheduling your week: ${baseUrl}/queue

Your success story could be next! 🚀
    `;

    return {
      subject: '⏰ How this user saved 10 hours per week',
      html,
      text,
    };
  },

  /**
   * Welcome Sequence - Day 7: Re-engagement
   * Sent 7 days after signup - check if they've connected accounts
   */
  welcomeSequenceDay7: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const userId = data.userId as string;
    const hasConnectedAccounts = data.hasConnectedAccounts as boolean || false;

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">${hasConnectedAccounts ? 'Great progress!' : 'Ready to connect your accounts?'} 🎯</h1>
      <p style="${styles.p}">Hi ${userName},</p>

      ${hasConnectedAccounts ? `
        <p style="${styles.p}">
          It's been a week since you joined Sidecar, and we're loving seeing you take control
          of your social media! You're already connected - that's awesome! 🎉
        </p>

        <div style="${styles.card}">
          <h2 style="${styles.h2}">📈 Take It to the Next Level</h2>
          <p style="${styles.p}; margin-bottom: 10px;">Here are some power-user features you might have missed:</p>
          <ul style="margin: 0; padding-left: 20px; color: #44403c; line-height: 1.8;">
            <li><strong>Evergreen Posts:</strong> Auto-recycle your best content</li>
            <li><strong>Bulk Scheduling:</strong> Plan weeks of content in minutes</li>
            <li><strong>Analytics Dashboard:</strong> See what's working (and what's not)</li>
            <li><strong>Link in Bio:</strong> Create a landing page for all your links</li>
          </ul>
        </div>

        <p style="text-align: center; margin: 30px 0;">
          <a href="${baseUrl}/analytics" style="${styles.button}">View Your Analytics</a>
        </p>
      ` : `
        <p style="${styles.p}">
          It's been a week since you joined Sidecar. We noticed you haven't connected
          any social accounts yet. Is something holding you back?
        </p>

        <div style="${styles.alert}">
          <h2 style="font-size: 18px; margin: 0 0 10px 0;">🤔 Common Concerns (We've Got You Covered!)</h2>
          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Q: Is it safe to connect my accounts?</strong></p>
          <p style="margin: 0 0 15px 0; font-size: 14px;">
            A: Absolutely! We use OAuth (the same secure method as "Login with Google").
            We NEVER see your password, and you can revoke access anytime.
          </p>

          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Q: Will it post without my approval?</strong></p>
          <p style="margin: 0 0 15px 0; font-size: 14px;">
            A: Never! Every post must be manually scheduled by you. We're here to help, not take over.
          </p>

          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Q: What if I want to disconnect?</strong></p>
          <p style="margin: 0; font-size: 14px;">
            A: One click in Settings. Your accounts, your control. Always.
          </p>
        </div>

        <p style="text-align: center; margin: 30px 0;">
          <a href="${baseUrl}/settings" style="${styles.button}">Connect Your First Account</a>
        </p>

        <div style="${styles.card}; background: #f8f7f4;">
          <p style="margin: 0; font-size: 14px; color: #44403c; text-align: center;">
            <strong>Still unsure?</strong> Reply to this email with your questions.
            Real humans read every response! 👋
          </p>
        </div>
      `}

      <p style="${styles.p}">
        Best,<br>
        The Sidecar Team
      </p>
    `, userId);

    const text = `
${hasConnectedAccounts ? 'Great progress!' : 'Ready to connect your accounts?'} 🎯

Hi ${userName},

${hasConnectedAccounts ? `
It's been a week since you joined Sidecar, and we're loving seeing you take control of your social media! You're already connected - that's awesome! 🎉

📈 TAKE IT TO THE NEXT LEVEL
Here are some power-user features you might have missed:
• Evergreen Posts: Auto-recycle your best content
• Bulk Scheduling: Plan weeks of content in minutes
• Analytics Dashboard: See what's working (and what's not)
• Link in Bio: Create a landing page for all your links

View your analytics: ${baseUrl}/analytics
` : `
It's been a week since you joined Sidecar. We noticed you haven't connected any social accounts yet. Is something holding you back?

🤔 COMMON CONCERNS (We've Got You Covered!)

Q: Is it safe to connect my accounts?
A: Absolutely! We use OAuth (the same secure method as "Login with Google"). We NEVER see your password, and you can revoke access anytime.

Q: Will it post without my approval?
A: Never! Every post must be manually scheduled by you. We're here to help, not take over.

Q: What if I want to disconnect?
A: One click in Settings. Your accounts, your control. Always.

Connect your first account: ${baseUrl}/settings

Still unsure? Reply to this email with your questions. Real humans read every response! 👋
`}

Best,
The Sidecar Team
    `;

    return {
      subject: hasConnectedAccounts ? '📈 You\'re doing great! Here\'s what\'s next' : '🎯 Quick question about your Sidecar account',
      html,
      text,
    };
  },

  /**
   * Welcome Sequence - Day 14: Upgrade Prompt
   * Sent 14 days after signup with clear benefits
   */
  welcomeSequenceDay14: (data: EmailTemplateData): EmailTemplate => {
    const userName = data.userName || 'there';
    const userId = data.userId as string;
    const isFreeTier = data.isFreeTier !== false; // default to true

    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Ready to Unlock the Full Power? ⚡</h1>
      <p style="${styles.p}">Hi ${userName},</p>
      <p style="${styles.p}">
        You've been using Sidecar for 2 weeks now! ${isFreeTier ?
          'We hope you\'re loving the free features.' :
          'Thank you for being a Pro member!'}
      </p>

      ${isFreeTier ? `
        <div style="${styles.card}; background: #c2410c; color: white;">
          <h2 style="font-size: 20px; color: white; margin: 0 0 15px 0;">🚀 Upgrade to Pro - Just $15/month</h2>
          <p style="color: rgba(255,255,255,0.9); margin: 0 0 10px 0;">Here's what you're missing:</p>
          <ul style="color: rgba(255,255,255,0.9); margin: 0 0 15px 0; padding-left: 20px; line-height: 1.8;">
            <li><strong>Unlimited Posts:</strong> Schedule as many posts as you want</li>
            <li><strong>All Platforms:</strong> Connect Telegram, Mastodon, Facebook, and more</li>
            <li><strong>Advanced Analytics:</strong> Deep insights into what's working</li>
            <li><strong>Evergreen Content:</strong> Auto-recycle your best posts</li>
            <li><strong>Priority Support:</strong> Get help when you need it</li>
          </ul>
          <p style="text-align: center; margin: 15px 0 0 0;">
            <a href="${baseUrl}/upgrade" style="display: inline-block; padding: 12px 24px; background-color: white; color: #c2410c; text-decoration: none; border-radius: 6px; font-weight: 600;">
              Upgrade to Pro Now
            </a>
          </p>
        </div>

        <div style="${styles.card}">
          <h2 style="${styles.h2}">💰 Pay for Itself in Saved Time</h2>
          <p style="${styles.p}; margin-bottom: 15px;">
            Most users save <strong>5-10 hours per week</strong> with Sidecar Pro.
            That's time you can spend:
          </p>
          <ul style="margin: 0; padding-left: 20px; color: #44403c; line-height: 1.8;">
            <li>Creating better content</li>
            <li>Growing your business</li>
            <li>Actually enjoying your life (remember that?)</li>
          </ul>
        </div>

        <p style="text-align: center; margin: 30px 0;">
          <a href="${baseUrl}/upgrade" style="${styles.button}; background-color: #c2410c;">
            Upgrade to Pro
          </a>
        </p>

        <p style="${styles.p}; font-size: 14px; color: #5c5650; text-align: center;">
          No commitment. Cancel anytime. 7-day money-back guarantee.
        </p>
      ` : `
        <div style="${styles.success}">
          <p style="margin: 0; font-size: 16px;">
            <strong>Thank you for being a Pro member!</strong> You're getting the most out of Sidecar.
          </p>
        </div>

        <div style="${styles.card}">
          <h2 style="${styles.h2}">🎯 Make the Most of Your Subscription</h2>
          <p style="${styles.p}; margin-bottom: 10px;">Here are some Pro features you might not be using yet:</p>
          <ul style="margin: 0; padding-left: 20px; color: #44403c; line-height: 1.8;">
            <li><strong>Evergreen Posts:</strong> Set and forget your best content</li>
            <li><strong>Advanced Analytics:</strong> Track engagement trends over time</li>
            <li><strong>Bulk Operations:</strong> Edit multiple posts at once</li>
            <li><strong>Custom Scheduling:</strong> Set different schedules per platform</li>
          </ul>
        </div>

        <p style="text-align: center; margin: 30px 0;">
          <a href="${baseUrl}/dashboard" style="${styles.button}">Explore Pro Features</a>
        </p>
      `}

      <p style="${styles.p}">
        Questions about features or billing? Just reply - we're here to help!
      </p>
      <p style="${styles.p}">
        Best,<br>
        The Sidecar Team
      </p>
    `, userId);

    const text = `
Ready to Unlock the Full Power? ⚡

Hi ${userName},

You've been using Sidecar for 2 weeks now! ${isFreeTier ?
  'We hope you\'re loving the free features.' :
  'Thank you for being a Pro member!'}

${isFreeTier ? `
🚀 UPGRADE TO PRO - JUST $15/MONTH

Here's what you're missing:
• Unlimited Posts: Schedule as many posts as you want
• All Platforms: Connect Telegram, Mastodon, Facebook, and more
• Advanced Analytics: Deep insights into what's working
• Evergreen Content: Auto-recycle your best posts
• Priority Support: Get help when you need it

💰 PAY FOR ITSELF IN SAVED TIME
Most users save 5-10 hours per week with Sidecar Pro. That's time you can spend:
• Creating better content
• Growing your business
• Actually enjoying your life (remember that?)

Upgrade to Pro: ${baseUrl}/upgrade

No commitment. Cancel anytime. 7-day money-back guarantee.
` : `
Thank you for being a Pro member! You're getting the most out of Sidecar.

🎯 MAKE THE MOST OF YOUR SUBSCRIPTION
Here are some Pro features you might not be using yet:
• Evergreen Posts: Set and forget your best content
• Advanced Analytics: Track engagement trends over time
• Bulk Operations: Edit multiple posts at once
• Custom Scheduling: Set different schedules per platform

Explore Pro features: ${baseUrl}/dashboard
`}

Questions about features or billing? Just reply - we're here to help!

Best,
The Sidecar Team
    `;

    return {
      subject: isFreeTier ? '⚡ Unlock Pro: Save 10 hours/week + 20% off' : '🎯 Getting the most from your Pro account',
      html,
      text,
    };
  },

  /**
   * Lead magnet email - Social Media Success Kit
   */
  leadMagnet: (data: EmailTemplateData): EmailTemplate => {
    const html = wrapTemplate(`
      <h1 style="${styles.h1}">Welcome! Your Social Media Success Kit is ready 🎉</h1>

      <p style="${styles.p}">
        Thanks for your interest in Sidecar! We're excited to share our Social Media Success Kit with you.
      </p>

      <p style="${styles.p}">
        This guide is packed with actionable strategies, templates, and tips to help you grow your social media presence across all platforms.
      </p>

      <div style="${styles.card}; background: #c2410c; text-align: center; padding: 30px;">
        <div style="background: white; border-radius: 12px; padding: 25px; display: inline-block;">
          <div style="font-size: 48px; margin-bottom: 15px;">📎</div>
          <h2 style="color: #c2410c; font-size: 20px; margin: 0 0 10px 0;">Social-Media-Success-Kit.pdf</h2>
          <p style="color: #5c5650; font-size: 14px; margin: 0;">
            See attached file below ↓
          </p>
        </div>
      </div>

      <p style="${styles.p}">
        Once you've had a chance to review the guide, we'd love to show you how Sidecar can help you put these strategies into action.
      </p>

      <div style="text-align: center; margin: 30px 0; padding: 20px; background: #c2410c; border-radius: 8px;">
        <p style="color: white; font-size: 18px; margin: 0 0 15px 0; font-weight: bold;">
          Ready to automate your social media?
        </p>
        <a href="${baseUrl}/login" style="${styles.button}; background-color: white; color: #c2410c;">
          Try Sidecar Free
        </a>
        <p style="color: rgba(255,255,255,0.8); font-size: 14px; margin: 15px 0 0 0;">
          Schedule posts, get AI suggestions, and track analytics - all in one place
        </p>
      </div>

      <p style="${styles.p}">
        Questions? Just reply to this email - we're here to help!
      </p>

      <p style="${styles.p}">
        Best,<br>
        The Sidecar Team
      </p>
    `);

    const text = `
Welcome! Your Social Media Success Kit is ready 🎉

Thanks for your interest in Sidecar! We're excited to share our Social Media Success Kit with you.

This guide is packed with actionable strategies, templates, and tips to help you grow your social media presence across all platforms.

📎 ATTACHED FILE: Social-Media-Success-Kit.pdf

Once you've had a chance to review the guide, we'd love to show you how Sidecar can help you put these strategies into action.

---

Ready to automate your social media?
Try Sidecar Free: ${baseUrl}/login

Schedule posts, get AI suggestions, and track analytics - all in one place.

Questions? Just reply to this email - we're here to help!

Best,
The Sidecar Team
    `;

    return {
      subject: 'Your Social Media Success Kit is ready 🎉',
      html,
      text,
    };
  },
};
