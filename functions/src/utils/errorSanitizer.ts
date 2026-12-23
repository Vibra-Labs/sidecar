/**
 * Error sanitization utility to prevent leaking internal system details
 * to client-side applications
 */

export interface SanitizedError {
  code: string;
  message: string;
  details?: string;
}

// Map of safe error messages for common error patterns
const SAFE_ERROR_MESSAGES: Record<string, string> = {
  // Database errors
  'FIRESTORE_': 'Database operation failed',
  'PERMISSION_DENIED': 'Access denied',
  'NOT_FOUND': 'Resource not found',
  'ALREADY_EXISTS': 'Resource already exists',
  
  // Authentication errors
  'AUTH_': 'Authentication failed',
  'TOKEN_': 'Authentication token invalid',
  'UNAUTHORIZED': 'Access unauthorized',
  
  // External API errors
  'THREADS_': 'Threads API error',
  'OPENAI_': 'AI service error',
  'NETWORK_': 'Network connection failed',
  
  // Rate limiting
  'QUOTA_EXCEEDED': 'Rate limit exceeded',
  'TOO_MANY_REQUESTS': 'Too many requests',
  
  // Validation errors
  'INVALID_': 'Invalid input provided',
  'MISSING_': 'Required information missing',
};

// Sensitive patterns that should never be exposed
const SENSITIVE_PATTERNS = [
  /firebase\.com/gi,
  /googleapis\.com/gi,
  /openai\.com/gi,
  /api[_-]?key/gi,
  /secret/gi,
  /password/gi,
  /token/gi,
  /credential/gi,
  /authorization/gi,
  /bearer/gi,
  /oauth/gi,
  /jwt/gi,
  /localhost:\d+/gi,
  /127\.0\.0\.1/gi,
  /internal/gi,
  /database/gi,
  /collection/gi,
  /document/gi,
  /firestore/gi,
  /\.ts:\d+/gi, // TypeScript file references
  /\.js:\d+/gi, // JavaScript file references
  /at\s+\w+\s+\(/gi, // Stack trace patterns
  /Error:\s+/gi,
];

/**
 * Sanitize error messages for client consumption
 */
export function sanitizeError(
  error: unknown, 
  fallbackCode: string = 'INTERNAL_ERROR',
  fallbackMessage: string = 'An internal error occurred'
): SanitizedError {
  let errorMessage = '';
  let errorCode = fallbackCode;
  
  // Extract basic error information
  if (error instanceof Error) {
    errorMessage = error.message;
    errorCode = error.name || fallbackCode;
  } else if (typeof error === 'string') {
    errorMessage = error;
  } else {
    errorMessage = fallbackMessage;
  }
  
  // Check for known safe error patterns
  for (const [pattern, safeMessage] of Object.entries(SAFE_ERROR_MESSAGES)) {
    if (errorMessage.toUpperCase().includes(pattern)) {
      return {
        code: errorCode,
        message: safeMessage
      };
    }
  }
  
  // Remove sensitive information
  let sanitizedMessage = errorMessage;
  for (const pattern of SENSITIVE_PATTERNS) {
    sanitizedMessage = sanitizedMessage.replace(pattern, '[REDACTED]');
  }
  
  // If message was heavily redacted or looks suspicious, use fallback
  if (sanitizedMessage.includes('[REDACTED]') || 
      sanitizedMessage.length < errorMessage.length * 0.5) {
    return {
      code: errorCode,
      message: fallbackMessage
    };
  }
  
  // Keep the message if it seems safe
  return {
    code: errorCode,
    message: sanitizedMessage
  };
}

/**
 * Sanitize error for logging (keeps more detail for server-side debugging)
 */
export function sanitizeErrorForLogging(error: unknown): string {
  if (error instanceof Error) {
    // Remove only the most sensitive patterns from logs
    let logMessage = error.stack || error.message;
    logMessage = logMessage.replace(/api[_-]?key[=:]\s*[\w-]+/gi, 'api_key=[REDACTED]');
    logMessage = logMessage.replace(/secret[=:]\s*[\w-]+/gi, 'secret=[REDACTED]');
    logMessage = logMessage.replace(/password[=:]\s*[\w-]+/gi, 'password=[REDACTED]');
    logMessage = logMessage.replace(/bearer\s+[\w.-]+/gi, 'bearer [REDACTED]');
    return logMessage;
  }
  
  return String(error);
}

/**
 * Common error codes for consistent API responses
 */
export const ERROR_CODES = {
  // Authentication & Authorization
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  AUTH_INVALID: 'AUTH_INVALID',
  ACCESS_DENIED: 'ACCESS_DENIED',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  
  // Validation
  INVALID_INPUT: 'INVALID_INPUT',
  MISSING_PARAMETER: 'MISSING_PARAMETER',
  INVALID_FORMAT: 'INVALID_FORMAT',
  
  // Resources
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  RESOURCE_CONFLICT: 'RESOURCE_CONFLICT',
  RESOURCE_LIMIT_EXCEEDED: 'RESOURCE_LIMIT_EXCEEDED',
  
  // External Services
  EXTERNAL_SERVICE_ERROR: 'EXTERNAL_SERVICE_ERROR',
  EXTERNAL_SERVICE_UNAVAILABLE: 'EXTERNAL_SERVICE_UNAVAILABLE',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  
  // Internal
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  DATABASE_ERROR: 'DATABASE_ERROR',
  CONFIG_ERROR: 'CONFIG_ERROR',
} as const;

/**
 * Create a standardized error response
 */
export function createErrorResponse(
  error: unknown,
  code?: string,
  userMessage?: string
): { code: string; message: string; timestamp: string } {
  const sanitized = sanitizeError(error, code, userMessage);
  
  return {
    code: sanitized.code,
    message: sanitized.message,
    timestamp: new Date().toISOString()
  };
}