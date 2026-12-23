import React, { createContext, useContext, ReactNode } from 'react';
import { useNetworkStatus, NetworkStatus } from '../hooks/useNetworkStatus';

interface NetworkContextType extends NetworkStatus {
  isOffline: boolean;
}

const NetworkContext = createContext<NetworkContextType | null>(null);

interface NetworkProviderProps {
  children: ReactNode;
}

export function NetworkProvider({ children }: NetworkProviderProps) {
  const networkStatus = useNetworkStatus();

  const value: NetworkContextType = {
    ...networkStatus,
    isOffline: !networkStatus.isConnected || networkStatus.isInternetReachable === false,
  };

  return (
    <NetworkContext.Provider value={value}>
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork(): NetworkContextType {
  const context = useContext(NetworkContext);
  if (!context) {
    throw new Error('useNetwork must be used within a NetworkProvider');
  }
  return context;
}

export default NetworkContext;
