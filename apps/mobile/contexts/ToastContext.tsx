import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { View, StyleSheet } from 'react-native';

import { Toast, ToastConfig, ToastVariant, ToastAction } from '../components/ui/Toast';

interface ToastContextType {
  /**
   * Show a toast notification
   */
  show: (config: Omit<ToastConfig, 'id'>) => string;
  /**
   * Show a success toast
   */
  success: (title: string, description?: string, action?: ToastAction) => string;
  /**
   * Show an error toast
   */
  error: (title: string, description?: string, action?: ToastAction) => string;
  /**
   * Show a warning toast
   */
  warning: (title: string, description?: string, action?: ToastAction) => string;
  /**
   * Show an info toast
   */
  info: (title: string, description?: string, action?: ToastAction) => string;
  /**
   * Dismiss a specific toast by ID
   */
  dismiss: (id: string) => void;
  /**
   * Dismiss all toasts
   */
  dismissAll: () => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

interface ToastProviderProps {
  children: ReactNode;
  maxToasts?: number;
}

let toastIdCounter = 0;
const generateId = () => `toast-${++toastIdCounter}-${Date.now()}`;

export function ToastProvider({ children, maxToasts = 3 }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastConfig[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const dismissAll = useCallback(() => {
    setToasts([]);
  }, []);

  const show = useCallback(
    (config: Omit<ToastConfig, 'id'>): string => {
      const id = generateId();
      const newToast: ToastConfig = { ...config, id };

      setToasts((current) => {
        // Remove oldest toasts if we're at max capacity
        const updated = [...current, newToast];
        if (updated.length > maxToasts) {
          return updated.slice(-maxToasts);
        }
        return updated;
      });

      return id;
    },
    [maxToasts]
  );

  const success = useCallback(
    (title: string, description?: string, action?: ToastAction): string => {
      return show({ title, description, variant: 'success', action });
    },
    [show]
  );

  const error = useCallback(
    (title: string, description?: string, action?: ToastAction): string => {
      return show({ title, description, variant: 'error', duration: 6000, action });
    },
    [show]
  );

  const warning = useCallback(
    (title: string, description?: string, action?: ToastAction): string => {
      return show({ title, description, variant: 'warning', duration: 5000, action });
    },
    [show]
  );

  const info = useCallback(
    (title: string, description?: string, action?: ToastAction): string => {
      return show({ title, description, variant: 'info', action });
    },
    [show]
  );

  const contextValue: ToastContextType = {
    show,
    success,
    error,
    warning,
    info,
    dismiss,
    dismissAll,
  };

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <View style={styles.toastContainer} pointerEvents="box-none">
        {toasts.map((toast, index) => (
          <Toast
            key={toast.id}
            {...toast}
            onDismiss={dismiss}
            index={index}
          />
        ))}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextType {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}

const styles = StyleSheet.create({
  toastContainer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 9999,
    elevation: 9999,
  },
});

export default ToastContext;
