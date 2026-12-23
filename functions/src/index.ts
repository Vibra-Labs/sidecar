// Must stay first so other modules never see placeholder values
import './config/unsetSecrets';
import { onRequest } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineSecret, defineString } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import logger from './utils/logger';

// Force deployment update - v2.2 - BRAND DEBUG

// Define secrets
const sessionKey = defineSecret('SESSION_KEY');
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const openaiApiKey = defineSecret('OPENAI_API_KEY');
const threadsClientId = defineSecret('THREADS_CLIENT_ID');
const threadsClientSecret = defineSecret('THREADS_CLIENT_SECRET');
// Instagram secrets
const instagramAppId = defineSecret('INSTAGRAM_APP_ID');
const instagramAppSecret = defineSecret('INSTAGRAM_APP_SECRET');
// Facebook secrets (separate Meta app from Threads)
const facebookAppId = defineSecret('FACEBOOK_APP_ID');
const facebookAppSecret = defineSecret('FACEBOOK_APP_SECRET');
const facebookConfigId = defineSecret('FACEBOOK_CONFIG_ID');
// Stripe secrets (prod + test)
const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY');
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET');
const stripePriceMonthly = defineString('STRIPE_PRICE_MONTHLY');
const testStripeSecretKey = defineSecret('TEST_STRIPE_SECRET_KEY');
const testStripeWebhookSecret = defineSecret('TEST_STRIPE_WEBHOOK_SECRET');
// Slack alerts
const slackAlertWebhookUrl = defineSecret('SLACK_ALERT_WEBHOOK_URL');
// Email (Resend)
const resendApiKey = defineSecret('RESEND_API_KEY');
// Test price IDs as environment variables (not secrets since they're public)
const stripeTestPriceMonthly = defineString('STRIPE_TEST_PRICE_MONTHLY', { default: 'price_your_test_monthly' });
// OAuth allowed origins for postMessage security
const allowedOrigins = defineString('ALLOWED_ORIGINS', {
  default: 'http://localhost:3000,http://localhost:5173'
});
// Note: SALE_NAME and SALE_END_DATE are accessed directly via process.env in billing routes
import express from 'express';
import cors from 'cors';
import { FirestoreDAO } from './dao/firestore';
import { createAuthRoutes } from './routes/auth';
import { createThreadsRoutes } from './routes/threads';
import { createAccountsRoutes } from './routes/accounts';
import { createPostsRoutes } from './routes/posts';
import { createAnalysisRoutes } from './routes/analysis';
import { createAnalyticsRoutes } from './routes/analytics';
import { createCleanupRoutes } from './routes/cleanup';
import { createDebugRoutes } from './routes/debug';
import { createBillingRoutes } from './routes/billing';
import { createAdminRoutes } from './routes/admin';
import { createBrandRoutes } from './routes/brand';
// import { createBrandKitRoutes } from './routes/brandkit'; // TODO: Fix BrandKit DAO methods
import { createAiRoutes } from './routes/ai';
import { createPublicToolsRoutes } from './routes/publicTools';
import { createBlueskyRoutes } from './routes/bluesky';
import { createInstagramRoutes } from './routes/instagram';
import { createFacebookRoutes } from './routes/facebook';
import { createMastodonRoutes } from './routes/mastodon';
import { createTelegramRoutes } from './routes/telegram';
import { createReferralRoutes } from './routes/referral';
import { createFeedbackRoutes } from './routes/feedback';
import { createBrandSetsRoutes } from './routes/brandSets';
import { createEvergreenRoutes } from './routes/evergreen';
import { createPredictionsRoutes } from './routes/predictions';
import { createMediaRoutes } from './routes/media';
import { createNotificationsRoutes } from './routes/notifications';
import { createLinkInBioRoutes } from './routes/linkInBio';
import { createEmailPreferencesRoutes } from './routes/emailPreferences';
import { initializeEmailService } from './services/emailService';
import { apiSecurityHeaders } from './middleware/securityHeaders';
import { createAppCheckMiddleware } from './middleware/appCheck';
import { TRUSTED_PROXIES } from './utils/trustedProxies';
export { stripeWebhook, stripewebhooktest } from './stripe/webhook';
export { publishScheduledPosts } from './scheduler/publisher';
export { scanRecyclingQueue } from './scheduler/recyclingScanner';
export { trackFollowersDaily } from './scheduler/followerTracker';
export { sendWeeklyWrapupEmails } from './scheduler/weeklyWrapup';
export { processEmailQueue } from './scheduler/emailSequenceProcessor';
export { refreshExpiringTokens } from './scheduler/tokenRefresher';
export { checkUserProvisioning, applyProvisioningToUser } from './triggers/userProvisioningSimple';
export { onUserCreated } from './triggers/userCreatedAlert';

// Set global options for all functions
setGlobalOptions({
  region: 'us-central1',
  maxInstances: 10,
});

// Initialize Firebase Admin
admin.initializeApp();

const app = express();

// Trust only Google's front end / Firebase Hosting hops so req.ip is the real
// client and can't be spoofed via X-Forwarded-For (see utils/trustedProxies.ts)
app.set('trust proxy', TRUSTED_PROXIES);

// Middleware
// SECURITY: Improved CORS configuration
const allowedOriginsList = (process.env.ALLOWED_ORIGINS || allowedOrigins.value()).split(',').map(o => o.trim());

// Single CORS configuration for all endpoints
// Public endpoints don't require auth, but still restrict origins for security
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, Postman, etc.)
    if (!origin) {
      return callback(null, true);
    }

    // Check if origin is in allowed list
    if (allowedOriginsList.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      logger.warn(`CORS: Rejected origin ${origin}`);
      callback(null, false);
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-impersonation-session', 'X-Firebase-AppCheck'],
  exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
  maxAge: 86400,
  preflightContinue: false,
  optionsSuccessStatus: 204
}));

// SECURITY: Add security headers (CSP, X-Frame-Options, HSTS, etc.)
app.use(apiSecurityHeaders);

// SECURITY: Body parsing with size limits
// Skip body parsing for multipart requests (file uploads) - let multer handle those
app.use((req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    return next();
  }
  express.json({ limit: '10mb' })(req, res, next);
});
app.use((req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    return next();
  }
  express.urlencoded({ extended: true, limit: '10mb' })(req, res, next);
});

// SECURITY: Firebase App Check (APP_CHECK_MODE=off|monitor|enforce, default off)
app.use(createAppCheckMiddleware());

// Initialize DAO
const dao = new FirestoreDAO(admin.firestore());

// Routes (support both direct CF URL and Hosting /api rewrite)
app.use('/auth', createAuthRoutes(dao));
app.use('/threads', createThreadsRoutes(dao));
app.use('/accounts', createAccountsRoutes(dao));
app.use('/posts', createPostsRoutes(dao));
app.use('/analysis', createAnalysisRoutes(dao));
app.use('/ai', createAiRoutes(dao));
app.use('/analytics', createAnalyticsRoutes(dao));
app.use('/cleanup', createCleanupRoutes(dao));
app.use('/debug', createDebugRoutes(dao));
app.use('/billing', createBillingRoutes(dao));
app.use('/admin', createAdminRoutes(dao));
app.use('/brand', createBrandRoutes(dao));
// app.use('/brandkit', createBrandKitRoutes(dao)); // TODO: Fix BrandKit DAO methods
app.use('/bluesky', createBlueskyRoutes(dao));
app.use('/instagram', createInstagramRoutes(dao));
app.use('/facebook', createFacebookRoutes(dao));
app.use('/mastodon', createMastodonRoutes(dao));
app.use('/telegram', createTelegramRoutes(dao));
app.use('/referral', createReferralRoutes(dao));
app.use('/brand-sets', createBrandSetsRoutes(dao));
app.use('/evergreen', createEvergreenRoutes(dao));
app.use('/media', createMediaRoutes(dao));
app.use('/email-preferences', createEmailPreferencesRoutes(dao));

// Duplicate mounts under /api/* so Hosting rewrites work without path stripping
app.use('/api/auth', createAuthRoutes(dao));
app.use('/api/threads', createThreadsRoutes(dao));
app.use('/api/accounts', createAccountsRoutes(dao));
app.use('/api/posts', createPostsRoutes(dao));
app.use('/api/analysis', createAnalysisRoutes(dao));
app.use('/api/ai', createAiRoutes(dao));
app.use('/api/analytics', createAnalyticsRoutes(dao));
app.use('/api/cleanup', createCleanupRoutes(dao));
app.use('/api/debug', createDebugRoutes(dao));
app.use('/api/billing', createBillingRoutes(dao));
app.use('/api/admin', createAdminRoutes(dao));
app.use('/api/brand', createBrandRoutes(dao));
// app.use('/api/brandkit', createBrandKitRoutes(dao)); // TODO: Fix BrandKit DAO methods
app.use('/api/bluesky', createBlueskyRoutes(dao));
app.use('/api/instagram', createInstagramRoutes(dao));
app.use('/api/facebook', createFacebookRoutes(dao));
app.use('/api/mastodon', createMastodonRoutes(dao));
app.use('/api/telegram', createTelegramRoutes(dao));
app.use('/api/referral', createReferralRoutes(dao));
app.use('/api/brand-sets', createBrandSetsRoutes(dao));
app.use('/api/evergreen', createEvergreenRoutes(dao));
app.use('/api/media', createMediaRoutes(dao));
app.use('/feedback', createFeedbackRoutes(dao));
app.use('/api/feedback', createFeedbackRoutes(dao));
app.use('/predictions', createPredictionsRoutes(dao));
app.use('/api/predictions', createPredictionsRoutes(dao));
app.use('/public-tools', createPublicToolsRoutes(dao));
app.use('/api/public-tools', createPublicToolsRoutes(dao));
app.use('/notifications', createNotificationsRoutes(dao));
app.use('/api/notifications', createNotificationsRoutes(dao));
app.use('/link-in-bio', createLinkInBioRoutes(dao));
app.use('/api/link-in-bio', createLinkInBioRoutes(dao));
app.use('/email-preferences', createEmailPreferencesRoutes(dao));
app.use('/api/email-preferences', createEmailPreferencesRoutes(dao));

logger.info('🚀 Express app initialized');

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Export the Express app as a Firebase Function v2
export const api = onRequest({
  timeoutSeconds: 300, // 5 minutes
  memory: '1GiB',
  maxInstances: 100,
  concurrency: 80,
  secrets: [
    sessionKey,
    geminiApiKey,
    openaiApiKey,
    threadsClientId,
    threadsClientSecret,
    instagramAppId,
    instagramAppSecret,
    facebookAppId,
    facebookAppSecret,
    facebookConfigId,
    stripeSecretKey,
    stripeWebhookSecret,
    testStripeSecretKey,
    testStripeWebhookSecret,
    slackAlertWebhookUrl,
    resendApiKey,
  ],
}, app);
