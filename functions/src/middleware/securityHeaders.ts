/**
 * Security Headers Middleware
 *
 * Adds essential security headers to protect against common web vulnerabilities:
 * - Content-Security-Policy: Prevents XSS attacks
 * - X-Frame-Options: Prevents clickjacking
 * - X-Content-Type-Options: Prevents MIME sniffing
 * - X-XSS-Protection: Legacy XSS protection
 * - Strict-Transport-Security: Enforces HTTPS
 * - Referrer-Policy: Controls referrer information
 * - Permissions-Policy: Controls browser features
 */

import { Request, Response, NextFunction } from 'express';

interface SecurityHeadersConfig {
  // If true, use stricter CSP for API-only endpoints (no inline scripts)
  apiOnly?: boolean;
  // Additional allowed origins for frame-ancestors
  frameAncestors?: string[];
  // Skip HSTS (for development)
  skipHSTS?: boolean;
}

const DEFAULT_CONFIG: SecurityHeadersConfig = {
  apiOnly: true,
  frameAncestors: [],
  skipHSTS: false,
};

/**
 * Create security headers middleware
 */
export function createSecurityHeaders(config: SecurityHeadersConfig = {}) {
  const options = { ...DEFAULT_CONFIG, ...config };

  return (req: Request, res: Response, next: NextFunction): void => {
    // X-Content-Type-Options: Prevent MIME type sniffing
    res.setHeader('X-Content-Type-Options', 'nosniff');

    // X-Frame-Options: Prevent clickjacking (legacy, superseded by CSP frame-ancestors)
    res.setHeader('X-Frame-Options', 'DENY');

    // X-XSS-Protection: Enable legacy XSS filter (for older browsers)
    // Note: Modern browsers use CSP instead, but this helps older ones
    res.setHeader('X-XSS-Protection', '1; mode=block');

    // Referrer-Policy: Control how much referrer info is sent
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Permissions-Policy: Restrict browser features
    res.setHeader('Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()'
    );

    // Strict-Transport-Security: Enforce HTTPS
    // Only apply in production (Firebase Functions are always HTTPS)
    if (!options.skipHSTS && process.env.NODE_ENV !== 'development') {
      // max-age=31536000 = 1 year
      // includeSubDomains: Apply to all subdomains
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // Content-Security-Policy: Prevent XSS and data injection attacks
    // This is a strict policy for API endpoints
    if (options.apiOnly) {
      // API endpoints: Very strict CSP - no scripts, no inline styles
      const cspDirectives = [
        "default-src 'none'",           // Block everything by default
        "frame-ancestors 'none'",       // Prevent framing (clickjacking)
        "base-uri 'none'",              // Prevent base tag injection
        "form-action 'none'",           // Prevent form submissions to other origins
      ];

      res.setHeader('Content-Security-Policy', cspDirectives.join('; '));
    } else {
      // Frontend-serving endpoints (if any): More permissive but still secure
      const frameAncestors = options.frameAncestors?.length
        ? `'self' ${options.frameAncestors.join(' ')}`
        : "'none'";

      const cspDirectives = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",  // Many UI frameworks need inline styles
        "img-src 'self' data: https:",
        "font-src 'self'",
        "connect-src 'self' https:",
        `frame-ancestors ${frameAncestors}`,
        "base-uri 'self'",
        "form-action 'self'",
      ];

      res.setHeader('Content-Security-Policy', cspDirectives.join('; '));
    }

    next();
  };
}

/**
 * Pre-configured security headers for API endpoints
 */
export const apiSecurityHeaders = createSecurityHeaders({
  apiOnly: true,
  skipHSTS: false,
});

/**
 * Security headers for development (skips HSTS)
 */
export const devSecurityHeaders = createSecurityHeaders({
  apiOnly: true,
  skipHSTS: true,
});

export default apiSecurityHeaders;
