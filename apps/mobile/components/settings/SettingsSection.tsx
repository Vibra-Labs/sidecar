import React from 'react';
import { View } from 'react-native';

import { Text } from '../ui/Text';

interface SettingsSectionProps {
  title: string;
  footer?: string;
  children: React.ReactNode;
}

/** iOS-style grouped section: overline title, rounded card of rows with hairline dividers, optional footer. */
export function SettingsSection({ title, footer, children }: SettingsSectionProps): React.ReactElement {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View className="mb-6 px-4">
      <Text variant="overline" className="mb-2 ml-1" accessibilityRole="header">
        {title}
      </Text>
      <View className="overflow-hidden rounded-card bg-card">
        {rows.map((row, index) => (
          <View key={index}>
            {index > 0 && <View className="ml-14 h-px bg-border" />}
            {row}
          </View>
        ))}
      </View>
      {footer && (
        <Text variant="footnote" className="ml-1 mt-2">
          {footer}
        </Text>
      )}
    </View>
  );
}
