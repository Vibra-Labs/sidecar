import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { LoadingOverlay } from '@mantine/core';
import { useAuth } from '../contexts/AuthContext';

export interface PrivateRouteProps {
  children: React.ReactNode;
  /** Kept for backward compatibility but no longer used. */
  skipPlanCheck?: boolean;
}

const PrivateRoute = ({ children, skipPlanCheck = false }: PrivateRouteProps): JSX.Element => {
  const { currentUser, loading } = useAuth();
  const location = useLocation();

  // Suppress unused variable warning for backward compatibility
  void skipPlanCheck;

  if (loading) {
    return <LoadingOverlay visible={true} overlayProps={{ radius: 'sm', blur: 2 }} />;
  }

  if (!currentUser) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Unverified email/password users may use the app; publishing is gated
  // separately (see usePostPublishing) and VerifyEmailBanner prompts them.
  return <>{children}</>;
};

export default PrivateRoute;
