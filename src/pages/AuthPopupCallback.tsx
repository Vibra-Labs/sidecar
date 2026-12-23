import React, { useEffect, useState } from 'react';
import { Container, Center, Text, Loader, Alert } from '@mantine/core';
import { getRedirectResult, signInWithRedirect, setPersistence, browserSessionPersistence, signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { checkBetaAccess } from '../services/betaUsers';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeColors } from '../theme/colors';

type PopupAuthStatus = 'initiating' | 'checking' | 'redirecting' | 'success' | 'error';

const AuthPopupCallback = (): JSX.Element => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const [status, setStatus] = useState<PopupAuthStatus>('initiating');
  const [message, setMessage] = useState<string>('Starting authentication...');

  useEffect(() => {
    const handleAuthFlow = async (): Promise<void> => {
      try {
        // Get session ID from URL params
        const urlParams = new URLSearchParams(window.location.search);
        const sessionId = urlParams.get('session');

        console.log('🔄 AuthPopupCallback: Starting auth flow with session:', sessionId);

        // First, check if we have a redirect result (user returning from OAuth)
        const result = await getRedirectResult(auth);

        if (result && result.user) {
          console.log('✅ AuthPopupCallback: Got user from redirect:', result.user.email);
          setStatus('checking');
          setMessage('Verifying access...');

          // Check beta access
          const hasAccess = await checkBetaAccess(result.user.email);

          if (!hasAccess) {
            console.log('❌ AuthPopupCallback: Beta access denied');
            setStatus('error');
            setMessage('This app is currently in beta. Your email is not authorized.');

            // Store error in localStorage for parent window
            localStorage.setItem('popup_auth_error', 'Beta access denied');
            localStorage.setItem('popup_auth_session', sessionId || '');

            setTimeout(() => window.close(), 3000);
            return;
          }

          // Success - store result in localStorage for parent window
          console.log('✅ AuthPopupCallback: Success, storing in localStorage');
          setStatus('success');
          setMessage('Authentication successful! Closing window...');

          const userData = {
            uid: result.user.uid,
            email: result.user.email,
            displayName: result.user.displayName,
            photoURL: result.user.photoURL
          };

          localStorage.setItem('popup_auth_result', JSON.stringify(userData));
          localStorage.setItem('popup_auth_session', sessionId || '');

          // Also try postMessage as backup
          if (window.opener) {
            try {
              window.opener.postMessage({
                type: 'AUTH_SUCCESS',
                user: userData
              }, window.location.origin);
            } catch (e) {
              console.log('📱 postMessage failed (expected on mobile Safari), localStorage used', e);
            }
          }

          setTimeout(() => window.close(), 1500);

        } else {
          // No redirect result, so we need to initiate the OAuth flow
          console.log('🔄 AuthPopupCallback: No redirect result, starting OAuth...');
          setStatus('redirecting');
          setMessage('Connecting to Google...');

          try {
            // Try popup first (works better on desktop, avoids redirect loops)
            console.log('🔄 AuthPopupCallback: Attempting popup auth...');
            const result = await signInWithPopup(auth, googleProvider);

            if (result && result.user) {
              console.log('✅ AuthPopupCallback: Popup auth successful:', result.user.email);

              // Check beta access
              const hasAccess = await checkBetaAccess(result.user.email);

              if (!hasAccess) {
                console.log('❌ AuthPopupCallback: Beta access denied');
                setStatus('error');
                setMessage('This app is currently in beta. Your email is not authorized.');

                localStorage.setItem('popup_auth_error', 'Beta access denied');
                localStorage.setItem('popup_auth_session', sessionId || '');

                setTimeout(() => window.close(), 3000);
                return;
              }

              // Success - store result in localStorage
              console.log('✅ AuthPopupCallback: Success, storing in localStorage');
              setStatus('success');
              setMessage('Authentication successful! Closing window...');

              const userData = {
                uid: result.user.uid,
                email: result.user.email,
                displayName: result.user.displayName,
                photoURL: result.user.photoURL
              };

              localStorage.setItem('popup_auth_result', JSON.stringify(userData));
              localStorage.setItem('popup_auth_session', sessionId || '');

              setTimeout(() => window.close(), 1500);
              return;
            }
          } catch (popupError) {
            console.log('❌ AuthPopupCallback: Popup failed, trying redirect...', (popupError as { code?: string } | null)?.code);

            // If popup fails, fallback to redirect
            setMessage('Redirecting to Google...');
            await setPersistence(auth, browserSessionPersistence);
            await signInWithRedirect(auth, googleProvider);
            // This will redirect away, so code after this won't run
          }
        }
      } catch (error) {
        console.error('❌ AuthPopupCallback: Error:', error);
        const errorMessage = error instanceof Error && error.message ? error.message : 'Authentication failed';
        setStatus('error');
        setMessage(`Authentication error: ${errorMessage}`);

        // Store error in localStorage for parent window
        const urlParams = new URLSearchParams(window.location.search);
        const sessionId = urlParams.get('session');

        localStorage.setItem('popup_auth_error', errorMessage);
        localStorage.setItem('popup_auth_session', sessionId || '');

        // Also try postMessage as backup
        if (window.opener) {
          try {
            window.opener.postMessage({
              type: 'AUTH_ERROR',
              error: errorMessage
            }, window.location.origin);
          } catch (e) {
            console.log('📱 postMessage failed (expected on mobile Safari), localStorage used', e);
          }
        }

        setTimeout(() => window.close(), 3000);
      }
    };

    // Small delay to ensure Firebase is ready
    const timer = setTimeout(handleAuthFlow, 1000);
    return () => clearTimeout(timer);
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
            {(status === 'initiating' || status === 'checking' || status === 'redirecting') && (
              <>
                <Loader size="lg" mb="md" />
                <Text size="lg">{message}</Text>
                {status === 'redirecting' && (
                  <Text size="sm" c="dimmed" mt="md">You will be redirected to Google to sign in...</Text>
                )}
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

export default AuthPopupCallback;