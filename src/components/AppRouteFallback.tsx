import React from 'react';
import { Navigate } from 'react-router-dom';

/**
 * Catch-all for unknown /app/* routes. Without it a mistyped or stale URL
 * renders the app shell with an empty content area.
 */
export default function AppRouteFallback(): JSX.Element {
  return <Navigate to="/app/dashboard" replace />;
}
