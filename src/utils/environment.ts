/**
 * Environment detection utilities
 */

export type AppEnvironment = 'dev' | 'local' | 'production';

export const getEnvironment = (): AppEnvironment => {
  const hostname = window?.location?.hostname || 'localhost';

  if (hostname.includes('sidecar-dev.web.app')) {
    return 'dev';
  }

  if (hostname.includes('localhost') || hostname.includes('127.0.0.1')) {
    return 'local';
  }

  return 'production';
};

export const isDevelopmentEnvironment = (): boolean => {
  return getEnvironment() === 'dev';
};
