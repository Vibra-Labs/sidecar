import { View, Pressable, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, formatDistanceToNow } from 'date-fns';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  FadeInDown,
} from 'react-native-reanimated';

import { Post, ScheduledPost } from '../services/api';
import { Text } from './ui/Text';
import { Badge } from './ui/Badge';
import { Card } from './ui/Card';
import { DeltaPill } from './ui/DeltaPill';
import { PlatformIcon, PLATFORM_LABELS, toPlatformKey } from './ui/PlatformIcon';
import { springConfigs } from '../theme/animations';
import { useThemeColors } from '../hooks/useThemeColors';
import { formatCount } from '../lib/utils';
import { percentVsAverage } from './posts/postUtils';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface PostCardProps {
  post: Post | ScheduledPost;
  onPress?: () => void;
  index?: number;
  compact?: boolean;
  /** Show a "vs avg" DeltaPill next to views. Needs `averageViews`. */
  showPerformance?: boolean;
  /** The account's average views per post, used for the performance pill. */
  averageViews?: number;
}

type BadgeVariant = 'success' | 'warning' | 'destructive' | 'secondary' | 'info';

function getStatusVariant(status: string): BadgeVariant {
  switch (status) {
    case 'published':
      return 'success';
    case 'scheduled':
    case 'pending':
      return 'warning';
    case 'publishing':
      return 'info';
    case 'failed':
      return 'destructive';
    default:
      return 'secondary';
  }
}

export function PostCard({
  post,
  onPress,
  index = 0,
  compact = false,
  showPerformance = false,
  averageViews,
}: PostCardProps) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = () => {
    if (onPress) {
      scale.value = withSpring(0.97, springConfigs.buttonPress);
    }
  };

  const handlePressOut = () => {
    if (onPress) {
      scale.value = withSpring(1, springConfigs.buttonPress);
    }
  };

  const handlePress = () => {
    if (onPress) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onPress();
    }
  };

  const isScheduled = 'scheduledFor' in post;
  const content = isScheduled ? (post as ScheduledPost).content : (post as Post).text;
  const metrics = 'metrics' in post ? (post as Post).metrics : null;
  const mediaUrl = 'mediaUrl' in post ? (post as Post).mediaUrl : undefined;
  const platformKey = post.platform ? toPlatformKey(post.platform) : null;

  const viewsVsAverage = showPerformance && metrics ? percentVsAverage(metrics.views, averageViews) : null;

  const formatDate = () => {
    if (isScheduled) {
      const scheduledDate = new Date((post as ScheduledPost).scheduledFor);
      return `Scheduled for ${format(scheduledDate, 'MMM d, h:mm a')}`;
    }
    if ((post as Post).publishedAt) {
      const publishedDate = new Date((post as Post).publishedAt!);
      return formatDistanceToNow(publishedDate, { addSuffix: true });
    }
    return '';
  };

  const cardContent = (
    <Card elevation="raised" className="gap-3">
      {/* Header: platform identity + date, status on the right */}
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-row items-center gap-2.5 flex-1">
          {platformKey && <PlatformIcon platform={platformKey} size={28} />}
          <View className="flex-1">
            {platformKey && (
              <Text variant="labelSmall" numberOfLines={1}>
                {PLATFORM_LABELS[platformKey]}
              </Text>
            )}
            <Text variant="caption1" numberOfLines={1}>
              {formatDate()}
            </Text>
          </View>
        </View>
        <Badge variant={getStatusVariant(post.status)}>
          {post.status.charAt(0).toUpperCase() + post.status.slice(1)}
        </Badge>
      </View>

      {/* Content with optional media thumbnail */}
      <View className={mediaUrl && !compact ? 'flex-row gap-3' : ''}>
        <Text numberOfLines={compact ? 2 : 3} className={mediaUrl && !compact ? 'flex-1' : ''}>
          {content}
        </Text>
        {mediaUrl && !compact && (
          <Image
            source={{ uri: mediaUrl }}
            style={{ width: 64, height: 64, borderRadius: 12 }}
            resizeMode="cover"
          />
        )}
      </View>

      {metrics && (
        <MetricsRow metrics={metrics} compact={compact} viewsVsAverage={viewsVsAverage} />
      )}
    </Card>
  );

  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index * 50, 300)).duration(200).springify().damping(20)}
    >
      {onPress ? (
        <AnimatedPressable
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          accessibilityRole="button"
          style={animatedStyle}
        >
          {cardContent}
        </AnimatedPressable>
      ) : (
        cardContent
      )}
    </Animated.View>
  );
}

interface MetricsRowProps {
  metrics: NonNullable<Post['metrics']>;
  compact: boolean;
  viewsVsAverage: number | null;
}

function MetricsRow({ metrics, compact, viewsVsAverage }: MetricsRowProps) {
  const colors = useThemeColors();

  return (
    <View
      className={
        compact ? 'flex-row items-center gap-4' : 'flex-row items-center gap-4 pt-3 border-t border-border'
      }
    >
      <InlineMetric icon="eye-outline" value={metrics.views} color={colors.info} />
      <InlineMetric icon="heart-outline" value={metrics.likes} color={colors.destructive} />
      {!compact && (
        <>
          <InlineMetric icon="chatbubble-outline" value={metrics.replies} color={colors.success} />
          <InlineMetric icon="repeat-outline" value={metrics.reposts} color={colors.primary} />
        </>
      )}
      {viewsVsAverage !== null && (
        <View className="ml-auto flex-row items-center gap-1.5">
          <DeltaPill value={viewsVsAverage} />
          <Text variant="caption2">vs avg</Text>
        </View>
      )}
    </View>
  );
}

interface InlineMetricProps {
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  color: string;
}

function InlineMetric({ icon, value, color }: InlineMetricProps) {
  return (
    <View className="flex-row items-center gap-1">
      <Ionicons name={icon} size={16} color={color} />
      <Text variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
        {formatCount(value)}
      </Text>
    </View>
  );
}
