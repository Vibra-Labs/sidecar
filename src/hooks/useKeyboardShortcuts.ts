import { useEffect, useCallback, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

export interface UseKeyboardShortcutsParams {
  onOpenCommandPalette?: () => void;
  onOpenHelpModal?: () => void;
}

export interface UseKeyboardShortcutsResult {
  isMac: boolean;
  modKey: string;
}

/**
 * Custom hook for managing global keyboard shortcuts
 * Provides navigation shortcuts, action shortcuts, and command palette
 */
const useKeyboardShortcuts = ({ onOpenCommandPalette, onOpenHelpModal }: UseKeyboardShortcutsParams): UseKeyboardShortcutsResult => {
  const navigate = useNavigate();
  const location = useLocation();
  const [lastKey, setLastKey] = useState<string | null>(null);
  const [lastKeyTime, setLastKeyTime] = useState<number>(0);

  // Platform detection for Cmd vs Ctrl
  const isMac = typeof navigator !== 'undefined' && navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const modKey: 'metaKey' | 'ctrlKey' = isMac ? 'metaKey' : 'ctrlKey';

  // Check if user is typing in an input field
  const isTypingInInput = useCallback((): boolean => {
    const activeElement = document.activeElement as HTMLElement | null;
    const tagName = activeElement?.tagName?.toLowerCase();
    const isContentEditable = activeElement?.contentEditable === 'true';

    return (
      tagName === 'input' ||
      tagName === 'textarea' ||
      tagName === 'select' ||
      isContentEditable
    );
  }, []);

  // Navigate to a specific route
  const navigateTo = useCallback((path: string): void => {
    if (location.pathname !== path) {
      navigate(path);
    }
  }, [navigate, location.pathname]);

  // Handle two-key sequences (like "g d" for Go Dashboard)
  const handleSequence = useCallback((key: string): boolean | null => {
    const now = Date.now();
    const timeSinceLastKey = now - lastKeyTime;

    // Reset sequence if too much time has passed (1 second)
    if (timeSinceLastKey > 1000) {
      setLastKey(key);
      setLastKeyTime(now);
      return null;
    }

    // Handle "g" sequences
    if (lastKey === 'g') {
      setLastKey(null);
      setLastKeyTime(0);

      switch (key) {
        case 'd':
          navigateTo('/app/dashboard');
          return true;
        case 'q':
          navigateTo('/app/queue');
          return true;
        case 'a':
          navigateTo('/app/analytics');
          return true;
        case 's':
          navigateTo('/app/settings');
          return true;
        case 'p':
          navigateTo('/app/posts');
          return true;
        default:
          return false;
      }
    }

    // Start a new sequence
    setLastKey(key);
    setLastKeyTime(now);
    return null;
  }, [lastKey, lastKeyTime, navigateTo]);

  // Main keyboard event handler
  const handleKeyDown = useCallback((event: KeyboardEvent): void => {
    // Don't trigger shortcuts when typing in inputs
    if (isTypingInInput()) {
      return;
    }

    const key = event.key.toLowerCase();

    // Command Palette: Cmd/Ctrl + K
    if (event[modKey] && key === 'k') {
      event.preventDefault();
      onOpenCommandPalette?.();
      return;
    }

    // Help Modal: ?
    if (event.shiftKey && key === '?' && !event[modKey] && !event.altKey) {
      event.preventDefault();
      onOpenHelpModal?.();
      return;
    }

    // Escape: Close modals (let the modal components handle this)
    if (key === 'escape') {
      // Don't preventDefault - let modals handle it
      return;
    }

    // Save: Cmd/Ctrl + S (prevent default browser save)
    if (event[modKey] && key === 's') {
      event.preventDefault();
      // Trigger save event that forms can listen to
      const saveEvent = new CustomEvent('keyboard-save', { bubbles: true });
      document.dispatchEvent(saveEvent);
      return;
    }

    // Don't handle shortcuts with modifiers (except for sequences)
    if (event[modKey] || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    // Single key shortcuts
    switch (key) {
      case 'c':
        event.preventDefault();
        navigateTo('/app/queue');
        // Trigger create post action
        setTimeout(() => {
          const createButton = document.querySelector<HTMLElement>('[data-action="create-post"]');
          createButton?.click();
        }, 100);
        break;

      case 'g':
        // Start sequence
        event.preventDefault();
        handleSequence('g');
        break;

      default: {
        // Try to handle as part of a sequence
        const sequenceHandled = handleSequence(key);
        if (sequenceHandled) {
          event.preventDefault();
        }
        break;
      }
    }
  }, [isTypingInInput, modKey, onOpenCommandPalette, onOpenHelpModal, navigateTo, handleSequence]);

  // Set up global keyboard listener
  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);

  return {
    isMac,
    modKey: isMac ? '⌘' : 'Ctrl',
  };
};

export default useKeyboardShortcuts;
