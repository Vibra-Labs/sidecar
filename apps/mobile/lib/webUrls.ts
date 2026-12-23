/** Sidecar web app URLs. Kept free of native imports so pure modules can use them. */
const WEB_BASE_URL: string = process.env.EXPO_PUBLIC_WEB_URL || 'http://localhost:3000';

export const WEB_SETTINGS_URL = `${WEB_BASE_URL}/app/settings`;
export const UPGRADE_URL = `${WEB_BASE_URL}/upgrade`;
export const PRIVACY_URL = `${WEB_BASE_URL}/privacy`;
export const TERMS_URL = `${WEB_BASE_URL}/terms`;
export const SUPPORT_URL = 'mailto:support@example.com';
