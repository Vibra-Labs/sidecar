/**
 * Logger Utility for Cloud Functions
 *
 * Centralized logging that respects environment settings.
 * Uses structured logging format for better Cloud Logging integration.
 *
 * Usage:
 *   import logger from '../utils/logger';
 *   logger.info('User logged in', { userId });
 *   logger.error('Failed to fetch data', error);
 *   logger.warn('Deprecated API usage');
 *   logger.debug('Debug info', data);
 */

const isDevelopment = process.env.NODE_ENV !== 'production';
const isVerbose = process.env.VERBOSE_LOGGING === 'true';

interface LogContext {
  [key: string]: unknown;
}

/**
 * Convert any values to a LogContext object
 */
const toContext = (...values: unknown[]): LogContext | undefined => {
  if (values.length === 0) {
    return undefined;
  }

  // Single value handling
  if (values.length === 1) {
    const value = values[0];
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'object' && !Array.isArray(value) && !(value instanceof Error)) {
      return value as LogContext;
    }
    return { data: value };
  }

  // Multiple values - wrap each with index
  const result: LogContext = {};
  values.forEach((value, index) => {
    if (value instanceof Error) {
      result[`error${index > 0 ? index : ''}`] = { message: value.message, stack: value.stack };
    } else if (value !== undefined && value !== null) {
      result[`data${index > 0 ? index : ''}`] = value;
    }
  });
  return Object.keys(result).length > 0 ? result : undefined;
};

const formatMessage = (level: string, message: string, context?: LogContext): string => {
  const timestamp = new Date().toISOString();
  const contextStr = context ? ` ${JSON.stringify(context)}` : '';
  return `[${timestamp}] [${level}] ${message}${contextStr}`;
};

const logger = {
  /**
   * Log info messages (production: minimal, development: all)
   */
  info: (message: string, ...args: unknown[]): void => {
    if (isDevelopment || isVerbose) {
      console.log(formatMessage('INFO', message, toContext(...args)));
    }
  },

  /**
   * Log debug messages (development only)
   */
  debug: (message: string, ...args: unknown[]): void => {
    if (isDevelopment) {
      console.log(formatMessage('DEBUG', message, toContext(...args)));
    }
  },

  /**
   * Log warnings (always)
   */
  warn: (message: string, ...args: unknown[]): void => {
    console.warn(formatMessage('WARN', message, toContext(...args)));
  },

  /**
   * Log errors (always)
   */
  error: (message: string, ...args: unknown[]): void => {
    // Special handling for Error objects
    const context: LogContext = {};
    args.forEach((arg, index) => {
      if (arg instanceof Error) {
        context[`error${index > 0 ? index : ''}`] = { message: arg.message, stack: arg.stack };
      } else if (arg !== undefined && arg !== null) {
        if (typeof arg === 'object' && !Array.isArray(arg)) {
          Object.assign(context, arg);
        } else {
          context[`data${index > 0 ? index : ''}`] = arg;
        }
      }
    });
    console.error(formatMessage('ERROR', message, Object.keys(context).length > 0 ? context : undefined));
  },

  /**
   * Log with custom prefix (development only)
   */
  log: (prefix: string, message: string, ...args: unknown[]): void => {
    if (isDevelopment) {
      console.log(formatMessage(prefix, message, toContext(...args)));
    }
  },

  /**
   * Log API request (useful for debugging)
   */
  request: (method: string, path: string, context?: LogContext): void => {
    if (isDevelopment || isVerbose) {
      console.log(formatMessage('REQUEST', `${method} ${path}`, context));
    }
  },

  /**
   * Log API response (useful for debugging)
   */
  response: (status: number, path: string, duration?: number): void => {
    if (isDevelopment || isVerbose) {
      console.log(formatMessage('RESPONSE', `${status} ${path}`, { durationMs: duration }));
    }
  },
};

export default logger;
