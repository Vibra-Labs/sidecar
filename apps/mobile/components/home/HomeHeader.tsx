import * as React from 'react';
import { View, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { Text } from '../ui/Text';
import { Avatar } from '../ui/Avatar';
import { PlatformIcon } from '../ui/PlatformIcon';
import { ErrorBoundary } from '../ErrorBoundary';
import { useThemeColors } from '../../hooks/useThemeColors';
import type { ThreadsAccount } from '../../types';

interface HomeHeaderProps {
  greeting: string;
  photoUrl?: string | null;
  fallbackInitial: string;
  account: ThreadsAccount | null;
  /** Only show the chevron / make the chip a switcher when there is more than one account. */
  canSwitch: boolean;
  onPressAccount: () => void;
  onPressAvatar: () => void;
}

/** Greeting + avatar + account chip, over a soft brand gradient wash. */
export function HomeHeader({
  greeting,
  photoUrl,
  fallbackInitial,
  account,
  canSwitch,
  onPressAccount,
  onPressAvatar,
}: HomeHeaderProps) {
  const { gradient, primary, mutedForeground } = useThemeColors();

  return (
    <View className="px-4 pb-4 pt-3">
      <View className="absolute inset-x-0 top-0 h-40" pointerEvents="none">
        <ErrorBoundary fallback={<View className="flex-1 bg-primary/5" />}>
          <LinearGradient
            colors={[`${gradient[0]}2E`, `${gradient[1]}14`, `${gradient[1]}00`]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.6, y: 1 }}
            style={{ flex: 1 }}
          />
        </ErrorBoundary>
      </View>

      <View className="flex-row items-center gap-3">
        <Pressable
          onPress={onPressAvatar}
          accessibilityRole="button"
          accessibilityLabel="Open profile"
          hitSlop={6}
        >
          <Avatar
            source={photoUrl ? { uri: photoUrl } : undefined}
            fallback={fallbackInitial}
            size="default"
          />
        </Pressable>
        <View className="flex-1 items-start">
          <Text variant="title3" numberOfLines={1}>
            {greeting}
          </Text>
          {account ? (
            <Pressable
              onPress={onPressAccount}
              disabled={!canSwitch}
              accessibilityRole="button"
              accessibilityLabel={`Account @${account.username}${canSwitch ? ', switch account' : ''}`}
              className="mt-1 min-h-[28px] flex-row items-center gap-1.5 self-start rounded-full bg-card/80 py-1 pl-1 pr-2.5"
              hitSlop={{ top: 8, bottom: 8 }}
            >
              <PlatformIcon platform={account.platform} size={20} />
              <Text variant="footnote" className="text-foreground" numberOfLines={1}>
                @{account.username}
              </Text>
              {canSwitch && <Ionicons name="chevron-down" size={14} color={mutedForeground} />}
              {account.needsReauth && <View className="h-2 w-2 rounded-full bg-destructive" />}
            </Pressable>
          ) : (
            <Text variant="footnote" style={{ color: primary }}>
              Connect an account to get started
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}
