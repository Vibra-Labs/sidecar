import * as React from 'react';
import { View, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Text } from '../ui/Text';
import { useThemeColors } from '../../hooks/useThemeColors';

export interface AttentionItem {
  id: string;
  tone: 'destructive' | 'warning' | 'info';
  icon: keyof typeof Ionicons.glyphMap;
  message: string;
  actionLabel: string;
  onPress: () => void;
}

interface AttentionStripProps {
  items: AttentionItem[];
}

const TONE_CLASS: Record<AttentionItem['tone'], string> = {
  destructive: 'bg-destructive/15',
  warning: 'bg-warning/15',
  info: 'bg-info/15',
};

const TONE_TEXT: Record<AttentionItem['tone'], string> = {
  destructive: 'text-destructive-text',
  warning: 'text-warning-text',
  info: 'text-info-text',
};

/** Conditional strip of things needing action. Renders nothing when empty. */
export function AttentionStrip({ items }: AttentionStripProps) {
  const colors = useThemeColors();
  if (items.length === 0) return null;

  const iconColor: Record<AttentionItem['tone'], string> = {
    destructive: colors.destructiveText,
    warning: colors.warningText,
    info: colors.infoText,
  };

  return (
    <View className="gap-2">
      {items.map((item) => (
        <Pressable
          key={item.id}
          onPress={item.onPress}
          accessibilityRole="button"
          accessibilityLabel={`${item.message}. ${item.actionLabel}`}
          className={`min-h-[44px] flex-row items-center gap-2.5 rounded-control px-3 py-2.5 ${TONE_CLASS[item.tone]}`}
        >
          <Ionicons name={item.icon} size={20} color={iconColor[item.tone]} />
          <Text variant="subheadline" className={`flex-1 font-medium ${TONE_TEXT[item.tone]}`} numberOfLines={2}>
            {item.message}
          </Text>
          <Text variant="labelSmall" className={TONE_TEXT[item.tone]}>
            {item.actionLabel}
          </Text>
          <Ionicons name="chevron-forward" size={14} color={iconColor[item.tone]} />
        </Pressable>
      ))}
    </View>
  );
}
