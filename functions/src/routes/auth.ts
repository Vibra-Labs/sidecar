import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { APP_URL } from '../config/app';
import { FirestoreDAO } from '../dao/firestore';
import { ThreadsAPIClient } from '../clients/threadsClient';
import { generatePKCE, generateState, exchangeForLongLivedToken } from '../utils/oauth';
import { sanitizeError, sanitizeErrorForLogging, ERROR_CODES } from '../utils/errorSanitizer';
import { saveThreadsProfilePicture } from '../utils/imageStorage';
import logger from '../utils/logger';
import { createErrorPage, createSuccessPage, escapeHtml, getAuthErrorDisplay } from '../utils/authErrorPage';

export function createAuthRoutes(dao: FirestoreDAO): Router {
  const router = Router();
  const threadsClient = new ThreadsAPIClient();

  // POST /auth/threads/start
  router.post('/threads/start', requireAuth, async (req, res): Promise<void> => {
    try {
      const { redirectUri, isPrimary } = req.body;
      const user = (req as AuthenticatedRequest).user;

      if (!redirectUri) {
        res.status(400).json({ code: 'MISSING_REDIRECT_URI', message: 'redirectUri is required' });
        return;
      }

      // Check account limits before starting OAuth
      const limits = await dao.getAccountLimits(user.uid);
      if (!limits.canAddMore) {
        res.status(400).json({
          code: 'ACCOUNT_LIMIT_REACHED',
          message: limits.current >= limits.limit
            ? `You've reached your account limit (${limits.limit}). ${limits.limit === 1 ? 'Upgrade to Premium for multiple accounts.' : ''}`
            : 'Cannot add more accounts at this time.'
        });
        return;
      }

      const clientId = process.env.THREADS_CLIENT_ID?.trim();
      if (!clientId) {
        res.status(500).json({ code: 'CONFIG_ERROR', message: 'Threads client ID not configured' });
        return;
      }

      const { codeVerifier, codeChallenge } = generatePKCE();

      // Best-effort cleanup of stale states for this user - Skip for now to avoid index issues
      // try { await dao.purgeOAuthStatesForUser(user.uid, 60 * 60 * 1000); } catch {}
      const state = generateState();

      // Store state temporarily with account preferences
      await dao.saveOAuthState({
        state,
        codeVerifier,
        uid: user.uid,
        redirectUri,
        isPrimary: isPrimary === true,
        createdAt: new Date(),
      }, 'threads');

      // All required permissions for Meta app review
      const requestedScopes = [
        'threads_basic',
        'threads_content_publish',
        'threads_manage_insights',
        'threads_keyword_search',  // Required for Community Engagement keyword search
        'threads_manage_replies'   // Required for posting replies to discovered posts
      ];


      // Updated scopes for Meta app review requirements - MUST be comma-separated for Threads API
      const CORRECT_SCOPES = requestedScopes.join(',');
      const authorizationUrl = `https://www.threads.net/oauth/authorize?client_id=${clientId}`
        + `&redirect_uri=${encodeURIComponent(redirectUri)}`
        + `&scope=${encodeURIComponent(CORRECT_SCOPES)}`
        + `&response_type=code`
        + `&code_challenge=${codeChallenge}`
        + `&code_challenge_method=S256`
        + `&prompt=login`
        + `&auth_type=rerequest`
        + `&display=popup`
        + `&force_reauthentication=true`
        + `&_cb=${Date.now()}`
        + `&state=${state}`;

      logger.info('Generated Auth URL:', authorizationUrl);
      logger.info('Client ID used:', clientId);
      logger.info('=== END OAUTH DEBUG ===');

      res.json({ authorizationUrl });
    } catch (error) {
      logger.error('Auth start error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Failed to start authorization' });
    }
  });

  // GET /auth/threads/callback - WORKING IMPLEMENTATION
  router.get('/threads/callback', async (req, res): Promise<void> => {
    try {
      logger.info('=== OAUTH CALLBACK START ===');
      logger.info('Full URL:', req.url);
      logger.info('Query params:', req.query);
      logger.info('Headers:', JSON.stringify(req.headers, null, 2));

      // Check for error in query params first
      if (req.query.error) {
        logger.error('OAuth error from Threads:', req.query.error, req.query.error_description);
        res.send(createErrorPage('OAuth Error', escapeHtml(`${req.query.error}: ${req.query.error_description || 'Unknown error'}`)));
        return;
      }

      const { code, state, error, error_description } = req.query;

      if (error) {
        logger.error('🔴 OAUTH ERROR DETECTED:');
        logger.error('Error code:', error);
        logger.error('Error description:', error_description);
        logger.error('Full query params:', req.query);
        logger.error('Request URL:', req.url);
        res.send(createErrorPage('OAuth Error', escapeHtml(String(error_description || error))));
        return;
      }

      if (!code || !state) {
        logger.error('Missing code or state');
        res.send(createErrorPage('Missing Parameters', 'Authorization code or state missing'));
        return;
      }

      // Get stored OAuth state
      const oauthState = await dao.getOAuthState(String(state), 'threads');
      if (!oauthState) {
        logger.error('Invalid or expired state');
        res.send(createErrorPage('Invalid State', 'OAuth state is invalid or expired'));
        return;
      }

      const clientId = process.env.THREADS_CLIENT_ID?.trim();
      const clientSecret = process.env.THREADS_CLIENT_SECRET?.trim();

      if (!clientId || !clientSecret) {
        logger.error('Missing client credentials');
        res.send(createErrorPage('Configuration Error', 'Server configuration error'));
        return;
      }

      // Exchange authorization code for access token
      logger.info('Exchanging code for token...');
      const tokenUrl = 'https://graph.threads.net/oauth/access_token';
      const tokenParams = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code: String(code),
        grant_type: 'authorization_code',
        redirect_uri: oauthState.redirectUri,
        code_verifier: oauthState.codeVerifier  // PKCE: Required for mobile OAuth
      });

      const tokenResponse = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: tokenParams.toString()
      });

      if (!tokenResponse.ok) {
        const errorText = await tokenResponse.text();
        logger.error('Token exchange failed:', tokenResponse.status, errorText);
        logger.error('Token exchange debug:', {
          redirectUri: oauthState.redirectUri,
          hasCodeVerifier: !!oauthState.codeVerifier,
          codeVerifierLength: oauthState.codeVerifier?.length || 0
        });
        res.send(createErrorPage('Token Exchange Failed', escapeHtml(`Failed to exchange authorization code: ${errorText}`)));
        return;
      }

      const tokenData = await tokenResponse.json();
      logger.info('Token exchange successful:', {
        user_id: tokenData.user_id,
        scope: tokenData.scope || 'unknown', // Log granted scopes
        token_type: tokenData.token_type
      });

      // Exchange short-lived token for long-lived token (60 days)
      logger.info('Exchanging for long-lived token...');
      let longLivedTokenData;
      try {
        longLivedTokenData = await exchangeForLongLivedToken({
          clientSecret: clientSecret,
          accessToken: tokenData.access_token,
        });
        logger.info('Long-lived token exchange successful');
      } catch (error) {
        logger.error('Long-lived token exchange failed:', error);
        // Fall back to short-lived token
        logger.info('Falling back to short-lived token');
        longLivedTokenData = {
          accessToken: tokenData.access_token,
          tokenType: tokenData.token_type || 'bearer',
          expiresIn: parseInt(tokenData.expires_in) || 3600, // 1 hour default
        };
      }

      // Calculate token expiration based on actual response
      const expiresAt = new Date(Date.now() + longLivedTokenData.expiresIn * 1000);
      logger.info('Token expires at:', expiresAt.toISOString());

      // Get user profile with long-lived token
      const userProfile = await threadsClient.getMe(longLivedTokenData.accessToken);
      logger.info('User profile retrieved:', { handle: userProfile.handle });

      // Download and save profile picture to Firebase Storage
      if (userProfile.avatarUrl) {
        logger.info('Downloading and saving profile picture...');
        const savedAvatarUrl = await saveThreadsProfilePicture(
          userProfile.avatarUrl,
          oauthState.uid,
          userProfile.threadsUserId
        );

        if (savedAvatarUrl) {
          // Update the user profile with the permanent storage URL
          userProfile.avatarUrl = savedAvatarUrl;
          logger.info('Profile picture saved successfully to Firebase Storage');
        }
      }

      // Save account and token using addThreadsAccount (includes plan limit checks)
      const accountId = await dao.addThreadsAccount(
        oauthState.uid,
        userProfile,
        expiresAt,
        { isPrimary: oauthState.isPrimary }
      );

      await dao.saveThreadsToken(
        oauthState.uid,
        accountId,
        longLivedTokenData.accessToken,
        ['threads_basic', 'threads_content_publish', 'threads_manage_insights'],
        expiresAt
      );

      // Update user profile with premium status (for development - remove in production)
      await dao.updateUserDocMerge(oauthState.uid, {
        email: oauthState.redirectUri.includes('localhost') ? 'dev@test.com' : null, // We don't have email from OAuth
        subscription: {
          plan: 'professional',
          status: 'active',
          price: '$15/month',
          limits: {
            aiAnalysisPerMonth: 12,
            contentGenerationPerMonth: 180
          }
        },
        lastLoginAt: new Date(),
        updatedAt: new Date()
      });

      // Clean up OAuth state
      await dao.deleteOAuthState(String(state), 'threads');

      logger.info('OAuth flow completed successfully for user:', oauthState.uid);
      logger.info('Account connected:', userProfile.handle);

      // Return HTML that closes popup and refreshes parent OR redirects on mobile
      res.send(createSuccessPage(userProfile));

    } catch (error: any) {
      logger.error('OAuth callback error:', error);

      // Check for specific Threads API permission error
      const errorMessage = error.message || '';
      if (errorMessage.includes('threads_basic permission') || errorMessage.includes('app review')) {
        const clientId = process.env.THREADS_CLIENT_ID || 'Unknown';
        res.send(createErrorPage(
          'App Configuration Error',
          `
            <strong>The Threads API rejected the connection.</strong><br/><br/>
            This usually happens because your Meta App is still in <strong>Development Mode</strong>.<br/>
            In Development Mode, only accounts listed as "Testers" in the App Dashboard can connect.<br/><br/>
            <strong>Debug Info:</strong><br/>
            App ID: <strong>${clientId}</strong><br/>
            Error: ${errorMessage}<br/><br/>
            <strong>To fix this:</strong><br/>
            1. Go to the <a href="https://developers.facebook.com/apps/" target="_blank">Meta App Dashboard</a><br/>
            2. Check that the App ID matches <strong>${clientId}</strong><br/>
            3. Switch your App Mode from <strong>Development</strong> to <strong>Live</strong><br/>
            4. Ensure you have completed the <strong>Data Use Checkup</strong> in the dashboard<br/>
            5. OR add this Threads account as a "Tester" in App Roles
          `
        ));
        return;
      }

      const { title, message } = getAuthErrorDisplay(error);
      res.send(createErrorPage(title, escapeHtml(message)));
    }
  });


  // POST /auth/threads/test-permissions - Test permissions individually
  router.post('/threads/test-permissions', requireAuth, async (req, res): Promise<void> => {
    try {
      const { permission } = req.body;
      const user = (req as AuthenticatedRequest).user;
      const redirectUri = `${APP_URL}/api/auth/threads/callback`;

      const clientId = process.env.THREADS_CLIENT_ID?.trim();
      if (!clientId) {
        res.status(500).json({ code: 'CONFIG_ERROR', message: 'Threads client ID not configured' });
        return;
      }

      const { codeVerifier, codeChallenge } = generatePKCE();
      const state = generateState();

      // Store state temporarily
      await dao.saveOAuthState({
        state,
        codeVerifier,
        uid: user.uid,
        redirectUri,
        createdAt: new Date(),
      }, 'threads');

      // Test specific permission
      const testScopes = permission ? [permission] : ['threads_basic'];

      logger.info('=== PERMISSION TEST ===');
      logger.info('Testing permission:', testScopes[0]);

      const authorizationUrl = `https://threads.net/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(testScopes.join(' '))}&response_type=code&code_challenge=${codeChallenge}&code_challenge_method=S256&state=${state}`;

      logger.info('Test authorization URL:', authorizationUrl);
      logger.info('=== END PERMISSION TEST ===');

      res.json({
        authorizationUrl,
        testingPermission: testScopes[0],
        message: `Testing ${testScopes[0]} permission individually`
      });
    } catch (error) {
      logger.error('Permission test error:', error);
      res.status(500).json({ code: 'TEST_FAILED', message: 'Permission test failed' });
    }
  });

  // POST /auth/threads/upgrade-permissions - Request additional permissions
  router.post('/threads/upgrade-permissions', requireAuth, async (req, res): Promise<void> => {
    try {
      const { redirectUri, additionalPermissions } = req.body;
      const user = (req as AuthenticatedRequest).user;

      if (!redirectUri) {
        res.status(400).json({ code: 'MISSING_REDIRECT_URI', message: 'redirectUri is required' });
        return;
      }

      if (!additionalPermissions || !Array.isArray(additionalPermissions)) {
        res.status(400).json({ code: 'MISSING_PERMISSIONS', message: 'additionalPermissions array is required' });
        return;
      }

      const clientId = process.env.THREADS_CLIENT_ID?.trim();
      if (!clientId) {
        res.status(500).json({ code: 'CONFIG_ERROR', message: 'Threads client ID not configured' });
        return;
      }

      const { codeVerifier, codeChallenge } = generatePKCE();
      const state = generateState();

      // Store state temporarily
      await dao.saveOAuthState({
        state,
        codeVerifier,
        uid: user.uid,
        redirectUri,
        createdAt: new Date(),
      }, 'threads');

      // All permissions including current basic + requested additional ones
      const allPermissions = [
        'threads_basic', // Always include basic
        ...additionalPermissions.filter(p => p !== 'threads_basic') // Add others if not already included
      ];

      logger.info('=== PERMISSION UPGRADE REQUEST ===');
      logger.info('User:', user.uid);
      logger.info('Additional Permissions Requested:', additionalPermissions);
      logger.info('All Permissions for OAuth:', allPermissions);

      const SCOPES = allPermissions.join(',');
      const authorizationUrl = `https://threads.net/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(SCOPES)}&response_type=code&code_challenge=${codeChallenge}&code_challenge_method=S256&state=${state}`;

      logger.info('Authorization URL:', authorizationUrl);

      res.json({ authorizationUrl });
    } catch (error) {
      logger.error('Permission upgrade error:', error);
      res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Failed to start permission upgrade' });
    }
  });

  return router;
}
