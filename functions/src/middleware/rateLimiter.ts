/**
 * Rate limiting middleware for API endpoints
 * Prevents abuse and ensures fair usage across users
 */

import { Request, Response, NextFunction } from 'express';
// import { FirestoreDAO } from '../dao/firestore';
import { AuthenticatedRequest } from './auth';

interface RateLimitConfig {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Max requests per window
  keyGenerator?: (req: Request) => string; // Custom key generator
  skipSuccessfulRequests?: boolean; // Don't count successful requests
  skipFailedRequests?: boolean; // Don't count failed requests
  message?: string; // Custom error message
}

interface RateLimitEntry {
  count: number;
  resetTime: number;
  windowStart: number;
  maxRequests: number; // Store limit for status checks
}

// In-memory storage for rate limiting (consider Redis for production scaling)
const rateLimitStore = new Map<string, RateLimitEntry>();

// Cleanup old entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateLimitStore.entries()) {
    if (now > entry.resetTime) {
      rateLimitStore.delete(key);
    }
  }
}, 60000); // Cleanup every minute

/**
 * Default key generator uses IP address
 */
function defaultKeyGenerator(req: Request): string {
  return req.ip || req.connection.remoteAddress || 'unknown';
}

/**
 * User-based key generator for authenticated endpoints
 */
export function userKeyGenerator(req: Request): string {
  const authReq = req as AuthenticatedRequest;
  return authReq.user?.uid || defaultKeyGenerator(req);
}

/**
 * IP-based key generator for public endpoints
 */
export function ipKeyGenerator(req: Request): string {
  return defaultKeyGenerator(req);
}

/**
 * Combined key generator for endpoints that can be used by both auth and public
 */
export function combinedKeyGenerator(req: Request): string {
  const authReq = req as AuthenticatedRequest;
  if (authReq.user?.uid) {
    return `user:${authReq.user.uid}`;
  }
  return `ip:${defaultKeyGenerator(req)}`;
}

/**
 * Create rate limiting middleware
 */
export function createRateLimit(config: RateLimitConfig) {
  const {
    windowMs,
    maxRequests,
    keyGenerator = defaultKeyGenerator,
    skipSuccessfulRequests = false,
    skipFailedRequests = false,
    message = 'Too many requests. Please try again later.'
  } = config;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const key = keyGenerator(req);
    const now = Date.now();
    
    // Get or create rate limit entry
    let entry = rateLimitStore.get(key);
    
    if (!entry || now > entry.resetTime) {
      // Create new window
      entry = {
        count: 0,
        resetTime: now + windowMs,
        windowStart: now,
        maxRequests
      };
      rateLimitStore.set(key, entry);
    }
    
    // Check if limit exceeded
    if (entry.count >= maxRequests) {
      res.status(429).json({
        code: 'RATE_LIMIT_EXCEEDED',
        message,
        retryAfter: Math.ceil((entry.resetTime - now) / 1000),
        limit: maxRequests,
        remaining: 0,
        reset: new Date(entry.resetTime).toISOString()
      });
      return;
    }
    
    // Increment counter
    entry.count++;
    
    // Add rate limit headers
    res.set({
      'X-RateLimit-Limit': maxRequests.toString(),
      'X-RateLimit-Remaining': Math.max(0, maxRequests - entry.count).toString(),
      'X-RateLimit-Reset': new Date(entry.resetTime).toISOString(),
      'X-RateLimit-Window': windowMs.toString()
    });
    
    // Handle response counting
    if (!skipSuccessfulRequests || !skipFailedRequests) {
      const originalSend = res.send;
      res.send = function(data) {
        const shouldSkip = 
          (skipSuccessfulRequests && res.statusCode < 400) ||
          (skipFailedRequests && res.statusCode >= 400);
        
        if (shouldSkip && entry) {
          entry.count = Math.max(0, entry.count - 1);
        }
        
        return originalSend.call(this, data);
      };
    }
    
    next();
  };
}

/**
 * Predefined rate limiters for common use cases
 */

// Strict rate limiting for expensive operations (AI, external APIs)
export const strictRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 10,
  keyGenerator: userKeyGenerator,
  message: 'Rate limit exceeded for this operation. Please try again in 15 minutes.'
});

// Standard rate limiting for authenticated API endpoints
export const standardRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 100,
  keyGenerator: userKeyGenerator,
  message: 'Too many requests. Please try again in a few minutes.'
});

// Lenient rate limiting for read-only operations
export const lenientRateLimit = createRateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  maxRequests: 60,
  keyGenerator: userKeyGenerator,
  skipSuccessfulRequests: true,
  message: 'Too many requests. Please slow down.'
});

// Public endpoint rate limiting (by IP)
export const publicRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 50,
  keyGenerator: ipKeyGenerator,
  message: 'Too many requests from this IP. Please try again later.'
});

// Authentication rate limiting (prevent brute force)
export const authRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 50, // Increased for OAuth flows that may require retries during development
  keyGenerator: ipKeyGenerator,
  skipSuccessfulRequests: true,
  message: 'Too many authentication attempts. Please try again in 15 minutes.'
});

// AI operation rate limiting (very strict)
export const aiRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  maxRequests: 50, // Generous for premium users
  keyGenerator: userKeyGenerator,
  message: 'AI operation rate limit exceeded. Please try again in an hour.'
});

// Admin operation rate limiting (more generous since admins are trusted)
export const adminRateLimit = createRateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  maxRequests: 100,
  keyGenerator: userKeyGenerator,
  message: 'Admin operation rate limit exceeded. Please slow down.'
});

/**
 * Get current rate limit status for a key
 */
export function getRateLimitStatus(key: string): {
  count: number;
  remaining: number;
  resetTime: number;
  isLimited: boolean;
  maxRequests: number;
} | null {
  const entry = rateLimitStore.get(key);
  if (!entry) {
    return null;
  }

  const now = Date.now();
  if (now > entry.resetTime) {
    rateLimitStore.delete(key);
    return null;
  }

  return {
    count: entry.count,
    remaining: Math.max(0, entry.maxRequests - entry.count),
    resetTime: entry.resetTime,
    isLimited: entry.count >= entry.maxRequests,
    maxRequests: entry.maxRequests
  };
}

/**
 * Clear rate limit for a specific key (admin function)
 */
export function clearRateLimit(key: string): boolean {
  return rateLimitStore.delete(key);
}

/**
 * Get all active rate limits (admin function)
 */
export function getAllRateLimits(): Array<{
  key: string;
  count: number;
  resetTime: number;
  windowStart: number;
}> {
  const now = Date.now();
  const active = [];
  
  for (const [key, entry] of rateLimitStore.entries()) {
    if (now <= entry.resetTime) {
      active.push({
        key,
        count: entry.count,
        resetTime: entry.resetTime,
        windowStart: entry.windowStart
      });
    }
  }
  
  return active;
}