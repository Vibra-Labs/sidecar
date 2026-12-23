import React, { Component, ErrorInfo, ReactNode } from 'react';
import { View, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Text } from './ui/Text';
import { Button } from './ui/Button';
import { useThemeColors } from '../hooks/useThemeColors';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null, errorInfo: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.setState({ errorInfo });
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  render(): ReactNode {
    const { hasError, error, errorInfo } = this.state;
    const { children, fallback } = this.props;

    if (!hasError) return children;
    if (fallback) return fallback;

    return <ErrorFallback error={error} errorInfo={errorInfo} onReset={this.handleReset} />;
  }
}

interface ErrorFallbackProps {
  error: Error | null;
  errorInfo: ErrorInfo | null;
  onReset: () => void;
}

function ErrorFallback({ error, errorInfo, onReset }: ErrorFallbackProps): React.JSX.Element {
  const { destructive } = useThemeColors();

  return (
    <View className="flex-1 items-center justify-center bg-background p-6">
      <View className="w-full max-w-[400px] items-center">
        <View className="mb-6">
          <Ionicons name="alert-circle" size={64} color={destructive} />
        </View>
        <Text variant="title2" className="mb-2 text-center">
          Something went wrong
        </Text>
        <Text variant="callout" className="mb-8 text-center text-muted-foreground">
          The app encountered an unexpected error. Please try again.
        </Text>
        <Button onPress={onReset}>Try Again</Button>

        {__DEV__ && error && (
          <ScrollView className="mt-6 max-h-[200px] w-full rounded-control bg-muted p-4">
            <Text variant="caption1" className="mb-1 text-destructive-text">
              Error Details (Dev Mode):
            </Text>
            <Text variant="caption2">{error.toString()}</Text>
            {errorInfo?.componentStack ? (
              <>
                <Text variant="caption1" className="mb-1 mt-2 text-destructive-text">
                  Component Stack:
                </Text>
                <Text variant="caption2">{errorInfo.componentStack}</Text>
              </>
            ) : null}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

export default ErrorBoundary;
