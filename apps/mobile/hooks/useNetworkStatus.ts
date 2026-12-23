import { useState, useEffect, useCallback } from 'react';

export interface NetworkStatus {
  isConnected: boolean;
  isInternetReachable: boolean;
  type: string | null;
}

/**
 * Hook to monitor network connectivity status
 * Uses a simple fetch-based approach that works in Expo Go without native modules
 */
export function useNetworkStatus(): NetworkStatus {
  const [status, setStatus] = useState<NetworkStatus>({
    isConnected: true,
    isInternetReachable: true,
    type: null,
  });

  const checkNetworkStatus = useCallback(async () => {
    try {
      // Simple connectivity check using a fast, reliable endpoint
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const response = await fetch('https://www.google.com/generate_204', {
        method: 'HEAD',
        mode: 'no-cors',
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      setStatus({
        isConnected: true,
        isInternetReachable: true,
        type: 'unknown',
      });
    } catch (error) {
      setStatus({
        isConnected: false,
        isInternetReachable: false,
        type: null,
      });
    }
  }, []);

  useEffect(() => {
    // Check initial status
    checkNetworkStatus();

    // Poll for network changes
    const interval = setInterval(checkNetworkStatus, 10000);

    return () => {
      clearInterval(interval);
    };
  }, [checkNetworkStatus]);

  return status;
}

export default useNetworkStatus;
