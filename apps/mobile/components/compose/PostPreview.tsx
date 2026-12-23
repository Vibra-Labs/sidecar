import * as React from 'react';
import { Image, View } from 'react-native';

import { Avatar } from '../ui/Avatar';
import { PlatformIcon } from '../ui/PlatformIcon';
import { Text } from '../ui/Text';

interface PostPreviewProps {
  text: string;
  platform: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  mediaUrls: string[];
}

/** Faux platform post so creators can see roughly how it will look. */
export function PostPreview({ text, platform, username, displayName, avatarUrl, mediaUrls }: PostPreviewProps) {
  return (
    <View
      className="rounded-card border border-border bg-card p-4"
      accessible
      accessibilityLabel={`Preview of your post as @${username}: ${text || 'empty'}`}
    >
      <View className="flex-row items-center gap-3">
        <Avatar source={avatarUrl ? { uri: avatarUrl } : undefined} fallback={username.charAt(0).toUpperCase() || 'A'} size="default" />
        <View className="flex-1">
          <Text variant="headline" numberOfLines={1}>
            {displayName || username}
          </Text>
          <Text variant="footnote" className="text-muted-foreground" numberOfLines={1}>
            @{username} · now
          </Text>
        </View>
        <PlatformIcon platform={platform} size={20} />
      </View>
      <Text variant="body" className="mt-3">
        {text || 'Your post will appear here.'}
      </Text>
      {mediaUrls.length > 0 && (
        <Image
          source={{ uri: mediaUrls[0] }}
          style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 12, marginTop: 12 }}
          resizeMode="cover"
        />
      )}
    </View>
  );
}
