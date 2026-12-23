// Set both in functions/.env
export const APP_URL: string = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
export const EMAIL_FROM: string = process.env.EMAIL_FROM || 'Sidecar <notifications@example.com>';
