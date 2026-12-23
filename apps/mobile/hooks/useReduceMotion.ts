import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** True when the user enabled "Reduce Motion" in system accessibility settings. */
export function useReduceMotion(): boolean {
  const [isReduced, setIsReduced] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled: boolean) => {
        if (isMounted) setIsReduced(enabled);
      })
      .catch((error: unknown) => {
        console.error('Failed to read reduce motion setting:', error);
      });

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setIsReduced);

    return () => {
      isMounted = false;
      subscription?.remove();
    };
  }, []);

  return isReduced;
}
