/**
 * Frontend error handling and sanitization utility
 * Prevents sensitive information from being displayed to users
 */

/** Error shapes we know how to read: Error/FirebaseError ({ message, code }) or API bodies ({ error, code }). */
export interface ErrorLike {
  message?: string;
  error?: string;
  code?: string;
}

export interface ErrorNotificationData {
  title: string;
  message: string;
  color: string;
  autoClose: number;
}

/** The part of Mantine's `notifications` this module uses. */
export interface NotificationsApi {
  show: (data: ErrorNotificationData) => unknown;
}

export interface ApiResponseLike {
  ok: boolean;
  status: number;
}

export interface ErrorBoundaryInfo {
  userMessage: string;
  shouldShow: boolean;
  technicalDetails: string | null;
}

// Map of safe user-facing error messages
const USER_FRIENDLY_MESSAGES: Record<string, string> = {
  // Authentication errors
  'auth/user-not-found': 'Account not found. Please check your email address.',
  'auth/wrong-password': 'Incorrect password. Please try again.',
  'auth/too-many-requests': 'Too many failed attempts. Please try again later.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/email-already-in-use': 'An account with this email already exists.',
  'auth/weak-password': 'Password should be at least 8 characters.',
  'auth/requires-recent-login': 'Please sign in again to continue.',
  'auth/credential-already-in-use': 'This email is already linked to another account.',
  'auth/provider-already-linked': 'This sign-in method is already linked to your account.',
  'auth/invalid-credential': 'Invalid email or password. Please try again.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled. Please contact support.',
  'auth/missing-android-pkg-name': 'Something went wrong. Please try again.',
  'auth/missing-continue-uri': 'Something went wrong. Please try again.',
  'auth/missing-ios-bundle-id': 'Something went wrong. Please try again.',
  'auth/invalid-continue-uri': 'Something went wrong. Please try again.',
  'auth/unauthorized-continue-uri': 'Something went wrong. Please try again.',
  'auth/user-token-expired': 'Your session has expired. Please sign in again.',
  'auth/invalid-user-token': 'Your session is invalid. Please sign in again.',
  'auth/network-request-failed': 'Network error. Please check your internet connection.',

  // Network errors
  'network': 'Network error. Please check your internet connection.',
  'timeout': 'Request timed out. Please try again.',
  'connection': 'Connection error. Please try again.',

  // API errors
  'unauthorized': 'Access denied. Please sign in again.',
  'forbidden': 'You do not have permission to perform this action.',
  'not-found': 'The requested resource was not found.',
  'conflict': 'This action conflicts with existing data.',
  'rate-limit': 'Too many requests. Please wait a moment and try again.',
  'service-unavailable': 'Service temporarily unavailable. Please try again later.',

  // Validation errors
  'invalid-input': 'Please check your input and try again.',
  'missing-data': 'Required information is missing.',
  'invalid-format': 'Invalid format. Please check your input.',

  // Generic fallbacks
  'default': 'Something went wrong. Please try again.',
  'unknown': 'An unexpected error occurred. Please try again.',
};

// Patterns that should not be shown to users.
// No `g` flag: a global regex keeps lastIndex between .test() calls, which let a
// sensitive message through right after another sensitive message.
const SENSITIVE_PATTERNS: RegExp[] = [
  /firebase/i,
  /internal/i,
  /server/i,
  /database/i,
  /api[_-]?key/i,
  /token/i,
  /secret/i,
  /credential/i,
  /localhost/i,
  /127\.0\.0\.1/i,
  /error:\s*\d+/i,
  /stack trace/i,
  /\bat\s+\w+/i, // Stack trace patterns
  /\.js:\d+/i,
  /\.ts:\d+/i,
  /function\s+\w+/i,
];

/**
 * Sanitize error for user display
 * @param error - The error to sanitize (Error, string, or { message | error, code })
 * @param fallbackMessage - Default message if error can't be safely displayed
 * @returns User-friendly error message
 */
export function sanitizeErrorMessage(
  error: unknown,
  fallbackMessage: string = 'Something went wrong. Please try again.'
): string {
  let errorMessage = '';
  let errorCode = '';
  const errorObject = typeof error === 'object' && error !== null ? (error as ErrorLike) : null;

  // Extract error information
  if (typeof error === 'string') {
    errorMessage = error;
  } else if (errorObject?.message) {
    errorMessage = errorObject.message;
    errorCode = errorObject.code || '';
  } else if (errorObject?.error) {
    errorMessage = errorObject.error;
    errorCode = errorObject.code || '';
  } else {
    return fallbackMessage;
  }

  // Check for exact error code match first (highest priority)
  if (errorCode && USER_FRIENDLY_MESSAGES[errorCode]) {
    return USER_FRIENDLY_MESSAGES[errorCode];
  }

  // Check for known error codes with partial matching
  const lowerCode = errorCode.toLowerCase();
  for (const [pattern, message] of Object.entries(USER_FRIENDLY_MESSAGES)) {
    if (lowerCode.includes(pattern)) {
      return message;
    }
  }

  // Check message content for known patterns
  const lowerMessage = errorMessage.toLowerCase();
  for (const [pattern, message] of Object.entries(USER_FRIENDLY_MESSAGES)) {
    if (lowerMessage.includes(pattern)) {
      return message;
    }
  }

  // Check if message contains sensitive information
  for (const pattern of SENSITIVE_PATTERNS) {
    if (pattern.test(errorMessage)) {
      return fallbackMessage;
    }
  }

  // If message seems safe and is reasonable length, use it
  if (errorMessage.length > 0 && errorMessage.length < 200) {
    // Clean up common error prefixes
    const cleanMessage = errorMessage
      .replace(/^error:\s*/gi, '')
      .replace(/^firebase:\s*/gi, '')
      .replace(/^\w+error:\s*/gi, '')
      .trim();

    if (cleanMessage.length > 0) {
      return cleanMessage;
    }
  }

  return fallbackMessage;
}

/**
 * Get user-friendly message for specific error types
 */
export function getErrorMessage(errorType: string, customMessage?: string | null): string {
  const message = USER_FRIENDLY_MESSAGES[errorType] || customMessage || USER_FRIENDLY_MESSAGES.default;
  return message;
}

/**
 * Log error safely (removes sensitive info for client-side logging)
 */
export function logError(error: unknown, context: string = ''): void {
  if (process.env.NODE_ENV === 'development') {
    console.group(`🔴 Error ${context ? `(${context})` : ''}`);
    console.error('Original error:', error);
    console.log('Sanitized message:', sanitizeErrorMessage(error));
    console.groupEnd();
  } else {
    // In production, only log sanitized version
    console.error(`Error${context ? ` (${context})` : ''}:`, sanitizeErrorMessage(error));
  }
}

/**
 * Show user notification with sanitized error message
 */
export function showErrorNotification(
  notifications: NotificationsApi,
  error: unknown,
  title: string = 'Error',
  customMessage: string | null = null
): void {
  const message = customMessage || sanitizeErrorMessage(error);

  logError(error, 'notification');

  notifications.show({
    title,
    message,
    color: 'red',
    autoClose: 5000,
  });
}

/**
 * Handle API response errors consistently
 */
export function handleApiError(
  response: ApiResponseLike,
  fallbackMessage: string = 'Request failed. Please try again.'
): string | null {
  if (response.ok) return null;

  // Common HTTP status code messages
  const statusMessages: Record<number, string> = {
    400: 'Invalid request. Please check your input.',
    401: 'Authentication required. Please sign in again.',
    403: 'Access denied. You do not have permission for this action.',
    404: 'Resource not found.',
    409: 'Conflict with existing data.',
    429: 'Too many requests. Please wait and try again.',
    500: 'Server error. Please try again later.',
    502: 'Service temporarily unavailable.',
    503: 'Service temporarily unavailable.',
  };

  return statusMessages[response.status] || fallbackMessage;
}

/**
 * Error boundary helper for React components
 */
export function createErrorBoundaryInfo(
  error: Error,
  errorInfo: { componentStack?: string | null }
): ErrorBoundaryInfo {
  logError(error, 'React Error Boundary');

  return {
    userMessage: 'Something went wrong with this component. Please refresh the page.',
    shouldShow: process.env.NODE_ENV === 'development',
    technicalDetails: process.env.NODE_ENV === 'development'
      ? `${error.message}\n${errorInfo.componentStack}`
      : null
  };
}
