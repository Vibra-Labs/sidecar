import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import logger from '../utils/logger';

export interface AuthenticatedRequest extends Request {
  user: DecodedIdToken;
  effectiveUserId?: string; // The user ID to use for data access (either real or impersonated)
  isImpersonating?: boolean; // Flag indicating if this is an impersonation session
  impersonationSessionId?: string; // Session ID for audit purposes
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ code: 'AUTH_REQUIRED', message: 'Authorization header required' });
    return;
  }

  const idToken = authHeader.slice(7);

  // Development bypass for emulator (ONLY in development with explicit flag)
  const isDevelopment = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
  const allowDemoToken = process.env.ALLOW_DEMO_TOKEN === 'true';

  if (idToken === 'demo-token' && isDevelopment && allowDemoToken) {
    logger.warn('Using demo token bypass - DEVELOPMENT ONLY');
    (req as AuthenticatedRequest).user = {
      uid: 'demo-user-123',
      email: 'demo@example.com',
    } as DecodedIdToken;
    next();
    return;
  }

  // Reject demo token in production
  if (idToken === 'demo-token') {
    logger.error('Attempted to use demo token in production environment');
    res.status(401).json({ code: 'AUTH_INVALID', message: 'Invalid token' });
    return;
  }

  getAuth()
    .verifyIdToken(idToken)
    .then(async (decodedToken) => {
      const authReq = req as AuthenticatedRequest;
      authReq.user = decodedToken;

      // Check for impersonation session header
      const impersonationSessionId = req.headers['x-impersonation-session'] as string;

      if (impersonationSessionId) {
        logger.debug('Impersonation header received', { sessionId: impersonationSessionId });
        try {
          // Verify the impersonation session exists and is valid
          const db = getFirestore();
          const sessionDoc = await db.collection('impersonationSessions').doc(impersonationSessionId).get();
          logger.debug('Impersonation session lookup', { exists: sessionDoc.exists });

          if (sessionDoc.exists) {
            const session = sessionDoc.data();
            const now = new Date();
            const expiresAt = session?.expiresAt?.toDate();

            logger.debug('Impersonation session data', {
              active: session?.active,
              expiresAt: expiresAt?.toISOString(),
              adminUserId: session?.adminUserId,
              targetUserId: session?.targetUserId,
              requestUserId: decodedToken.uid
            });

            // Check if session is active and not expired
            if (session?.active && expiresAt && expiresAt > now && session.adminUserId === decodedToken.uid) {
              // Valid impersonation session
              authReq.effectiveUserId = session.targetUserId;
              authReq.isImpersonating = true;
              authReq.impersonationSessionId = impersonationSessionId;

              logger.info('Impersonation active', { adminId: decodedToken.uid, targetId: session.targetUserId });
            } else {
              logger.warn('Impersonation session invalid or expired');
              authReq.effectiveUserId = decodedToken.uid;
            }
          } else {
            logger.warn('Impersonation session not found', { sessionId: impersonationSessionId });
            authReq.effectiveUserId = decodedToken.uid;
          }
        } catch (error) {
          logger.error('Error checking impersonation session', error as Error);
          authReq.effectiveUserId = decodedToken.uid;
        }
      } else {
        // No impersonation, use real user ID
        authReq.effectiveUserId = decodedToken.uid;
      }

      next();
    })
    .catch((error) => {
      logger.error('Auth verification failed', error);
      res.status(401).json({ code: 'AUTH_INVALID', message: 'Invalid token' });
    });
}