import * as React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, formatDistanceToNow } from 'date-fns';

import { Card } from '../ui/Card';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';
import { PlatformIcon } from '../ui/PlatformIcon';
import { useThemeColors } from '../../hooks/useThemeColors';
import type { BestTimeSlot, ScheduledPost } from '../../types';

interface NextUpCardProps {
  nextPost: ScheduledPost | null;
  /** Suggested slot shown when the queue is empty. */
  bestSlot: BestTimeSlot | null;
  onOpenPost: (post: ScheduledPost) => void;
  onWrite: (scheduledFor?: string) => void;
}

export function NextUpCard({ nextPost, bestSlot, onOpenPost, onWrite }: NextUpCardProps) {
  const { mutedForeground, primary } = useThemeColors();

  if (nextPost) {
    const when = new Date(nextPost.scheduledFor);
    const relative = formatDistanceToNow(when, { addSuffix: true });
    return (
      <Card
        interactive
        onPress={() => onOpenPost(nextPost)}
        accessibilityRole="button"
        accessibilityLabel={`Next up, scheduled ${relative}. ${nextPost.content}`}
        className="gap-3"
      >
        <View className="flex-row items-center justify-between">
          <Text variant="overline">Next up</Text>
          <Ionicons name="chevron-forward" size={16} color={mutedForeground} />
        </View>
        <View className="flex-row items-center gap-2.5">
          <PlatformIcon platform={nextPost.platform} size={28} />
          <View className="flex-1">
            <Text variant="headline">{relative}</Text>
            <Text variant="caption1">{format(when, 'EEE, MMM d · h:mm a')}</Text>
          </View>
        </View>
        <Text variant="callout" numberOfLines={2}>
          {nextPost.content}
        </Text>
      </Card>
    );
  }

  return (
    <Card className="gap-3">
      <Text variant="overline">Next up</Text>
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-primary/10">
          <Ionicons name={bestSlot ? 'time-outline' : 'create-outline'} size={20} color={primary} />
        </View>
        <View className="flex-1">
          <Text variant="headline">Nothing scheduled</Text>
          <Text variant="subheadline">
            {bestSlot ? `Your best time: ${bestSlot.label}` : 'Write a post to keep your streak going'}
          </Text>
        </View>
      </View>
      <Button
        onPress={() => onWrite(bestSlot ? new Date(bestSlot.nextOccurrence).toISOString() : undefined)}
        accessibilityLabel={bestSlot ? `Write a post for ${bestSlot.label}` : 'Write a post'}
      >
        {bestSlot ? `Write a post for ${bestSlot.label}` : 'Write a post'}
      </Button>
    </Card>
  );
}
