/**
 * Firebase App Check verification for API requests.
 *
 * Mode comes from APP_CHECK_MODE:
 * - off (default): do nothing
 * - monitor: verify the X-Firebase-AppCheck token, log missing/invalid tokens, never block
 * - enforce: reject missing/invalid tokens with 401
 *
 * Routes called by third parties or plain browser navigations (OAuth
 * callbacks, webhooks, email unsubscribe links, public link-in-bio pages,
 * health checks) are always skipped.
 */

import { Request, Response, NextFunction, RequestHandler } from 'express';
import * as admin from 'firebase-admin';
import logger from '../utils/logger';

export type AppCheckMode = 'off' | 'monitor' | 'enforce';

export const APP_CHECK_HEADER = 'X-Firebase-AppCheck';

export function parseAppCheckMode(value: string | undefined): AppCheckMode {
  const mode = (value || '').trim().toLowerCase();
  if (mode === 'monitor' || mode === 'enforce') {
    return mode;
  }
  return 'off';
}

export function shouldSkipAppCheck(req: Request): boolean {
  if (req.method === 'OPTIONS') {
    return true;
  }
  // Routes are mounted at both /<route> and /api/<route>
  const path = req.path.replace(/^\/api(?=\/|$)/, '') || '/';

  return (
    path === '/health' ||
    /\/callback\/?$/.test(path) ||
    /webhook/i.test(path) ||
    path.startsWith('/link-in-bio/public/') ||
    path.startsWith('/email-preferences/unsubscribe/')
  );
}

interface AppCheckOptions {
  mode?: AppCheckMode;
  verifyToken?: (token: string) => Promise<unknown>;
}

export function createAppCheckMiddleware(options: AppCheckOptions = {}): RequestHandler {
  const mode: AppCheckMode = options.mode ?? parseAppCheckMode(process.env.APP_CHECK_MODE);
  const verifyToken = options.verifyToken
    ?? ((token: string): Promise<unknown> => admin.appCheck().verifyToken(token));

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (mode === 'off' || shouldSkipAppCheck(req)) {
      next();
      return;
    }

    const token = req.header(APP_CHECK_HEADER);
    let failure: 'missing' | 'invalid' | null = null;

    if (!token) {
      failure = 'missing';
    } else {
      try {
        await verifyToken(token);
      } catch (error) {
        failure = 'invalid';
        logger.debug('App Check verification error', error);
      }
    }

    if (!failure) {
      next();
      return;
    }

    logger.warn('App Check token check failed', {
      appCheck: failure,
      mode,
      method: req.method,
      path: req.path,
      ip: req.ip,
      origin: req.header('origin') || null,
      userAgent: req.header('user-agent') || null,
    });

    if (mode === 'enforce') {
      res.status(401).json({
        success: false,
        code: 'APP_CHECK_FAILED',
        error: 'App verification failed. Please refresh the page and try again.',
      });
      return;
    }

    next();
  };
}
