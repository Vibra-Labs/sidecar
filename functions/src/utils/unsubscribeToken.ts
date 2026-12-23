import * as crypto from 'crypto';
import logger from './logger';

/**
 * Token for one-click unsubscribe links: sha256(userId:SESSION_KEY), first 16 hex chars.
 * Throws when SESSION_KEY is missing so links are never signed with a guessable key.
 */
export function generateUnsubscribeToken(userId: string): string {
  const secret: string | undefined = process.env.SESSION_KEY;
  if (!secret) {
    logger.error('[UnsubscribeToken] SESSION_KEY is not set; cannot sign or verify unsubscribe tokens');
    throw new Error('SESSION_KEY is not configured');
  }
  return crypto.createHash('sha256').update(`${userId}:${secret}`).digest('hex').substring(0, 16);
}
