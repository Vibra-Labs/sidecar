import { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

// Component to handle mobile login redirects
const MobileLoginHandler = (): null => {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser, loading } = useAuth();
  const hasNavigated = useRef<boolean>(false);

  useEffect(() => {
    // Only handle navigation once per session
    if (hasNavigated.current) return;

    const handleAuthNavigation = (): void => {
      const resolving = sessionStorage.getItem('authRedirectResolving') === 'true';
      console.log('🧭 MobileLoginHandler - checking navigation:', {
        currentUser: currentUser ? currentUser.email : 'null',
        loading,
        currentPath: location.pathname,
        hasNavigated: hasNavigated.current,
        resolving
      });

      const currentPath = location.pathname;
      const publicPaths = ['/', '/landing', '/login'];
      const isAppRoute = currentPath.startsWith('/app');

      // If auth redirect is being resolved, avoid competing navigations
      if (resolving) return;

      // If user is not authenticated but on an app route, redirect to login page
      if (!currentUser && !loading && isAppRoute && !hasNavigated.current) {
        console.log('🚨 No user but on app route - redirecting to login');
        hasNavigated.current = true;
        navigate('/login', { replace: true });
        return;
      }

      if (currentUser && !loading) {
        const preAuthUrl = sessionStorage.getItem('preAuthUrl');

        console.log('🧭 Navigation check:', {
          currentPath,
          isPublicPath: publicPaths.includes(currentPath),
          hasNavigated: hasNavigated.current,
          preAuthUrl
        });

        // Navigate if we're on a public page and have a user
        // (This handles both redirect and direct navigation cases)
        if (publicPaths.includes(currentPath) && !hasNavigated.current) {
          hasNavigated.current = true;

          // Get the stored pre-auth URL or default to dashboard
          let targetPath: string = '/app/dashboard';

          if (preAuthUrl && !publicPaths.includes(preAuthUrl)) {
            targetPath = preAuthUrl.startsWith('/app') ? preAuthUrl : '/app/dashboard';
          }

          console.log('🚀 Navigating to:', targetPath);

          // Clean up sessionStorage
          sessionStorage.removeItem('redirectLoginSuccess');
          sessionStorage.removeItem('preAuthUrl');

          // Navigate with a small delay to ensure state has settled
          setTimeout(() => {
            navigate(targetPath, { replace: true });
          }, 100);
        }
      }
    };

    // Handle immediate authentication (user already loaded)
    handleAuthNavigation();

  }, [currentUser, loading, navigate, location]);

  // This component doesn't render anything
  return null;
};

export default MobileLoginHandler;
