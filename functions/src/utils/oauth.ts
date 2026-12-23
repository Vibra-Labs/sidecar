import * as crypto from 'crypto';
import logger from './logger';

export interface PKCECodes {
  codeVerifier: string;
  codeChallenge: string;
}

export interface OAuthState {
  state: string;
  codeVerifier: string;
  uid: string;
  redirectUri: string;
  isPrimary?: boolean;
  createdAt: Date;
}

export function generatePKCE(): PKCECodes {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  
  return { codeVerifier, codeChallenge };
}

export function generateState(): string {
  // Use 32 bytes (256 bits) for strong CSRF protection
  return crypto.randomBytes(32).toString('base64url');
}

export function buildAuthorizationUrl(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scopes: string[];
}): string {
  const { clientId, redirectUri, codeChallenge, state, scopes } = params;
  
  logger.info('buildAuthorizationUrl DEBUG:', {
    inputScopes: scopes,
    scopesCount: scopes.length,
    joinedScopes: scopes.join(' ')
  });
  
  const url = new URL('https://threads.net/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', scopes.join(','));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  
  const finalUrl = url.toString();
  logger.info('buildAuthorizationUrl RESULT:', finalUrl);
  
  return finalUrl;
}

export async function exchangeCodeForToken(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<{
  accessToken: string;
  tokenType: string;
  expiresIn: number;
}> {
  const { clientId, clientSecret, code, redirectUri, codeVerifier } = params;
  
  const response = await fetch('https://graph.threads.net/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code: code,
      code_verifier: codeVerifier,
    }),
  });
  
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token exchange failed: ${error}`);
  }
  
  const data = await response.json();
  
  // Validate required fields
  if (!data.access_token) {
    throw new Error('Invalid token response: missing access_token');
  }
  
  return {
    accessToken: data.access_token,
    tokenType: data.token_type || 'bearer',
    expiresIn: parseInt(data.expires_in) || 3600, // Default to 1 hour if invalid
  };
}

export async function exchangeForLongLivedToken(params: {
  clientSecret: string;
  accessToken: string;
}): Promise<{
  accessToken: string;
  tokenType: string;
  expiresIn: number;
}> {
  const { clientSecret, accessToken } = params;
  
  const url = new URL('https://graph.threads.net/access_token');
  url.searchParams.set('grant_type', 'th_exchange_token');
  url.searchParams.set('client_secret', clientSecret);
  url.searchParams.set('access_token', accessToken);
  
  const response = await fetch(url.toString());
  
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Long-lived token exchange failed: ${error}`);
  }
  
  const data = await response.json();
  
  return {
    accessToken: data.access_token,
    tokenType: data.token_type || 'bearer',
    expiresIn: parseInt(data.expires_in) || 5184000, // 60 days default for long-lived tokens
  };
}

export async function refreshAccessToken(params: {
  clientSecret: string;
  accessToken: string;
}): Promise<{
  accessToken: string;
  tokenType: string;
  expiresIn: number;
}> {
  const { accessToken } = params;
  
  const url = new URL('https://graph.threads.net/refresh_access_token');
  url.searchParams.set('grant_type', 'th_refresh_token');
  url.searchParams.set('access_token', accessToken);
  
  const response = await fetch(url.toString());
  
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Token refresh failed: ${error}`);
  }
  
  const data = await response.json();
  
  return {
    accessToken: data.access_token,
    tokenType: data.token_type || 'bearer',
    expiresIn: parseInt(data.expires_in) || 5184000, // 60 days default
  };
}