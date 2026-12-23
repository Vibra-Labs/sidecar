import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';

const FIRST_TIME_KEY = 'threads_analytics_first_time';

export interface UseFirstTimeUserResult {
  isFirstTime: boolean;
  loading: boolean;
  markAsReturningUser: () => void;
}

export const useFirstTimeUser = (): UseFirstTimeUserResult => {
  const { user } = useAuth();
  const [isFirstTime, setIsFirstTime] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    const checkFirstTime = (): void => {
      // Check if user has been here before using localStorage with their UID
      const userKey = `${FIRST_TIME_KEY}_${user.uid}`;
      const hasVisited = localStorage.getItem(userKey);
      
      if (!hasVisited) {
        setIsFirstTime(true);
      } else {
        setIsFirstTime(false);
      }
      
      setLoading(false);
    };

    // Small delay to ensure user object is fully loaded
    setTimeout(checkFirstTime, 100);
  }, [user]);

  const markAsReturningUser = (): void => {
    if (user) {
      const userKey = `${FIRST_TIME_KEY}_${user.uid}`;
      localStorage.setItem(userKey, 'visited');
      setIsFirstTime(false);
    }
  };

  return {
    isFirstTime,
    loading,
    markAsReturningUser,
  };
};