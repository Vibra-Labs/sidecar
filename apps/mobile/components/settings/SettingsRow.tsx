import React from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Text } from '../ui/Text';
import { useThemeColors } from '../../hooks/useThemeColors';

interface SettingsRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  /** Replaces the icon tile, e.g. with a PlatformIcon. */
  leading?: React.ReactNode;
  right?: React.ReactNode;
  onPress?: () => void;
  /** Shows a chevron (navigation) */
  showChevron?: boolean;
  /** Treats the row as a switch: the whole row toggles and announces its state. */
  switchValue?: boolean;
  disabled?: boolean;
  destructive?: boolean;
}

export function SettingsRow({
  icon,
  title,
  subtitle,
  leading,
  right,
  onPress,
  showChevron = false,
  switchValue,
  disabled = false,
  destructive = false,
}: SettingsRowProps): React.ReactElement {
  const colors = useThemeColors();
  const isSwitch = switchValue !== undefined;
  const tint = destructive ? colors.destructive : colors.primary;

  const content = (
    <View className="min-h-[56px] flex-row items-center gap-3 px-4 py-3">
      {leading ?? (
        <View
          className="h-8 w-8 items-center justify-center rounded-lg"
          style={{ backgroundColor: `${tint}22` }}
        >
          <Ionicons name={icon} size={18} color={tint} />
        </View>
      )}
      <View className="flex-1">
        <Text variant="body" className={destructive ? 'text-destructive' : undefined}>
          {title}
        </Text>
        {subtitle && <Text variant="footnote">{subtitle}</Text>}
      </View>
      {right}
      {showChevron && <Ionicons name="chevron-forward" size={18} color={colors.placeholder} />}
    </View>
  );

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={isSwitch ? 'switch' : 'button'}
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      accessibilityState={isSwitch ? { checked: switchValue, disabled } : { disabled }}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : disabled ? 0.5 : 1 })}
    >
      {content}
    </Pressable>
  );
}
