import * as React from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Text } from '../ui/Text';

interface MediaStripProps {
  urls: string[];
  /** When provided, each thumbnail gets a remove button; omit for read-only */
  onRemove?: (index: number) => void;
  note?: string;
}

/** Horizontal thumbnails under the editor. */
export function MediaStrip({ urls, onRemove, note }: MediaStripProps) {
  if (urls.length === 0) return null;

  return (
    <View className="mt-4">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
        {urls.map((url, index) => (
          <View key={`${url}-${index}`} className="h-28 w-28 overflow-hidden rounded-control bg-muted">
            <Image
              source={{ uri: url }}
              style={{ width: '100%', height: '100%' }}
              resizeMode="cover"
              accessibilityLabel={`Attached media ${index + 1}`}
            />
            {onRemove && (
              <Pressable
                onPress={() => onRemove(index)}
                accessibilityRole="button"
                accessibilityLabel={`Remove media ${index + 1}`}
                hitSlop={8}
                className="absolute right-1.5 top-1.5 h-7 w-7 items-center justify-center rounded-full bg-black/60"
              >
                <Ionicons name="close" size={16} color="#FFFFFF" />
              </Pressable>
            )}
          </View>
        ))}
      </ScrollView>
      {note && (
        <Text variant="caption1" className="mt-2 text-muted-foreground">
          {note}
        </Text>
      )}
    </View>
  );
}
