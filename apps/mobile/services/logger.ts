/**
 * Logger utility for development-only logging
 * Prevents debug logs from appearing in production builds
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LoggerConfig {
  enabled: boolean;
  minLevel: LogLevel;
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const config: LoggerConfig = {
  enabled: __DEV__,
  minLevel: 'debug',
};

function shouldLog(level: LogLevel): boolean {
  if (!config.enabled) return false;
  return LOG_LEVELS[level] >= LOG_LEVELS[config.minLevel];
}

function formatMessage(level: LogLevel, tag: string, ...args: any[]): string[] {
  const timestamp = new Date().toISOString().split('T')[1].replace('Z', '');
  const prefix = `[${timestamp}] [${level.toUpperCase()}] [${tag}]`;
  return [prefix, ...args];
}

export const logger = {
  /**
   * Debug level logging - only shown in development
   * Use for detailed debugging information
   */
  debug: (tag: string, ...args: any[]) => {
    if (shouldLog('debug')) {
      console.log(...formatMessage('debug', tag, ...args));
    }
  },

  /**
   * Info level logging - only shown in development
   * Use for general information about app state
   */
  info: (tag: string, ...args: any[]) => {
    if (shouldLog('info')) {
      console.info(...formatMessage('info', tag, ...args));
    }
  },

  /**
   * Warn level logging - shown in development
   * Use for potentially problematic situations
   */
  warn: (tag: string, ...args: any[]) => {
    if (shouldLog('warn')) {
      console.warn(...formatMessage('warn', tag, ...args));
    }
  },

  /**
   * Error level logging - always shown
   * Use for errors that need attention
   */
  error: (tag: string, ...args: any[]) => {
    // Errors are always logged, even in production
    console.error(...formatMessage('error', tag, ...args));
  },

  /**
   * Configure the logger
   */
  configure: (newConfig: Partial<LoggerConfig>) => {
    Object.assign(config, newConfig);
  },
};

export default logger;
