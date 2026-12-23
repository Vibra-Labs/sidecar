import React, { useEffect, useState } from 'react';
import { Container, Center, Text, Loader, Alert } from '@mantine/core';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeColors } from '../theme/colors';
import { instagramApiService } from '../services/instagramApi';
import type { InstagramAccount } from '../services/instagramApi';

type CallbackStatus = 'processing' | 'success' | 'error';

interface InstagramAuthResult {
  profile?: InstagramAccount;
  accountId?: string;
}

const InstagramCallback = (): JSX.Element => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const [status, setStatus] = useState<CallbackStatus>('processing');
  const [message, setMessage] = useState<string>('Connecting your Instagram account...');

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    const state = urlParams.get('state');
    const error = urlParams.get('error');
    const errorReason = urlParams.get('error_reason');
    const errorDescription = urlParams.get('error_description');

    console.log('📸 Instagram OAuth callback received:', {
      code: !!code,
      state,
      error,
      url: window.location.href
    });

    // Handle error from Instagram
    if (error) {
      console.error('❌ Instagram OAuth error:', { error, errorReason, errorDescription });
      setStatus('error');
      setMessage(errorDescription || errorReason || 'Instagram authorization was denied');

      if (window.opener) {
        window.opener.postMessage({
          type: 'INSTAGRAM_AUTH_ERROR',
          message: errorDescription || errorReason || 'Authorization denied'
        }, window.location.origin);
        setTimeout(() => window.close(), 3000);
      } else {
        // Mobile redirect case
        sessionStorage.setItem('oauthError', JSON.stringify({
          type: 'INSTAGRAM_AUTH_ERROR',
          message: errorDescription || errorReason || 'Authorization denied',
          timestamp: Date.now()
        }));
        const returnUrl = sessionStorage.getItem('threadsAuthReturn') || '/app/dashboard';
        sessionStorage.removeItem('threadsAuthReturn');
        setTimeout(() => { window.location.href = returnUrl; }, 2000);
      }
      return;
    }

    if (!code) {
      console.error('❌ No authorization code in URL');
      setStatus('error');
      setMessage('No authorization code received from Instagram');

      if (window.opener) {
        window.opener.postMessage({
          type: 'INSTAGRAM_AUTH_ERROR',
          message: 'No authorization code received'
        }, window.location.origin);
        setTimeout(() => window.close(), 3000);
      } else {
        // Mobile redirect case
        sessionStorage.setItem('oauthError', JSON.stringify({
          type: 'INSTAGRAM_AUTH_ERROR',
          message: 'No authorization code received',
          timestamp: Date.now()
        }));
        const returnUrl = sessionStorage.getItem('threadsAuthReturn') || '/app/dashboard';
        sessionStorage.removeItem('threadsAuthReturn');
        setTimeout(() => { window.location.href = returnUrl; }, 2000);
      }
      return;
    }

    console.log('✅ Authorization code received, waiting for Firebase Auth...');

    // Wait for Firebase Auth to be ready before exchanging token
    const auth = getAuth();
    let authTimeout: ReturnType<typeof setTimeout> | undefined;
    let authStateHandled = false;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      // Prevent multiple calls if auth state changes
      if (authStateHandled) {
        console.log('⚠️ Auth state changed again, ignoring (already handled)');
        return;
      }

      if (authTimeout) clearTimeout(authTimeout);

      if (user) {
        authStateHandled = true;
        console.log('✅ Firebase Auth ready, user:', user.uid);
        console.log('🔄 Exchanging code for token...');
        setMessage('Verifying authorization...');

        try {
          console.log('📡 Calling instagramApiService.completeAuth...');
          const result = (await instagramApiService.completeAuth(code, state)) as InstagramAuthResult;
          console.log('✅ Instagram OAuth complete:', {
            success: !!result,
            username: result.profile?.username,
            accountId: result.accountId
          });

          setStatus('success');
          setMessage(`Successfully connected @${result.profile?.username || 'Instagram account'}!`);

          if (window.opener) {
            console.log('📤 Sending success message to opener window');
            window.opener.postMessage({
              type: 'INSTAGRAM_AUTH_SUCCESS',
              profile: result.profile
            }, window.location.origin);
            setTimeout(() => {
              console.log('🪟 Closing callback window');
              window.close();
            }, 2000);
          } else {
            // Mobile redirect case - no opener window
            console.log('📱 Mobile OAuth - setting success flag and redirecting to dashboard');
            sessionStorage.setItem('oauthSuccess', JSON.stringify({
              type: 'INSTAGRAM_AUTH_SUCCESS',
              profile: result.profile,
              timestamp: Date.now()
            }));
            // Get return URL or default to dashboard
            const returnUrl = sessionStorage.getItem('threadsAuthReturn') || '/app/dashboard';
            sessionStorage.removeItem('threadsAuthReturn');
            setTimeout(() => {
              window.location.href = returnUrl;
            }, 1500);
          }
        } catch (err) {
          const { message: errMessage, stack: errStack } = err as { message?: string; stack?: string };
          console.error('❌ Instagram callback error:', {
            message: errMessage,
            stack: errStack,
            error: err
          });
          setStatus('error');
          setMessage(errMessage || 'Failed to connect Instagram account');

          if (window.opener) {
            console.log('📤 Sending error message to opener window');
            window.opener.postMessage({
              type: 'INSTAGRAM_AUTH_ERROR',
              message: errMessage || 'Connection failed'
            }, window.location.origin);
            setTimeout(() => {
              console.log('🪟 Closing callback window after error');
              window.close();
            }, 3000);
          } else {
            // Mobile redirect case - redirect to dashboard with error
            console.log('📱 Mobile OAuth error - redirecting to dashboard');
            sessionStorage.setItem('oauthError', JSON.stringify({
              type: 'INSTAGRAM_AUTH_ERROR',
              message: errMessage || 'Connection failed',
              timestamp: Date.now()
            }));
            const returnUrl = sessionStorage.getItem('threadsAuthReturn') || '/app/dashboard';
            sessionStorage.removeItem('threadsAuthReturn');
            setTimeout(() => {
              window.location.href = returnUrl;
            }, 2000);
          }
        }
      } else {
        console.log('⚠️ User not authenticated yet, waiting...');
      }
    });

    // Timeout if auth doesn't initialize within 10 seconds
    authTimeout = setTimeout(() => {
      if (!authStateHandled) {
        console.error('❌ Firebase Auth timeout - user not authenticated after 10 seconds');
        setStatus('error');
        setMessage('Authentication timeout. Please try again.');

        if (window.opener) {
          window.opener.postMessage({
            type: 'INSTAGRAM_AUTH_ERROR',
            message: 'Authentication timeout'
          }, window.location.origin);
          setTimeout(() => window.close(), 3000);
        } else {
          // Mobile redirect case
          sessionStorage.setItem('oauthError', JSON.stringify({
            type: 'INSTAGRAM_AUTH_ERROR',
            message: 'Authentication timeout. Please try again.',
            timestamp: Date.now()
          }));
          const returnUrl = sessionStorage.getItem('threadsAuthReturn') || '/app/dashboard';
          sessionStorage.removeItem('threadsAuthReturn');
          setTimeout(() => { window.location.href = returnUrl; }, 2000);
        }
      }
    }, 10000);

    return () => {
      console.log('🧹 Cleaning up Instagram callback effect');
      unsubscribe();
      if (authTimeout) clearTimeout(authTimeout);
    };
  }, []);

  return (
    <div style={{
      minHeight: '100vh',
      backgroundColor: themeColors.background.primary,
      color: themeColors.text.primary,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    }}>
      <Container size="sm">
        <Center>
          <div style={{ textAlign: 'center' }}>
            {status === 'processing' && (
              <>
                <Loader size="lg" mb="md" />
                <Text size="lg">{message}</Text>
              </>
            )}
            {status === 'success' && (
              <>
                <Text size="lg" c="green" mb="md">{message}</Text>
                <Text size="sm" c="dimmed">This window will close automatically...</Text>
              </>
            )}
            {status === 'error' && (
              <>
                <Alert color="red" mb="md">
                  <Text size="sm">{message}</Text>
                </Alert>
                <Text size="sm" c="dimmed">This window will close automatically...</Text>
              </>
            )}
          </div>
        </Center>
      </Container>
    </div>
  );
};

export default InstagramCallback;
