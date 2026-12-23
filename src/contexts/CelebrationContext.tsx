import React, { createContext, useContext, useState } from 'react';
import CelebrationModal from '../components/CelebrationModal';

export interface CelebrationContextValue {
  showCelebration: (message: string, isFirstPost?: boolean) => void;
  hideCelebration: () => void;
}

interface CelebrationState {
  opened: boolean;
  message: string;
  isFirstPost: boolean;
}

const CelebrationContext = createContext<CelebrationContextValue | null>(null);

export const useCelebration = (): CelebrationContextValue => {
  const context = useContext(CelebrationContext);
  if (!context) {
    throw new Error('useCelebration must be used within a CelebrationProvider');
  }
  return context;
};

export const CelebrationProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const [celebrationState, setCelebrationState] = useState<CelebrationState>({
    opened: false,
    message: '',
    isFirstPost: false,
  });

  const showCelebration = (message: string, isFirstPost: boolean = false): void => {
    setCelebrationState({
      opened: true,
      message,
      isFirstPost,
    });
  };

  const hideCelebration = (): void => {
    setCelebrationState({
      opened: false,
      message: '',
      isFirstPost: false,
    });
  };

  return (
    <CelebrationContext.Provider value={{ showCelebration, hideCelebration }}>
      {children}
      <CelebrationModal
        opened={celebrationState.opened}
        onClose={hideCelebration}
        isFirstPost={celebrationState.isFirstPost}
      />
    </CelebrationContext.Provider>
  );
};
