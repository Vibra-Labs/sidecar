import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Center, Loader, Stack, Text } from '@mantine/core';
import { getRedirectResult, onAuthStateChanged, signInWithRedirect } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';

const AuthCallback = (): JSX.Element => {
  const location = useLocation();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string>('Initializing authentication...');

  useEffect(() => {
    let unsub: () => void = () => {};
    const params = new URLSearchParams(location.search);
    const isStart = params.get('start') === '1';

    const preAuthUrl = sessionStorage.getItem('preAuthUrl') || '/app/dashboard';
    const publicPaths = ['/', '/landing'];

    const goToTarget = (): void => {
      let target = '/app/dashboard';
      if (preAuthUrl && !publicPaths.includes(preAuthUrl)) {
        target = preAuthUrl.startsWith('/app') ? preAuthUrl : '/app/dashboard';
      }
      // Cleanup flags
      sessionStorage.removeItem('redirectLoginSuccess');
      sessionStorage.removeItem('preAuthUrl');
      navigate(target, { replace: true });
    };

    const startRedirectFlow = async (): Promise<void> => {
      try {
        setMessage('Starting Google sign-in...');
        try { sessionStorage.setItem('authRedirectResolving', 'true'); } catch (err) { console.warn('AuthCallback: sessionStorage unavailable', err); }
        // Start redirect flow; rely on initializeAuth persistence configuration
        await signInWithRedirect(auth, googleProvider);
      } catch (e) {
        console.error('🔄 AuthCallback: signInWithRedirect error:', e);
        setMessage('Failed to start sign-in. Returning to home...');
        setTimeout(() => navigate('/', { replace: true }), 1000);
      }
    };

    const handleRedirect = async (): Promise<void> => {
      try {
        setMessage('Completing sign-in...');
        const result = await getRedirectResult(auth);
        if (result?.user) {
          sessionStorage.setItem('redirectLoginSuccess', 'true');
          try { sessionStorage.removeItem('authRedirectResolving'); } catch (err) { console.warn('AuthCallback: sessionStorage unavailable', err); }
          // Give auth state a moment to settle
          setTimeout(goToTarget, 200);
          return;
        }
        // No result; watch auth state briefly
        unsub = onAuthStateChanged(auth, (u) => {
          if (u) {
            unsub();
            try { sessionStorage.removeItem('authRedirectResolving'); } catch (err) { console.warn('AuthCallback: sessionStorage unavailable', err); }
            setTimeout(goToTarget, 100);
          }
        });
        // Fallback navigation if nothing after 3s
        setTimeout(() => {
          try { unsub(); } catch (err) { console.warn('AuthCallback: unsubscribe failed', err); }
          try { sessionStorage.removeItem('authRedirectResolving'); } catch (err) { console.warn('AuthCallback: sessionStorage unavailable', err); }
          setMessage('Unable to complete sign-in. Returning to home...');
          setTimeout(() => navigate('/', { replace: true }), 500);
        }, 3000);
      } catch (e) {
        console.error('🔄 AuthCallback: getRedirectResult error:', e);
        const code = (e as { code?: string } | null)?.code;
        if (code === 'auth/no-auth-event' || code === 'auth/redirect-cancelled-by-user') {
          try { sessionStorage.removeItem('authRedirectResolving'); } catch (err) { console.warn('AuthCallback: sessionStorage unavailable', err); }
          setMessage('No auth event found. Returning to home...');
          setTimeout(() => navigate('/', { replace: true }), 800);
          return;
        }
        try { sessionStorage.removeItem('authRedirectResolving'); } catch (err) { console.warn('AuthCallback: sessionStorage unavailable', err); }
        setMessage('Authentication failed. Returning to home...');
        setTimeout(() => navigate('/', { replace: true }), 800);
      }
    };

    if (isStart) {
      // We intentionally navigated here to start the redirect
      startRedirectFlow();
    } else {
      // We landed here after Google redirect
      handleRedirect();
    }

    return () => {
      try { unsub(); } catch (err) { console.warn('AuthCallback: unsubscribe failed', err); }
    };
  }, [location.search, navigate]);

  return (
    <Center mih="100vh" p="md" bg="var(--mantine-color-body)">
      <Stack align="center" gap="sm">
        <Loader size="md" />
        <Text fw={600}>Signing you in…</Text>
        <Text size="sm" c="dimmed">{message}</Text>
      </Stack>
    </Center>
  );
};

export default AuthCallback;
