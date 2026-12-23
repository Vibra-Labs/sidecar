import React from 'react';
import { Route, Navigate } from 'react-router-dom';

// Old public URLs that were linked or indexed. Keep them resolving to the canonical page.
const LEGACY_REDIRECTS: Record<string, string> = {
  '/privacy-policy': '/privacy',
  '/free-tools': '/tools',
};

export function legacyRedirectRoutes(): JSX.Element[] {
  return Object.entries(LEGACY_REDIRECTS).map(([from, to]) => (
    <Route key={from} path={from} element={<Navigate to={to} replace />} />
  ));
}
