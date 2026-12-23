import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO, BrandSetChannelType } from '../dao/firestore';
import { FacebookAPIClient } from '../clients/facebookClient';
import { generateState } from '../utils/oauth';
import { authRateLimit, standardRateLimit } from '../middleware/rateLimiter';
import { sanitizeError } from '../utils/errorSanitizer';
import { encrypt } from '../utils/crypto';
import logger from '../utils/logger';

// Allowed origins for postMessage - restrict to your app domains
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:5173')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

// Get the primary origin for postMessage (first in the list, typically production)
function getPostMessageOrigin(): string {
  return ALLOWED_ORIGINS[0] || '*';
}

/**
 * Escape HTML special characters to prevent XSS attacks
 */
function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// CSP header for HTML responses - prevents XSS and other attacks
const CSP_HEADER = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'";

// Helper function to create error pages that close popup
function createErrorPage(title: string, message: string): string {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const targetOrigin = getPostMessageOrigin();

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Authentication Error</title>
      <meta http-equiv="Content-Security-Policy" content="${CSP_HEADER}">
    </head>
    <body>
      <div style="text-align: center; padding: 40px; font-family: Arial, sans-serif;">
        <h1 style="color: red;">❌ ${safeTitle}</h1>
        <p>${safeMessage}</p>
        <p id="message">This window will close automatically...</p>
      </div>
      <script>
        if (window.opener) {
          window.opener.postMessage({
            type: 'FACEBOOK_AUTH_ERROR',
            error: ${JSON.stringify(safeTitle)},
            message: ${JSON.stringify(safeMessage)}
          }, ${JSON.stringify(targetOrigin)});
          setTimeout(() => window.close(), 2000);
        } else {
          document.getElementById('message').textContent = 'Redirecting back to app...';
          setTimeout(() => {
            window.location.href = '/app/dashboard?auth_error=' + encodeURIComponent(${JSON.stringify(safeTitle + ': ' + safeMessage)});
          }, 3000);
        }
      </script>
    </body>
    </html>
  `;
}

/**
 * Helper to validate Facebook token is not expired
 * Returns error response info or null if valid
 */
async function validateTokenNotExpired(dao: FirestoreDAO, userId: string): Promise<{
  valid: boolean;
  userToken?: any;
  error?: { code: string; message: string; status: number };
}> {
  const userToken = await dao.getFacebookUserToken(userId);

  if (!userToken) {
    return { valid: false, error: { code: 'NO_TOKEN', message: 'Facebook not connected', status: 400 } };
  }

  // Check if token is expired or will expire within 24 hours (proactive warning)
  const now = new Date();
  const expirationWarningTime = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  if (userToken.expiresAt <= now) {
    return {
      valid: false,
      error: { code: 'TOKEN_EXPIRED', message: 'Facebook token expired. Please reconnect your Facebook account.', status: 401 }
    };
  }

  if (userToken.expiresAt <= expirationWarningTime) {
    logger.warn(`Facebook token for user ${userId} expires soon: ${userToken.expiresAt.toISOString()}`);
  }

  return { valid: true, userToken };
}

export function createFacebookRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const facebookClient = new FacebookAPIClient();

  /**
   * POST /facebook/connect
   * Start Facebook OAuth flow for Pages permissions
   * Required permissions: pages_manage_posts, pages_read_engagement, pages_show_list
   */
  router.post('/connect', authRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const { redirectUri } = req.body;
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;

      if (!redirectUri) {
        res.status(400).json({ code: 'MISSING_REDIRECT_URI', message: 'redirectUri is required' });
        return;
      }

      // Check account limits before starting OAuth
      const limits = await dao.getChannelAccountLimits(userId, 'facebook');
      if (!limits.canAddMore) {
        res.status(400).json({
          code: 'ACCOUNT_LIMIT_REACHED',
          message: limits.current >= limits.limit
            ? `You've reached your account limit (${limits.limit}). ${limits.limit === 1 ? 'Upgrade to Premium for multiple accounts.' : ''}`
            : 'Cannot add more accounts at this time.'
        });
        return;
      }

      // Facebook uses a DIFFERENT Meta app than Threads
      const clientId = process.env.FACEBOOK_APP_ID;
      const configId = process.env.FACEBOOK_CONFIG_ID;

      if (!clientId) {
        res.status(500).json({ code: 'CONFIG_ERROR', message: 'Facebook App ID not configured' });
        return;
      }

      if (!configId) {
        res.status(500).json({ code: 'CONFIG_ERROR', message: 'Facebook configuration ID not configured' });
        return;
      }

      const state = generateState();

      // Store OAuth state
      await dao.saveOAuthState({
        state,
        codeVerifier: '', // Facebook doesn't use PKCE
        uid: userId,
        redirectUri,
        createdAt: new Date(),
      }, 'facebook');

      // Facebook Pages permissions for publishing
      // NOTE: For Facebook Login for Business, we only need Pages permissions
      // public_profile and email are NOT valid for business login
      const scopes = [
        'pages_show_list',        // Required: List user's pages
        'pages_read_engagement',  // Required: Read page engagement metrics
        'pages_manage_posts',     // Required: Publish posts to pages
        'pages_read_user_content', // Read user content on pages
        // Additional permissions for future features:
        // 'pages_manage_metadata', // For Stories
        // 'publish_video',         // For Reels
      ];

      // Facebook Login for Business requires config_id
      const authorizationUrl = `https://www.facebook.com/v21.0/dialog/oauth`
        + `?client_id=${clientId}`
        + `&redirect_uri=${encodeURIComponent(redirectUri)}`
        + `&config_id=${configId}`
        + `&scope=${encodeURIComponent(scopes.join(','))}`
        + `&response_type=code`
        + `&state=${state}`;

      logger.info('=== FACEBOOK OAUTH START ===');
      logger.info('User:', userId);
      logger.info('Scopes:', scopes.join(', '));
      logger.info('Auth URL:', authorizationUrl);

      res.json({ authorizationUrl });
    } catch (error) {
      logger.error('Facebook auth start error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Failed to start authorization' });
    }
  });

  /**
   * GET /facebook/callback
   * Handle OAuth callback and token exchange
   */
  router.get('/callback', authRateLimit, async (req, res): Promise<void> => {
    try {
      logger.info('=== FACEBOOK OAUTH CALLBACK ===');
      logger.info('Query params:', req.query);

      // Check for error in query params
      if (req.query.error) {
        logger.error('OAuth error from Facebook:', req.query.error, req.query.error_description);
        res.send(createErrorPage('OAuth Error', `${req.query.error}: ${req.query.error_description || 'Unknown error'}`));
        return;
      }

      const { code, state } = req.query;

      if (!code || !state) {
        logger.error('Missing code or state');
        res.send(createErrorPage('Missing Parameters', 'Authorization code or state missing'));
        return;
      }

      // Get stored OAuth state
      const oauthState = await dao.getOAuthState(String(state), 'facebook');
      if (!oauthState) {
        logger.error('Invalid or expired state');
        res.send(createErrorPage('Invalid State', 'OAuth state is invalid or expired'));
        return;
      }

      // SECURITY: Delete state immediately to prevent replay attacks
      // This must happen before any other processing to ensure one-time use
      await dao.deleteOAuthState(String(state), 'facebook');

      // Facebook uses a DIFFERENT Meta app than Threads (different app ID and secret)
      const clientId = process.env.FACEBOOK_APP_ID;
      const clientSecret = process.env.FACEBOOK_APP_SECRET;

      if (!clientId || !clientSecret) {
        logger.error('Missing Facebook credentials');
        res.send(createErrorPage('Configuration Error', 'Server configuration error'));
        return;
      }

      // Exchange code for access token
      logger.info('=== TOKEN EXCHANGE DEBUG ===');
      logger.info('client_id:', clientId);
      logger.info('client_secret length:', clientSecret?.length || 0);
      logger.info('redirect_uri:', oauthState.redirectUri);
      logger.info('code length:', String(code).length);

      const tokenUrl = `https://graph.facebook.com/v21.0/oauth/access_token`;
      const tokenParams = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: String(code),
        redirect_uri: oauthState.redirectUri,
      });

      logger.info('Token URL:', tokenUrl);
      const tokenResponse = await fetch(`${tokenUrl}?${tokenParams.toString()}`);

      if (!tokenResponse.ok) {
        const errorText = await tokenResponse.text();
        logger.error('Token exchange failed:', tokenResponse.status, errorText);
        res.send(createErrorPage('Token Exchange Failed', 'Failed to exchange authorization code'));
        return;
      }

      const tokenData = await tokenResponse.json();
      logger.info('Token exchange successful');

      // Exchange for long-lived token (60 days)
      logger.info('Exchanging for long-lived token...');
      let longLivedTokenData;
      try {
        longLivedTokenData = await facebookClient.exchangeForLongLivedToken(
          tokenData.access_token,
          clientId,
          clientSecret
        );
        logger.info('Long-lived token exchange successful');
      } catch (error) {
        logger.error('Long-lived token exchange failed:', error);
        // Fall back to short-lived token
        longLivedTokenData = {
          accessToken: tokenData.access_token,
          expiresIn: tokenData.expires_in || 3600,
        };
      }

      const expiresAt = new Date(Date.now() + longLivedTokenData.expiresIn * 1000);

      // Get user info
      const userInfo = await facebookClient.getMe(longLivedTokenData.accessToken);
      logger.info('User info retrieved:', userInfo.name);

      // Check granted permissions
      const grantedPermissions = await facebookClient.getGrantedPermissions(longLivedTokenData.accessToken);
      logger.info('=== GRANTED PERMISSIONS ===');
      logger.info('Permissions:', grantedPermissions.join(', '));

      // Verify required permissions were granted
      const requiredPermissions = ['pages_show_list', 'pages_manage_posts'];
      const missingPermissions = requiredPermissions.filter(p => !grantedPermissions.includes(p));

      if (missingPermissions.length > 0) {
        logger.error('Missing required permissions:', missingPermissions);
        res.send(createErrorPage(
          'Missing Permissions',
          `The following permissions are required but were not granted: ${missingPermissions.join(', ')}. Please try again and accept all requested permissions.`
        ));
        return;
      }

      // Get user's pages via /me/accounts (direct page roles)
      let pages = await facebookClient.getUserPages(longLivedTokenData.accessToken);
      logger.info(`Found ${pages.length} pages from /me/accounts`);

      // Fallback: try fetching pages through Business Manager API
      // This handles pages managed through Facebook Business Suite where the user
      // may not have a direct role on the page but manages it via their business
      if (pages.length === 0) {
        logger.info('No pages from /me/accounts, trying Business Manager API as fallback...');
        pages = await facebookClient.getUserBusinessPages(longLivedTokenData.accessToken);
        logger.info(`Found ${pages.length} pages from Business Manager API`);
      }

      if (pages.length === 0) {
        logger.error('No pages returned from either /me/accounts or Business Manager API');
        logger.error('This could mean: (1) User has no pages, (2) User is not an admin/editor of their pages, (3) App is in dev mode and pages are not test pages, (4) Business Suite pages require business_management permission');
        res.send(createErrorPage(
          'No Manageable Pages Found',
          'No Facebook Pages were found where you have admin or editor access. This can happen if your page is managed through Business Suite. To fix this: (1) Go to your Facebook Page Settings and ensure your personal account has an Admin or Editor role directly on the page (not just through Business Suite), OR (2) Create a new Facebook Page at facebook.com/pages/create. If the issue persists, try disconnecting and reconnecting with the Facebook account that directly manages the page.'
        ));
        return;
      }

      // Store user token and pages info
      // Note: email may be undefined for Facebook Login for Business
      await dao.saveFacebookUserToken(
        oauthState.uid,
        {
          facebookUserId: userInfo.id,
          name: userInfo.name,
          email: userInfo.email || '',
          accessToken: longLivedTokenData.accessToken,
          expiresAt,
        }
      );

      // Store all pages using batch write for efficiency (fixes N+1 query)
      // Document ID format: {userId}_{pageId} to match DAO methods
      const batch = dao.createBatch();
      const pagesCollection = dao.getFacebookPagesCollection(oauthState.uid);

      for (const page of pages) {
        const docId = `${oauthState.uid}_${page.id}`;
        const pageDoc = pagesCollection.doc(docId);
        batch.set(pageDoc, {
          userId: oauthState.uid,
          pageId: page.id,
          name: page.name,
          accessToken: encrypt(page.accessToken),
          category: page.category,
          pictureUrl: page.pictureUrl,
          isPrimary: pages.indexOf(page) === 0, // First page is primary by default
          status: 'active',
          connectedAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        }, { merge: true });
      }

      await batch.commit();

      logger.info('Facebook OAuth flow completed successfully');
      logger.info('Pages connected:', pages.map(p => p.name).join(', '));

      // Return success page with CSP and secure postMessage
      const pageList = escapeHtml(pages.map(p => p.name).join(', '));
      const targetOrigin = getPostMessageOrigin();
      res.send(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Facebook Connected</title>
          <meta http-equiv="Content-Security-Policy" content="${CSP_HEADER}">
        </head>
        <body>
          <div style="text-align: center; padding: 40px; font-family: Arial, sans-serif;">
            <h1 style="color: green;">✅ Facebook Connected!</h1>
            <p>Connected ${pages.length} page(s): <strong>${pageList}</strong></p>
            <p id="message">This window will close automatically...</p>
          </div>
          <script>
            if (window.opener) {
              window.opener.postMessage({
                type: 'FACEBOOK_AUTH_SUCCESS',
                pages: ${JSON.stringify(pages.map(p => ({ id: p.id, name: p.name })))},
                pageCount: ${pages.length}
              }, ${JSON.stringify(targetOrigin)});
              setTimeout(() => window.close(), 1500);
            } else {
              document.getElementById('message').textContent = 'Redirecting to dashboard...';
              setTimeout(() => {
                window.location.href = '/app/dashboard?facebook_auth=success';
              }, 1500);
            }
          </script>
        </body>
        </html>
      `);

    } catch (error: any) {
      logger.error('Facebook OAuth callback error:', error);
      res.send(createErrorPage('Authentication Failed', 'An unexpected error occurred. Please try again.'));
    }
  });

  /**
   * GET /facebook/pages
   * Get user's connected Facebook Pages
   */
  router.get('/pages', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const allPages = await dao.getUserFacebookPages(userId);
      // Filter out disconnected pages - only show active pages to the user
      const pages = allPages.filter(page => page.status !== 'disconnected');
      const limits = await dao.getChannelAccountLimits(userId, 'facebook');

      res.json({
        pages: pages.map(page => ({
          id: page.pageId,
          name: page.name,
          category: page.category,
          pictureUrl: page.pictureUrl,
          isPrimary: page.isPrimary,
          status: page.status,
          connectedAt: page.connectedAt,
        })),
        count: pages.length,
        limits: {
          current: limits.current,
          limit: limits.limit,
          canAddMore: limits.canAddMore,
        },
      });
    } catch (error) {
      logger.error('Get pages error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Failed to get pages' });
    }
  });

  /**
   * POST /facebook/pages/:pageId/set-primary
   * Set a page as the primary page
   */
  router.post('/pages/:pageId/set-primary', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      await dao.setPrimaryFacebookPage(userId, pageId);

      res.json({ success: true, message: 'Primary page updated' });
    } catch (error) {
      logger.error('Set primary page error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Failed to set primary page' });
    }
  });

  /**
   * DELETE /facebook/pages/:pageId
   * Disconnect a Facebook Page
   */
  router.delete('/pages/:pageId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      await dao.removeFacebookPage(userId, pageId);

      // Clean up brand set slot reference if this page was assigned
      try {
        await dao.cleanupBrandSetSlotForDeletedAccount(userId, pageId, 'facebook' as BrandSetChannelType);
      } catch (cleanupError) {
        logger.warn(`Failed to cleanup brand set slot for Facebook page ${pageId}:`, cleanupError);
      }

      res.json({ success: true, message: 'Page disconnected' });
    } catch (error: any) {
      logger.error('Remove Facebook page error:', error.message);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: error.message || 'Failed to disconnect page' });
    }
  });

  /**
   * POST /facebook/pages/:pageId/refresh-token
   * Refresh page access token
   */
  router.post('/pages/:pageId/refresh-token', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      // Get user's long-lived token
      const userToken = await dao.getFacebookUserToken(userId);
      if (!userToken) {
        res.status(400).json({ code: 'NO_TOKEN', message: 'Facebook not connected' });
        return;
      }

      // Check if token is still valid
      if (userToken.expiresAt <= new Date()) {
        res.status(400).json({
          code: 'TOKEN_EXPIRED',
          message: 'Facebook token expired. Please reconnect your Facebook account.'
        });
        return;
      }

      // Get fresh page token
      const newPageToken = await facebookClient.getPageAccessToken(pageId, userToken.accessToken);

      // Update stored token
      await dao.updateFacebookPageToken(userId, pageId, newPageToken);

      res.json({ success: true, message: 'Token refreshed' });
    } catch (error) {
      logger.error('Refresh token error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Failed to refresh token' });
    }
  });

  /**
   * POST /facebook/pages/:pageId/sync-followers
   * Sync page followers count from Facebook API
   * Requires pages_read_engagement permission
   */
  router.post('/pages/:pageId/sync-followers', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      // Validate token before making API calls
      const tokenValidation = await validateTokenNotExpired(dao, userId);
      if (!tokenValidation.valid && tokenValidation.error) {
        res.status(tokenValidation.error.status).json({
          code: tokenValidation.error.code,
          message: tokenValidation.error.message
        });
        return;
      }

      const page = await dao.getFacebookPage(userId, pageId);
      if (!page) {
        res.status(404).json({ code: 'PAGE_NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Fetch followers count from Facebook
      const followersCount = await facebookClient.getPageFollowers(pageId, page.accessToken);

      // Update the page record with followers count
      await dao.updateFacebookPageFollowers(userId, pageId, followersCount);

      res.json({
        success: true,
        pageId,
        followersCount,
        syncedAt: new Date().toISOString()
      });
    } catch (error: any) {
      logger.error('Sync followers error:', error);

      if (error.message === 'FACEBOOK_TOKEN_EXPIRED') {
        res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Facebook token expired. Please reconnect your account.' });
        return;
      }
      if (error.message === 'FACEBOOK_INSUFFICIENT_PERMISSIONS') {
        res.status(403).json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'Missing required Facebook permissions (pages_read_engagement)' });
        return;
      }

      res.status(500).json({ code: 'INTERNAL_ERROR', message: error.message || 'Failed to sync followers' });
    }
  });

  /**
   * GET /facebook/pages/:pageId/insights
   * Get page insights/analytics
   */
  router.get('/pages/:pageId/insights', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;
      const period = (req.query.period as 'day' | 'week' | 'days_28') || 'day';

      // Validate token before making API calls
      const tokenValidation = await validateTokenNotExpired(dao, userId);
      if (!tokenValidation.valid && tokenValidation.error) {
        res.status(tokenValidation.error.status).json({
          code: tokenValidation.error.code,
          message: tokenValidation.error.message
        });
        return;
      }

      const page = await dao.getFacebookPage(userId, pageId);
      if (!page) {
        res.status(404).json({ code: 'PAGE_NOT_FOUND', message: 'Page not found' });
        return;
      }

      const insights = await facebookClient.getPageInsights(
        pageId,
        page.accessToken,
        ['page_fans', 'page_engaged_users', 'page_impressions', 'page_post_engagements'],
        period
      );

      res.json({ insights, pageId, period });
    } catch (error: any) {
      logger.error('Get insights error:', error);

      // Handle specific Facebook API errors
      if (error.message === 'FACEBOOK_TOKEN_EXPIRED') {
        res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Facebook token expired. Please reconnect your account.' });
        return;
      }
      if (error.message === 'FACEBOOK_INSUFFICIENT_PERMISSIONS') {
        res.status(403).json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'Missing required Facebook permissions (pages_read_engagement)' });
        return;
      }
      if (error.message === 'FACEBOOK_RATE_LIMITED') {
        res.status(429).json({ code: 'RATE_LIMITED', message: 'Facebook API rate limit exceeded. Please try again later.' });
        return;
      }

      res.status(500).json({ code: 'INTERNAL_ERROR', message: error.message || 'Failed to get insights' });
    }
  });

  /**
   * GET /facebook/pages/:pageId/posts
   * Get posts from a Facebook Page (exercises pages_read_user_content permission)
   */
  router.get('/pages/:pageId/posts', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      // Strict number validation for limit parameter
      const rawLimit = req.query.limit;
      let limit = 100; // default
      if (rawLimit !== undefined) {
        if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit)) {
          res.status(400).json({ code: 'INVALID_LIMIT', message: 'limit must be a positive integer' });
          return;
        }
        limit = Math.min(parseInt(rawLimit, 10), 100);
        if (limit < 1) {
          res.status(400).json({ code: 'INVALID_LIMIT', message: 'limit must be between 1 and 100' });
          return;
        }
      }

      // Validate token before making API calls
      const tokenValidation = await validateTokenNotExpired(dao, userId);
      if (!tokenValidation.valid && tokenValidation.error) {
        res.status(tokenValidation.error.status).json({
          code: tokenValidation.error.code,
          message: tokenValidation.error.message
        });
        return;
      }

      const page = await dao.getFacebookPage(userId, pageId);
      if (!page) {
        res.status(404).json({ code: 'PAGE_NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Fetch posts from Facebook Graph API
      // This uses pages_read_user_content permission
      const posts = await facebookClient.getPagePosts(pageId, page.accessToken, limit);

      res.json({
        posts,
        pageId,
        count: posts.length
      });
    } catch (error: any) {
      logger.error('Get page posts error:', error);

      // Handle specific Facebook API errors
      if (error.message === 'FACEBOOK_TOKEN_EXPIRED') {
        res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Facebook token expired. Please reconnect your account.' });
        return;
      }
      if (error.message === 'FACEBOOK_INSUFFICIENT_PERMISSIONS') {
        res.status(403).json({ code: 'INSUFFICIENT_PERMISSIONS', message: 'Missing required Facebook permissions (pages_read_user_content)' });
        return;
      }
      if (error.message === 'FACEBOOK_RATE_LIMITED') {
        res.status(429).json({ code: 'RATE_LIMITED', message: 'Facebook API rate limit exceeded. Please try again later.' });
        return;
      }

      res.status(500).json({ code: 'INTERNAL_ERROR', message: error.message || 'Failed to get page posts' });
    }
  });

  /**
   * POST /facebook/pages/:pageId/test-publish
   * Test publish endpoint for App Review - creates and immediately deletes a test post
   * Exercises: pages_manage_posts permission
   */
  router.post('/pages/:pageId/test-publish', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      // Validate token
      const tokenValidation = await validateTokenNotExpired(dao, userId);
      if (!tokenValidation.valid && tokenValidation.error) {
        res.status(tokenValidation.error.status).json({
          code: tokenValidation.error.code,
          message: tokenValidation.error.message
        });
        return;
      }

      const page = await dao.getFacebookPage(userId, pageId);
      if (!page) {
        res.status(404).json({ code: 'PAGE_NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Create a test post (unpublished/scheduled far in future so it doesn't actually appear)
      logger.info(`📘 Test publish to page ${page.name} for App Review`);
      const testMessage = `[Sidecar App Review Test - ${new Date().toISOString()}] This is a test post to verify pages_manage_posts permission.`;

      // Publish as unpublished (draft) post - won't appear on page
      const result = await facebookClient.publishPost(pageId, page.accessToken, testMessage, {
        published: false,
      });

      logger.info(`✅ Test post created (unpublished): ${result.postId}`);

      res.json({
        success: true,
        message: 'Test post created successfully (unpublished draft)',
        postId: result.postId,
        permission: 'pages_manage_posts',
        note: 'This post was created as an unpublished draft and will not appear on your page timeline.'
      });
    } catch (error: any) {
      logger.error('Test publish error:', error);
      if (error.message === 'FACEBOOK_TOKEN_EXPIRED') {
        res.status(401).json({ code: 'TOKEN_EXPIRED', message: 'Facebook token expired' });
        return;
      }
      res.status(500).json({ code: 'INTERNAL_ERROR', message: error.message || 'Failed to create test post' });
    }
  });

  /**
   * POST /facebook/pages/:pageId/exercise-permissions
   * Exercise all Facebook permissions for App Review testing
   * This endpoint triggers API calls for: pages_read_user_content, pages_read_engagement
   */
  router.post('/pages/:pageId/exercise-permissions', standardRateLimit, requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      // Validate token
      const tokenValidation = await validateTokenNotExpired(dao, userId);
      if (!tokenValidation.valid && tokenValidation.error) {
        res.status(tokenValidation.error.status).json({
          code: tokenValidation.error.code,
          message: tokenValidation.error.message
        });
        return;
      }

      const page = await dao.getFacebookPage(userId, pageId);
      if (!page) {
        res.status(404).json({ code: 'PAGE_NOT_FOUND', message: 'Page not found' });
        return;
      }

      const results: any = {
        pageId,
        pageName: page.name,
        permissionsExercised: [],
        apiCalls: [],
        timestamp: new Date().toISOString(),
      };

      // 1. Exercise pages_read_user_content - Get page posts
      logger.info(`📘 [App Review] Fetching posts for page ${page.name}`);
      try {
        const posts = await facebookClient.getPagePosts(pageId, page.accessToken, 10, false);
        results.permissionsExercised.push('pages_read_user_content');
        results.apiCalls.push({
          permission: 'pages_read_user_content',
          endpoint: `GET /${pageId}/posts`,
          success: true,
          postCount: posts.length,
        });
        results.posts = posts.slice(0, 3).map(p => ({ id: p.id, message: p.message?.substring(0, 50) }));
      } catch (err: any) {
        results.apiCalls.push({
          permission: 'pages_read_user_content',
          endpoint: `GET /${pageId}/posts`,
          success: false,
          error: err.message,
        });
      }

      // 2. Exercise pages_read_engagement - Get followers count
      logger.info(`📘 [App Review] Fetching followers count for page ${page.name}`);
      try {
        const followersCount = await facebookClient.getPageFollowers(pageId, page.accessToken);
        results.permissionsExercised.push('pages_read_engagement (followers)');
        results.apiCalls.push({
          permission: 'pages_read_engagement',
          endpoint: `GET /${pageId}?fields=followers_count`,
          success: true,
          followersCount,
        });
        results.followersCount = followersCount;
      } catch (err: any) {
        results.apiCalls.push({
          permission: 'pages_read_engagement',
          endpoint: `GET /${pageId}?fields=followers_count`,
          success: false,
          error: err.message,
        });
      }

      // 3. Exercise pages_read_engagement - Get post engagement (if we have posts)
      if (results.posts && results.posts.length > 0) {
        const testPostId = results.posts[0].id;
        logger.info(`📘 [App Review] Fetching engagement for post ${testPostId}`);
        try {
          const engagement = await facebookClient.getPostEngagement(testPostId, page.accessToken);
          results.permissionsExercised.push('pages_read_engagement (post metrics)');
          results.apiCalls.push({
            permission: 'pages_read_engagement',
            endpoint: `GET /${testPostId}?fields=likes.summary(true),comments.summary(true),shares`,
            success: true,
            engagement,
          });
          results.sampleEngagement = engagement;
        } catch (err: any) {
          results.apiCalls.push({
            permission: 'pages_read_engagement',
            endpoint: `GET /${testPostId}?fields=...`,
            success: false,
            error: err.message,
          });
        }
      }

      logger.info(`✅ [App Review] Permissions exercised: ${results.permissionsExercised.join(', ')}`);

      res.json({
        success: true,
        message: 'Permissions exercised successfully for App Review',
        ...results,
        note: 'For pages_manage_posts, use the test-publish endpoint or schedule a post through the app.',
      });
    } catch (error: any) {
      logger.error('Exercise permissions error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: error.message || 'Failed to exercise permissions' });
    }
  });

  /**
   * GET /facebook/debug-token
   * Debug Facebook token configuration
   */
  router.get('/debug-token', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId: string = authReq.effectiveUserId || authReq.user.uid;
      const userToken = await dao.getFacebookUserToken(userId);

      if (!userToken) {
        res.json({ connected: false, message: 'No Facebook token found' });
        return;
      }

      // Facebook uses a DIFFERENT Meta app than Threads (different app ID and secret)
      const clientId = process.env.FACEBOOK_APP_ID;
      const clientSecret = process.env.FACEBOOK_APP_SECRET;

      if (!clientId || !clientSecret) {
        res.json({ connected: true, error: 'Missing app credentials for debug' });
        return;
      }

      const appAccessToken = `${clientId}|${clientSecret}`;
      const tokenInfo = await facebookClient.debugToken(userToken.accessToken, appAccessToken);

      res.json({
        connected: true,
        tokenValid: tokenInfo.isValid,
        expiresAt: userToken.expiresAt,
        scopes: tokenInfo.scopes,
        facebookUserId: userToken.facebookUserId,
      });
    } catch (error) {
      logger.error('Debug token error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Failed to debug token' });
    }
  });

  return router;
}
