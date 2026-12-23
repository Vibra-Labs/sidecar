// React 19 + React Native type compatibility overrides
// This fixes JSX type incompatibilities between React 19 and React Native

import type { ReactNode, ComponentType } from 'react';

// Fix React Native component JSX compatibility with React 19
declare module 'react' {
  // Augment the JSX namespace to be compatible with React Native
  namespace JSX {
    interface Element extends React.ReactElement<any, any> {}
    interface ElementClass {
      render(): ReactNode;
    }
    interface IntrinsicClassAttributes<T> {
      ref?: React.LegacyRef<T> | React.RefObject<T>;
    }
  }
}

// Firebase Auth React Native persistence type declaration
declare module 'firebase/auth' {
  import type { Persistence } from 'firebase/auth';

  interface ReactNativeAsyncStorage {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  }

  export function getReactNativePersistence(
    storage: ReactNativeAsyncStorage
  ): Persistence;
}

export {};
