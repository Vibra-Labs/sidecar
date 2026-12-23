import React from 'react';
// NOTE: ErrorBoundary intentionally uses plain HTML/CSS instead of Mantine components
// because it wraps OUTSIDE MantineProvider in App.js. Using Mantine here would cause
// "MantineProvider not found" errors when the boundary catches errors during initialization.

// Hook to detect system theme since ErrorBoundary wraps outside MantineProvider
const useSystemTheme = (): boolean => {
  const [isDark, setIsDark] = React.useState<boolean>(() => {
    // Check localStorage first for user preference
    const stored = localStorage.getItem('mantine-color-scheme');
    if (stored && stored !== 'auto') return stored === 'dark';

    // Fall back to system preference
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  React.useEffect(() => {
    // Listen for changes to localStorage (theme toggle)
    const handleStorageChange = (e: StorageEvent): void => {
      if (e.key === 'mantine-color-scheme' && e.newValue && e.newValue !== 'auto') {
        setIsDark(e.newValue === 'dark');
      }
    };

    // Listen for system theme changes
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (e: MediaQueryListEvent): void => {
      const stored = localStorage.getItem('mantine-color-scheme');
      // Only update if not explicitly set by user
      if (!stored || stored === 'auto') {
        setIsDark(e.matches);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    mediaQuery.addEventListener('change', handleMediaChange);

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      mediaQuery.removeEventListener('change', handleMediaChange);
    };
  }, []);

  return isDark;
};

export type ErrorBoundaryLevel = 'app' | 'page' | 'component';

export interface ErrorBoundaryProps {
  children?: React.ReactNode;
  level?: ErrorBoundaryLevel;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
  retryCount: number;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { 
      hasError: false, 
      error: null, 
      errorInfo: null,
      retryCount: 0
    };
  }

  static getDerivedStateFromError(_error: Error): Partial<ErrorBoundaryState> {
    // Update state so the next render will show the fallback UI
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    // Log error details for debugging
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    
    this.setState({
      error,
      errorInfo,
      hasError: true
    });

    // Track error in analytics (if implemented)
    if (window.gtag) {
      window.gtag('event', 'exception', {
        description: error.toString(),
        fatal: false
      });
    }
    // Track in Amplitude
    if (window.amplitude) {
      window.amplitude.track('Error', {
        error_type: 'component_error',
        error_message: error.toString().substring(0, 150)
      });
    }
  }

  handleRetry = (): void => {
    this.setState(prevState => ({
      hasError: false,
      error: null,
      errorInfo: null,
      retryCount: prevState.retryCount + 1
    }));
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return <ErrorFallback 
        error={this.state.error}
        errorInfo={this.state.errorInfo}
        onRetry={this.handleRetry}
        retryCount={this.state.retryCount}
        level={this.props.level || 'component'}
      />;
    }

    return this.props.children;
  }
}

// Theme-aware styles for ErrorBoundary (no Mantine dependency)
type StyleKey =
  | 'container' | 'card' | 'iconWrapper' | 'icon' | 'title' | 'description' | 'buttonGroup' | 'button'
  | 'primaryButton' | 'secondaryButton' | 'subtleButton' | 'alert' | 'alertTitle' | 'alertText' | 'codeBlock' | 'divider';

const getStyles = (isDark: boolean): Record<StyleKey, React.CSSProperties> => ({
  container: {
    maxWidth: '600px',
    margin: '40px auto',
    padding: '0 20px',
    fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif',
  },
  card: {
    backgroundColor: isDark ? '#1a1a1a' : '#ffffff',
    borderRadius: '12px',
    border: isDark ? '1px solid #333333' : '1px solid #e2e8f0',
    padding: '40px',
    textAlign: 'center',
  },
  iconWrapper: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '60px',
    height: '60px',
    borderRadius: '50%',
    backgroundColor: isDark ? '#3f1f1f' : '#fee2e2',
    marginBottom: '20px',
  },
  icon: {
    width: '30px',
    height: '30px',
    color: isDark ? '#f87171' : '#dc2626',
  },
  title: {
    fontSize: '20px',
    fontWeight: 600,
    color: isDark ? '#ffffff' : '#1a1a1a',
    margin: '0 0 12px 0',
  },
  description: {
    fontSize: '14px',
    color: isDark ? '#c1c2c5' : '#666666',
    margin: '0 0 24px 0',
    lineHeight: 1.6,
  },
  buttonGroup: {
    display: 'flex',
    gap: '12px',
    justifyContent: 'center',
    flexWrap: 'wrap',
    marginBottom: '16px',
  },
  button: {
    padding: '10px 20px',
    borderRadius: '8px',
    fontSize: '14px',
    fontWeight: 500,
    cursor: 'pointer',
    border: 'none',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '8px',
    transition: 'all 0.2s ease',
  },
  primaryButton: {
    backgroundColor: '#7c3aed',
    color: '#ffffff',
  },
  secondaryButton: {
    backgroundColor: isDark ? '#2a2a2a' : '#f3f4f6',
    color: isDark ? '#c1c2c5' : '#374151',
  },
  subtleButton: {
    backgroundColor: 'transparent',
    color: isDark ? '#909296' : '#6b7280',
    padding: '8px 16px',
    fontSize: '13px',
  },
  alert: {
    backgroundColor: isDark ? '#3d2f0f' : '#fef3c7',
    border: isDark ? '1px solid #92400e' : '1px solid #f59e0b',
    borderRadius: '8px',
    padding: '12px 16px',
    marginTop: '16px',
    textAlign: 'left',
  },
  alertTitle: {
    fontSize: '14px',
    fontWeight: 600,
    color: isDark ? '#fbbf24' : '#92400e',
    margin: '0 0 4px 0',
  },
  alertText: {
    fontSize: '13px',
    color: isDark ? '#fde68a' : '#a16207',
    margin: 0,
  },
  codeBlock: {
    backgroundColor: isDark ? '#2a1a1a' : '#fef2f2',
    border: isDark ? '1px solid #5f2a2a' : '1px solid #fecaca',
    borderRadius: '6px',
    padding: '12px',
    fontSize: '12px',
    fontFamily: 'monospace',
    color: isDark ? '#fca5a5' : '#991b1b',
    textAlign: 'left',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    maxHeight: '200px',
    overflow: 'auto',
    marginTop: '16px',
  },
  divider: {
    height: '1px',
    backgroundColor: isDark ? '#333333' : '#e5e7eb',
    margin: '24px 0',
  },
});

// SVG icons (inline to avoid Tabler dependency)
const AlertTriangleIcon = ({ style }: { style?: React.CSSProperties }): JSX.Element => (
  <svg style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
    <line x1="12" y1="9" x2="12" y2="13"></line>
    <line x1="12" y1="17" x2="12.01" y2="17"></line>
  </svg>
);

const RefreshIcon = (): JSX.Element => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <polyline points="23 4 23 10 17 10"></polyline>
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
  </svg>
);

const HomeIcon = (): JSX.Element => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
    <polyline points="9 22 9 12 15 12 15 22"></polyline>
  </svg>
);

interface ErrorFallbackProps {
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
  onRetry: () => void;
  retryCount: number;
  level: ErrorBoundaryLevel;
}

const ErrorFallback = ({ error, errorInfo, onRetry, retryCount, level }: ErrorFallbackProps): JSX.Element => {
  const isDevelopment = process.env.NODE_ENV === 'development';
  const [copied, setCopied] = React.useState<boolean>(false);
  const isDark = useSystemTheme();
  const styles = getStyles(isDark);

  const getErrorTitle = (level: ErrorBoundaryLevel): string => {
    switch (level) {
      case 'app': return 'Something went wrong';
      case 'page': return "This page couldn't load";
      case 'component': return "This section couldn't load";
      default: return 'Something went wrong';
    }
  };

  const getErrorMessage = (level: ErrorBoundaryLevel): string => {
    switch (level) {
      case 'app': return 'Sidecar hit an unexpected error. Reload the page to continue.';
      case 'page': return 'Try again, or go back to the dashboard. Your data is safe.';
      case 'component': return 'Try again. The rest of the page still works.';
      default: return 'Reload the page to continue.';
    }
  };

  const getErrorReport = (): string => {
    return `Error Report
================
Time: ${new Date().toISOString()}
Page: ${window.location.href}
Level: ${level}
Retry Count: ${retryCount}

Error: ${error?.toString() || 'Unknown error'}

Stack Trace:
${errorInfo?.componentStack || 'Not available'}

User Agent: ${navigator.userAgent}`;
  };

  const handleCopyError = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(getErrorReport());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error('Failed to copy:', e);
    }
  };

  const shouldShowRetry = retryCount < 3;
  const shouldShowDebugInfo = isDevelopment || retryCount >= 2;

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        {/* Error Icon */}
        <div style={styles.iconWrapper}>
          <AlertTriangleIcon style={styles.icon} />
        </div>

        {/* Error Title */}
        <h2 style={styles.title}>{getErrorTitle(level)}</h2>

        {/* Error Description */}
        <p style={styles.description}>{getErrorMessage(level)}</p>

        {/* Action Buttons */}
        <div style={styles.buttonGroup}>
          {shouldShowRetry && (
            <button
              style={{ ...styles.button, ...styles.primaryButton }}
              onClick={onRetry}
            >
              <RefreshIcon /> Try again
            </button>
          )}

          <button
            style={{ ...styles.button, ...styles.secondaryButton }}
            onClick={() => { window.location.href = '/app/dashboard'; }}
          >
            <HomeIcon /> Go to dashboard
          </button>

          <button
            style={{ ...styles.button, ...styles.subtleButton }}
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </div>

        <div style={{ ...styles.buttonGroup, marginTop: '8px' }}>
          <button
            style={{ ...styles.button, ...styles.subtleButton }}
            onClick={handleCopyError}
            title="Copy error details to send to support"
          >
            {copied ? 'Copied' : 'Copy error details'}
          </button>
        </div>

        {/* Retry Information */}
        {retryCount > 0 && (
          <div style={styles.alert}>
            <p style={styles.alertText}>
              {retryCount >= 3
                ? 'This keeps failing. Reload the page, and if it still fails, send us the error details.'
                : `This has failed ${retryCount} time(s).`}
            </p>
          </div>
        )}

        {/* Debug Information */}
        {shouldShowDebugInfo && error && (
          <>
            <div style={styles.divider} />
            <div style={{ textAlign: 'left' }}>
              <p style={{ ...styles.alertTitle, color: isDark ? '#c1c2c5' : '#374151' }}>Technical details</p>
              <div style={styles.codeBlock}>
                {error.toString()}
              </div>
              {errorInfo && errorInfo.componentStack && (
                <div style={{ ...styles.codeBlock, fontSize: '11px' }}>
                  {errorInfo.componentStack}
                </div>
              )}
            </div>
          </>
        )}

      </div>
    </div>
  );
};

// HOC for wrapping components with error boundaries
export const withErrorBoundary = <P extends object>(
  Component: React.ComponentType<P>,
  level: ErrorBoundaryLevel = 'component'
): React.FC<P> => {
  const WrappedComponent = (props: P): JSX.Element => (
    <ErrorBoundary level={level}>
      <Component {...props} />
    </ErrorBoundary>
  );

  WrappedComponent.displayName = `withErrorBoundary(${Component.displayName || Component.name})`;
  return WrappedComponent;
};

export default ErrorBoundary;