/**
 * PostPreview
 * Agenda row for one calendar entry: time, platform, text, and scheduled/published state.
 */

import React from 'react';
import { Pressable, View } from 'react-native';
import { format } from 'date-fns';

import { Text } from '../ui/Text';
import { Badge } from '../ui/Badge';
import { PlatformIcon, PLATFORM_LABELS, toPlatformKey } from '../ui/PlatformIcon';
import { CalendarEntry } from './calendarUtils';

interface PostPreviewProps {
  entry: CalendarEntry;
  onPress: (entry: CalendarEntry) => void;
}

export function PostPreview({ entry, onPress }: PostPreviewProps): React.ReactElement {
  const time = format(entry.date, 'h:mm a');
  const platformLabel = PLATFORM_LABELS[toPlatformKey(entry.platform)];
  const status = entry.failed ? 'Failed' : entry.kind === 'published' ? 'Published' : 'Scheduled';

  return (
    <Pressable
      onPress={() => onPress(entry)}
      accessibilityRole="button"
      accessibilityLabel={`${status} ${platformLabel} post at ${time}: ${entry.text}`}
      className="flex-row items-center gap-3 rounded-card bg-card p-3"
    >
      <PlatformIcon platform={entry.platform} size={32} />
      <View className="flex-1 gap-0.5">
        <Text variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
          {time}
        </Text>
        <Text variant="callout" numberOfLines={2}>
          {entry.text}
        </Text>
      </View>
      <Badge variant={entry.failed ? 'destructive' : entry.kind === 'published' ? 'success' : 'warning'}>
        {status}
      </Badge>
    </Pressable>
  );
}
