import { useState, useEffect, useCallback } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';

/**
 * Custom hook for managing notification preferences with Firestore persistence.
 * Email choices are stored on the user doc (`notificationPreferences`), which is what
 * the backend email sender reads. Web (browser) choices live in users/{uid}/settings/notifications.
 */

export interface EmailNotificationPrefs {
  weeklyReport: boolean;
  failures: boolean;
  productUpdates: boolean;
}

export interface WebNotificationPrefs {
  enabled: boolean;
  failures: boolean;
  weeklyReport: boolean;
}

/** The user doc's `notificationPreferences`, as the backend email sender reads it. */
interface BackendEmailPrefs {
  emailDigestFrequency?: string;
  emailAlerts?: boolean;
  marketingEmails?: boolean;
}

/** users/{uid}/settings/notifications, as savePreferences writes it */
interface StoredNotificationSettings {
  email?: EmailNotificationPrefs;
  web?: WebNotificationPrefs;
}

/** A new value, or a function of the current one (like a state setter). */
export type PrefsUpdater<T> = T | ((current: T) => T);

export interface UseNotificationPreferencesResult {
  emailNotifications: EmailNotificationPrefs;
  webNotifications: WebNotificationPrefs;
  webNotificationPermission: NotificationPermission;
  loading: boolean;
  saving: boolean;
  setEmailNotifications: (updater: PrefsUpdater<EmailNotificationPrefs>) => Promise<void>;
  setWebNotifications: (updater: PrefsUpdater<WebNotificationPrefs>) => Promise<void>;
  requestWebNotificationPermission: () => Promise<boolean>;
  disableWebNotifications: () => Promise<void>;
}

// Settings toggles <-> fields the backend reads
function toBackendEmailPrefs(email: EmailNotificationPrefs): BackendEmailPrefs {
  return {
    emailDigestFrequency: email.weeklyReport ? 'weekly' : 'never',
    emailAlerts: Boolean(email.failures),
    marketingEmails: Boolean(email.productUpdates),
  };
}

function fromBackendEmailPrefs(prefs: BackendEmailPrefs): EmailNotificationPrefs {
  return {
    weeklyReport: prefs.emailDigestFrequency === 'weekly' || prefs.emailDigestFrequency === 'daily',
    failures: prefs.emailAlerts !== false,
    productUpdates: Boolean(prefs.marketingEmails),
  };
}

export const useNotificationPreferences = (): UseNotificationPreferencesResult => {
  const { currentUser } = useAuth();

  const [emailNotifications, setEmailNotificationsState] = useState<EmailNotificationPrefs>({
    weeklyReport: true,
    failures: true,
    productUpdates: false,
  });

  const [webNotifications, setWebNotificationsState] = useState<WebNotificationPrefs>({
    enabled: false,
    failures: true,
    weeklyReport: true,
  });

  const [webNotificationPermission, setWebNotificationPermission] = useState<NotificationPermission>('default');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  // Check browser notification permission
  useEffect(() => {
    if ('Notification' in window) {
      setWebNotificationPermission(Notification.permission);
    }
  }, []);

  // Load preferences from Firestore
  useEffect(() => {
    const loadPreferences = async (): Promise<void> => {
      if (!currentUser?.uid) {
        setLoading(false);
        return;
      }

      try {
        const prefsRef = doc(db, 'users', currentUser.uid, 'settings', 'notifications');
        const userRef = doc(db, 'users', currentUser.uid);
        const [prefsDoc, userDoc] = await Promise.all([getDoc(prefsRef), getDoc(userRef)]);
        const backendPrefs: BackendEmailPrefs | null = userDoc.exists() ? userDoc.data().notificationPreferences : null;

        if (backendPrefs) {
          setEmailNotificationsState(fromBackendEmailPrefs(backendPrefs));
        }

        if (prefsDoc.exists()) {
          const data = prefsDoc.data() as StoredNotificationSettings;

          if (data.email && !backendPrefs) {
            setEmailNotificationsState(prev => ({ ...prev, ...data.email }));
          }

          if (data.web) {
            // Only restore enabled state if browser permission is still granted
            const browserGranted = 'Notification' in window && Notification.permission === 'granted';
            const web = data.web;
            setWebNotificationsState(prev => ({
              ...prev,
              ...web,
              enabled: browserGranted && web.enabled,
            }));
          }
        }
      } catch (error) {
        console.error('[useNotificationPreferences] Failed to load preferences:', error);
      } finally {
        setLoading(false);
      }
    };

    loadPreferences();
  }, [currentUser?.uid]);

  // Save preferences to Firestore
  const savePreferences = useCallback(async (email: EmailNotificationPrefs, web: WebNotificationPrefs): Promise<void> => {
    if (!currentUser?.uid) return;

    setSaving(true);
    try {
      const prefsRef = doc(db, 'users', currentUser.uid, 'settings', 'notifications');
      const userRef = doc(db, 'users', currentUser.uid);
      await Promise.all([
        setDoc(prefsRef, {
          email,
          web,
          updatedAt: new Date().toISOString(),
        }, { merge: true }),
        // Changing email toggles in Settings counts as explicit consent
        setDoc(userRef, {
          emailNotificationsAsked: true,
          notificationPreferences: toBackendEmailPrefs(email),
        }, { merge: true }),
      ]);
    } catch (error) {
      console.error('[useNotificationPreferences] Failed to save preferences:', error);
      throw error;
    } finally {
      setSaving(false);
    }
  }, [currentUser?.uid]);

  // Update email notifications
  const setEmailNotifications = useCallback(async (updater: PrefsUpdater<EmailNotificationPrefs>): Promise<void> => {
    const newValue = typeof updater === 'function'
      ? updater(emailNotifications)
      : updater;

    setEmailNotificationsState(newValue);

    // Debounced save
    try {
      await savePreferences(newValue, webNotifications);
    } catch (error) {
      // Revert on error
      setEmailNotificationsState(emailNotifications);
      throw error;
    }
  }, [emailNotifications, webNotifications, savePreferences]);

  // Update web notifications
  const setWebNotifications = useCallback(async (updater: PrefsUpdater<WebNotificationPrefs>): Promise<void> => {
    const newValue = typeof updater === 'function'
      ? updater(webNotifications)
      : updater;

    setWebNotificationsState(newValue);

    try {
      await savePreferences(emailNotifications, newValue);
    } catch (error) {
      setWebNotificationsState(webNotifications);
      throw error;
    }
  }, [emailNotifications, webNotifications, savePreferences]);

  // Request browser notification permission
  const requestWebNotificationPermission = useCallback(async (): Promise<boolean> => {
    if (!('Notification' in window)) {
      throw new Error('Your browser does not support web notifications.');
    }

    const permission = await Notification.requestPermission();
    setWebNotificationPermission(permission);

    if (permission === 'granted') {
      const newWebNotifications: WebNotificationPrefs = { ...webNotifications, enabled: true };
      setWebNotificationsState(newWebNotifications);
      await savePreferences(emailNotifications, newWebNotifications);

      // Send test notification
      new Notification('Sidecar Notifications', {
        body: 'Browser notifications are now enabled!',
        icon: '/logo192.png',
      });

      return true;
    } else if (permission === 'denied') {
      throw new Error('Notification permission denied. Please enable in browser settings.');
    }

    return false;
  }, [webNotifications, emailNotifications, savePreferences]);

  // Disable web notifications
  const disableWebNotifications = useCallback(async (): Promise<void> => {
    const newWebNotifications: WebNotificationPrefs = { ...webNotifications, enabled: false };
    setWebNotificationsState(newWebNotifications);
    await savePreferences(emailNotifications, newWebNotifications);
  }, [webNotifications, emailNotifications, savePreferences]);

  return {
    // State
    emailNotifications,
    webNotifications,
    webNotificationPermission,
    loading,
    saving,

    // Actions
    setEmailNotifications,
    setWebNotifications,
    requestWebNotificationPermission,
    disableWebNotifications,
  };
};
