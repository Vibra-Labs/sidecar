import React, { useState, useEffect } from 'react';
import {
  Modal,
  Stack,
  Text,
  Group,
  Button,
  Switch,
} from '@mantine/core';
import { doc, updateDoc, serverTimestamp, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import analyticsService from '../services/analyticsService';

interface EmailPreferences {
  emailAlerts: boolean;
  emailDigest: boolean;
  emailMilestones: boolean;
  marketingEmails: boolean;
}

interface NotificationOption {
  id: keyof EmailPreferences;
  title: string;
  description: string;
}

/**
 * Modal that appears after users schedule their first post.
 */
const EmailPreferenceModal = (): JSX.Element => {
  const { currentUser, userProfile } = useAuth();

  const [opened, setOpened] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [preferences, setPreferences] = useState<EmailPreferences>({
    emailAlerts: true,
    emailDigest: true,
    emailMilestones: true,
    marketingEmails: false,
  });

  // Listen for first scheduled post milestone
  useEffect(() => {
    if (!currentUser?.uid || !userProfile) return;

    // Don't show if already asked
    if (userProfile.emailNotificationsAsked === true) return;

    // Listen for milestones collection
    const unsubscribe = onSnapshot(
      doc(db, 'users', currentUser.uid, 'milestones', 'firstScheduledPost'),
      (snapshot) => {
        if (snapshot.exists()) {
          // User has scheduled their first post - show modal after short delay
          const timer = setTimeout(() => {
            // Double-check they haven't been asked yet
            if (userProfile.emailNotificationsAsked !== true) {
              setOpened(true);
              analyticsService.trackEvent('notification_preferences', { label: 'modal_shown_after_first_post' });
            }
          }, 1500);
          return () => clearTimeout(timer);
        }
      },
      (error) => {
        console.error('Error listening to milestones:', error);
      }
    );

    return () => unsubscribe();
  }, [currentUser?.uid, userProfile]);

  // Close modal if user logs out
  useEffect(() => {
    if (!currentUser && opened) {
      setOpened(false);
    }
  }, [currentUser, opened]);

  const handleSave = async (): Promise<void> => {
    if (!currentUser) return;

    setLoading(true);
    try {
      const userRef = doc(db, 'users', currentUser.uid);
      await updateDoc(userRef, {
        emailNotificationsAsked: true,
        notificationPreferences: {
          postPublished: true,
          scheduledReminders: true,
          engagementMilestones: true,
          accountIssues: true,
          pushEnabled: false,
          emailAlerts: preferences.emailAlerts ?? false,
          emailMilestones: preferences.emailMilestones ?? false,
          emailDigestFrequency: preferences.emailDigest ? 'weekly' : 'never',
          marketingEmails: preferences.marketingEmails ?? false,
          updatedAt: serverTimestamp(),
        },
      });

      analyticsService.trackEvent('notification_preferences', { label: 'preferences_saved', ...preferences });
      setOpened(false);
    } catch (err) {
      console.error('Failed to save email preferences:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSkip = async (): Promise<void> => {
    // Mark as asked but with defaults
    if (currentUser) {
      try {
        const userRef = doc(db, 'users', currentUser.uid);
        await updateDoc(userRef, {
          emailNotificationsAsked: true,
          notificationPreferences: {
            postPublished: true,
            scheduledReminders: true,
            engagementMilestones: true,
            accountIssues: true,
            pushEnabled: false,
            emailAlerts: true,
            emailMilestones: false,
            emailDigestFrequency: 'never',
            marketingEmails: false,
            updatedAt: serverTimestamp(),
          },
        });
      } catch (err) {
        console.error('Failed to save skip preference:', err);
      }
    }
    analyticsService.trackEvent('notification_preferences', { label: 'skipped' });
    setOpened(false);
  };

  const notificationOptions: NotificationOption[] = [
    {
      id: 'emailAlerts',
      title: 'Important alerts',
      description: 'Post failures and account connection problems',
    },
    {
      id: 'emailDigest',
      title: 'Weekly digest',
      description: 'A summary of how your posts performed',
    },
    {
      id: 'emailMilestones',
      title: 'Milestones',
      description: 'When a post or account hits an engagement milestone',
    },
    {
      id: 'marketingEmails',
      title: 'Product updates',
      description: 'Occasional emails about new features',
    },
  ];

  return (
    <Modal
      opened={opened}
      onClose={handleSkip}
      size="md"
      centered
      radius="md"
      closeOnClickOutside={false}
      title={<Text fw={600}>Email notifications</Text>}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Your first post is scheduled. Choose which emails you'd like from Sidecar. These are about your account, not a newsletter.
        </Text>

        <Stack gap="sm">
          {notificationOptions.map((option) => (
            <Group key={option.id} justify="space-between" wrap="nowrap" gap="sm">
              <div style={{ minWidth: 0 }}>
                <Text size="sm" fw={500}>{option.title}</Text>
                <Text size="xs" c="dimmed">{option.description}</Text>
              </div>
              <Switch
                checked={preferences[option.id]}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  const isChecked = e.currentTarget.checked;
                  setPreferences((p) => ({ ...p, [option.id]: isChecked }));
                }}
                aria-label={option.title}
              />
            </Group>
          ))}
        </Stack>

        <Group justify="flex-end" mt="xs">
          <Button variant="default" onClick={handleSkip}>
            Skip
          </Button>
          <Button onClick={handleSave} loading={loading}>
            Save
          </Button>
        </Group>

        <Text size="xs" c="dimmed" ta="center">
          You can change these anytime in Settings → Notifications.
        </Text>
      </Stack>
    </Modal>
  );
};

export default EmailPreferenceModal;
