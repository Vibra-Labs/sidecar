import React from 'react';
import ReactDOM from 'react-dom/client';
import { HelmetProvider } from 'react-helmet-async';
import './config/i18n'; // Initialize i18n before React renders
import './index.css';
import './utils/consoleSilencer';
import App from './App';
import { appCheck } from './firebase';
import { getApiBaseUrl } from './services/api';
import { installAppCheckFetch } from './services/appCheckFetch';

declare global {
  interface Window {
    __BUILD_ID__?: string;
  }
}

// Attach App Check tokens to all API requests (no-op when App Check is not configured)
try {
  installAppCheckFetch(appCheck, getApiBaseUrl());
} catch (error) {
  console.error('Failed to install App Check fetch wrapper:', error);
}

// Expose build ID on window for manual checks in production
try {
  window.__BUILD_ID__ = process.env.REACT_APP_BUILD_ID || 'dev';
} catch (error) {
  console.warn('Failed to expose build ID:', error);
}

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(
  <React.StrictMode>
    <HelmetProvider>
      <App />
    </HelmetProvider>
  </React.StrictMode>
);
