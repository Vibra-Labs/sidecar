import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';

import { useAuth } from '../../contexts/AuthContext';
import { useAccount } from '../../contexts/AccountContext';
import { apiService, getErrorMessage } from '../../services/api';
import { logger } from '../../services/logger';
import { EmailPreferences, QueueStatus } from '../../types';
import { useHaptics, useToast } from '../../hooks';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Text } from '../../components/ui/Text';
import { Button } from '../../components/ui/Button';
import { Avatar } from '../../components/ui/Avatar';
import { Badge } from '../../components/ui/Badge';
import { Switch } from '../../components/ui/Switch';
import { ErrorState } from '../../components/ui/ErrorState';
import { ShimmerSkeleton } from '../../components/ui/Skeleton';
import { PlatformIcon, PLATFORM_LABELS, toPlatformKey } from '../../components/ui/PlatformIcon';
import { SettingsSection } from '../../components/settings/SettingsSection';
import { SettingsRow } from '../../components/settings/SettingsRow';
import { openUrl } from '../../lib/navigation';
import { PRIVACY_URL, SUPPORT_URL, TERMS_URL, WEB_SETTINGS_URL } from '../../lib/webUrls';


const EMAIL_PREFS: { key: keyof EmailPreferences; title: string; subtitle: string }[] = [
  { key: 'alertEmails', title: 'Alerts', subtitle: 'Failed posts and accounts that need attention' },
  { key: 'digestEmails', title: 'Weekly digest', subtitle: 'How your posts performed' },
  { key: 'welcomeEmails', title: 'Tips & updates', subtitle: 'Getting-started tips and product news' },
];

export default function SettingsScreen(): React.ReactElement {
  const haptics = useHaptics();
  const toast = useToast();
  const colors = useThemeColors();
  const { user, signOut, loading: authLoading } = useAuth();
  const { accounts, loading: accountsLoading } = useAccount();
  const authUid = user?.uid;
  // Effective (impersonated when an admin is impersonating) user id for per-user endpoints
  const [userId, setUserId] = useState<string | null>(null);

  const [queue, setQueue] = useState<QueueStatus | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<EmailPreferences | null>(null);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [brandReady, setBrandReady] = useState<boolean | null>(null);
  const [brandError, setBrandError] = useState<boolean>(false);

  const loadQueue = useCallback(async (): Promise<void> => {
    try {
      setQueue(await apiService.getQueueStatus());
      setQueueError(null);
    } catch (err) {
      logger.error('Settings', 'Failed to load queue status:', err);
      setQueueError(getErrorMessage(err, "Couldn't load posting status."));
    }
  }, []);

  const loadPrefs = useCallback(async (): Promise<void> => {
    if (!userId) return;
    try {
      setPrefs(await apiService.getEmailPreferences(userId));
      setPrefsError(null);
    } catch (err) {
      logger.error('Settings', 'Failed to load email preferences:', err);
      setPrefsError(getErrorMessage(err, "Couldn't load notification settings."));
    }
  }, [userId]);

  const loadBrand = useCallback(async (): Promise<void> => {
    if (!userId) return;
    try {
      const status = await apiService.getBrandSetupStatus(userId);
      setBrandReady(status.setupCompleted);
      setBrandError(false);
    } catch (err) {
      logger.error('Settings', 'Failed to load brand status:', err);
      setBrandError(true);
    }
  }, [userId]);

  useEffect(() => {
    if (!authUid) return;
    let cancelled = false;
    apiService
      .getEffectiveUserId(authUid)
      .then((id: string | null) => {
        if (cancelled) return;
        if (!id) {
          setPrefsError("Notification settings aren't available while impersonating.");
          setBrandError(true);
        }
        setUserId(id);
      })
      .catch((err: unknown) => logger.error('Settings', 'Failed to resolve effective user id:', err));
    return () => {
      cancelled = true;
    };
  }, [authUid]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    loadPrefs();
    loadBrand();
  }, [loadPrefs, loadBrand]);

  const toggleQueue = async (): Promise<void> => {
    if (!queue) return;
    const previous = queue;
    const pausing = !queue.paused;
    setQueue({ ...queue, paused: pausing }); // optimistic
    try {
      if (pausing) await apiService.pauseQueue();
      else await apiService.resumeQueue();
      toast.success(pausing ? 'Posting paused' : 'Posting resumed');
    } catch (err) {
      logger.error('Settings', 'Failed to update queue:', err);
      setQueue(previous);
      toast.error('Could not update posting', getErrorMessage(err, 'Please try again.'));
    }
  };

  const togglePref = async (key: keyof EmailPreferences): Promise<void> => {
    if (!prefs || !userId) return;
    const previous = prefs;
    const next = !prefs[key];
    setPrefs({ ...prefs, [key]: next }); // optimistic
    try {
      await apiService.updateEmailPreferences(userId, { [key]: next });
    } catch (err) {
      logger.error('Settings', 'Failed to update email preference:', err);
      setPrefs(previous);
      toast.error('Could not save preference', getErrorMessage(err, 'Please try again.'));
    }
  };

  const handleSignOut = (): void => {
    haptics.mediumImpact();
    Alert.alert('Sign out?', 'You will need to sign in again to manage your posts.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          try {
            await signOut();
            router.replace('/(auth)/login');
          } catch (err) {
            logger.error('Settings', 'Sign out failed:', err);
            toast.error('Could not sign out', 'Please try again.');
          }
        },
      },
    ]);
  };

  if (authLoading || accountsLoading) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
        <SettingsSkeleton />
      </SafeAreaView>
    );
  }

  const version = Constants.expoConfig?.version ?? '—';
  const pending = queue?.pendingPostsCount ?? 0;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['bottom']}>
      <ScrollView contentContainerClassName="pb-10" showsVerticalScrollIndicator={false}>
        <View className="items-center py-6">
          <Avatar
            source={user?.photoURL ? { uri: user.photoURL } : undefined}
            fallback={user?.displayName?.charAt(0) || user?.email?.charAt(0) || 'U'}
            size="lg"
          />
          <Text variant="title3" className="mt-3">
            {user?.displayName || 'Your account'}
          </Text>
          {user?.email && <Text variant="footnote">{user.email}</Text>}
        </View>

        <SettingsSection title="Accounts" footer="Connect or remove accounts on the web app.">
          {accounts.map((account) => (
            <SettingsRow
              key={account.id}
              icon="person-outline"
              leading={<PlatformIcon platform={account.platform} size={32} />}
              title={`@${account.username}`}
              subtitle={
                account.needsReauth
                  ? account.statusReason || 'Needs to be reconnected'
                  : PLATFORM_LABELS[toPlatformKey(account.platform)]
              }
              right={
                account.needsReauth || account.status !== 'active' ? (
                  <Badge variant="warning">Reconnect</Badge>
                ) : undefined
              }
              onPress={account.needsReauth ? () => openUrl(WEB_SETTINGS_URL) : undefined}
              showChevron={account.needsReauth}
            />
          ))}
          <SettingsRow
            icon="globe-outline"
            title="Manage on web"
            onPress={() => openUrl(WEB_SETTINGS_URL)}
            showChevron
          />
        </SettingsSection>

        <SettingsSection title="Posting">
          {queueError ? (
            <View className="p-3">
              <ErrorState message={queueError} onRetry={loadQueue} />
            </View>
          ) : !queue ? (
            <View className="p-4">
              <ShimmerSkeleton height={32} borderRadius={8} />
            </View>
          ) : (
            <SettingsRow
              icon={queue.paused ? 'pause-circle-outline' : 'play-circle-outline'}
              title={queue.paused ? 'Posting is paused' : 'Posting is active'}
              subtitle={
                queue.paused
                  ? `${pending} scheduled ${pending === 1 ? 'post is' : 'posts are'} on hold`
                  : `${pending} ${pending === 1 ? 'post' : 'posts'} waiting to publish`
              }
              switchValue={!queue.paused}
              onPress={toggleQueue}
              right={
                <View pointerEvents="none">
                  <Switch value={!queue.paused} onValueChange={() => undefined} />
                </View>
              }
            />
          )}
        </SettingsSection>

        <SettingsSection title="Email notifications">
          {prefsError ? (
            <View className="p-3">
              <ErrorState message={prefsError} onRetry={loadPrefs} />
            </View>
          ) : !prefs ? (
            <View className="p-4">
              <ShimmerSkeleton height={32} borderRadius={8} />
            </View>
          ) : (
            EMAIL_PREFS.map((pref) => (
              <SettingsRow
                key={pref.key}
                icon="mail-outline"
                title={pref.title}
                subtitle={pref.subtitle}
                switchValue={prefs[pref.key]}
                onPress={() => togglePref(pref.key)}
                right={
                  <View pointerEvents="none">
                    <Switch value={prefs[pref.key]} onValueChange={() => undefined} />
                  </View>
                }
              />
            ))
          )}
        </SettingsSection>

        <SettingsSection title="Brand voice">
          <SettingsRow
            icon="sparkles-outline"
            title="AI brand voice"
            subtitle={
              brandError
                ? "Couldn't check status"
                : brandReady === null
                ? 'Checking…'
                : brandReady
                ? 'Set up. AI posts match your style.'
                : 'Not set up. Add it so AI posts sound like you.'
            }
            right={
              brandError ? (
                <Button variant="tinted" size="sm" onPress={loadBrand}>
                  Retry
                </Button>
              ) : brandReady !== null ? (
                <Badge variant={brandReady ? 'success' : 'warning'}>{brandReady ? 'Ready' : 'Set up'}</Badge>
              ) : undefined
            }
          />
          <SettingsRow
            icon="open-outline"
            title="Edit on web"
            onPress={() => openUrl(WEB_SETTINGS_URL)}
            showChevron
          />
        </SettingsSection>

        <SettingsSection title="Appearance">
          <SettingsRow
            icon={colors.isDark ? 'moon-outline' : 'sunny-outline'}
            title="Theme"
            subtitle="Follows your device settings"
            right={<Text variant="callout">{colors.isDark ? 'Dark' : 'Light'}</Text>}
          />
        </SettingsSection>

        <SettingsSection title="Support">
          <SettingsRow icon="help-circle-outline" title="Help & feedback" onPress={() => openUrl(SUPPORT_URL)} showChevron />
          <SettingsRow icon="shield-checkmark-outline" title="Privacy policy" onPress={() => openUrl(PRIVACY_URL)} showChevron />
          <SettingsRow icon="document-text-outline" title="Terms of service" onPress={() => openUrl(TERMS_URL)} showChevron />
        </SettingsSection>

        <View className="px-4">
          <Button variant="destructive" onPress={handleSignOut} accessibilityLabel="Sign out">
            Sign Out
          </Button>
        </View>

        <View className="items-center py-6">
          <Text variant="caption1">{`Sidecar v${version}`}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SettingsSkeleton(): React.ReactElement {
  return (
    <View className="px-4 pt-6">
      <View className="mb-6 items-center">
        <ShimmerSkeleton width={64} height={64} borderRadius={32} />
        <View style={{ gap: 8, alignItems: 'center', marginTop: 12 }}>
          <ShimmerSkeleton width={140} height={20} borderRadius={6} />
          <ShimmerSkeleton width={180} height={14} borderRadius={6} />
        </View>
      </View>
      <ShimmerSkeleton height={140} borderRadius={20} className="mb-6" />
      <ShimmerSkeleton height={80} borderRadius={20} className="mb-6" />
      <ShimmerSkeleton height={160} borderRadius={20} />
    </View>
  );
}
