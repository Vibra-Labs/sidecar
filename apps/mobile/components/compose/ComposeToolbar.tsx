import * as React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { Text } from '../ui/Text';
import { useThemeColors } from '../../hooks/useThemeColors';
import { CharCounter } from './CharCounter';
import { PrimaryActionButton } from './PrimaryActionButton';

type IconName = keyof typeof Ionicons.glyphMap;

interface ToolbarChipProps {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  showLabel?: boolean;
}

/** 44pt pill used for Media / AI / time in the toolbar. */
function ToolbarChip({ icon, label, accessibilityLabel, onPress, active = false, disabled = false, showLabel = true }: ToolbarChipProps) {
  const colors = useThemeColors();
  const handlePress = (): void => {
    Haptics.selectionAsync();
    onPress();
  };

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected: active }}
      hitSlop={4}
      className={`h-11 min-w-[44px] flex-row items-center justify-center gap-1.5 rounded-full px-3 ${
        active ? 'bg-primary/15' : 'bg-muted'
      } ${disabled ? 'opacity-40' : ''}`}
    >
      <Ionicons name={icon} size={20} color={active ? colors.primary : colors.foreground} />
      {showLabel && (
        <Text variant="labelSmall" className={active ? 'text-primary' : 'text-foreground'} numberOfLines={1}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

interface ComposeToolbarProps {
  onMedia: () => void;
  onAI: () => void;
  onTime: () => void;
  timeLabel: string;
  isScheduled: boolean;
  mediaCount: number;
  mediaDisabled: boolean;
  charCount: number;
  charLimit: number;
  actionLabel: string;
  onAction: () => void;
  actionDisabled: boolean;
  isSubmitting: boolean;
  /** Why the action is blocked (shown as a one-line hint) */
  hint: string | null;
  bottomInset: number;
}

/** Pinned above the keyboard: Media, AI, time chip, counter and the primary action. */
export function ComposeToolbar({
  onMedia,
  onAI,
  onTime,
  timeLabel,
  isScheduled,
  mediaCount,
  mediaDisabled,
  charCount,
  charLimit,
  actionLabel,
  onAction,
  actionDisabled,
  isSubmitting,
  hint,
  bottomInset,
}: ComposeToolbarProps) {
  const colors = useThemeColors();

  return (
    <View
      className="gap-3 border-t border-border bg-background px-4 pt-3"
      style={{ paddingBottom: Math.max(bottomInset, 8) + 4 }}
    >
      {hint && !isSubmitting && (
        <View className="flex-row items-center gap-1.5" accessibilityLiveRegion="polite">
          <Ionicons name="information-circle-outline" size={16} color={colors.mutedForeground} />
          <Text variant="caption1" className="flex-1 text-muted-foreground">
            {hint}
          </Text>
        </View>
      )}
      <View className="flex-row items-center gap-2">
        <ToolbarChip
          icon="image-outline"
          label={mediaCount > 0 ? String(mediaCount) : 'Media'}
          accessibilityLabel={mediaDisabled ? 'Media cannot be changed when editing' : mediaCount > 0 ? `Change media, ${mediaCount} attached` : 'Add media'}
          onPress={onMedia}
          active={mediaCount > 0}
          disabled={mediaDisabled}
          showLabel={mediaCount > 0}
        />
        <ToolbarChip icon="sparkles" label="AI" accessibilityLabel="Write or polish with AI" onPress={onAI} showLabel={false} />
        <ToolbarChip
          icon={isScheduled ? 'calendar' : 'flash-outline'}
          label={timeLabel}
          accessibilityLabel={`Posting time: ${timeLabel}. Change`}
          onPress={onTime}
          active={isScheduled}
        />
        <View className="flex-1 items-end">
          <CharCounter length={charCount} limit={charLimit} />
        </View>
      </View>
      <PrimaryActionButton label={actionLabel} onPress={onAction} disabled={actionDisabled} loading={isSubmitting} />
    </View>
  );
}
