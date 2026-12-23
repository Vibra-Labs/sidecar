import React, { useCallback } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { PostCard } from './PostCard';
import { Post, ScheduledPost } from '../services/api';
import { Text } from './ui/Text';
import { springConfigs } from '../theme/animations';
import { useThemeColors } from '../hooks/useThemeColors';

interface SwipeablePostCardProps {
  post: Post | ScheduledPost;
  index?: number;
  onEdit?: (post: Post | ScheduledPost) => void;
  onDelete?: (post: Post | ScheduledPost) => void;
  onPress?: () => void;
}

const ACTION_WIDTH = 80;
const SWIPE_THRESHOLD = 60;

export function SwipeablePostCard({
  post,
  index = 0,
  onEdit,
  onDelete,
  onPress,
}: SwipeablePostCardProps) {
  const colors = useThemeColors();
  const translateX = useSharedValue(0);
  const isSwipeActive = useSharedValue(false);

  const triggerHaptic = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, []);

  const handleDelete = useCallback(() => {
    Alert.alert(
      'Delete Post',
      'Are you sure you want to delete this post? This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onDelete?.(post);
          },
        },
      ]
    );
  }, [post, onDelete]);

  const handleEdit = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onEdit?.(post);
  }, [post, onEdit]);

  const panGesture = Gesture.Pan()
    .activeOffsetX([-10, 10])
    .failOffsetY([-5, 5])
    .onStart(() => {
      isSwipeActive.value = true;
    })
    .onUpdate((event) => {
      // Limit swipe range
      const clampedX = Math.max(-ACTION_WIDTH, Math.min(ACTION_WIDTH, event.translationX));
      translateX.value = clampedX;

      // Haptic feedback when crossing threshold
      if (
        (Math.abs(event.translationX) > SWIPE_THRESHOLD && Math.abs(translateX.value) <= SWIPE_THRESHOLD) ||
        (Math.abs(event.translationX) <= SWIPE_THRESHOLD && Math.abs(translateX.value) > SWIPE_THRESHOLD)
      ) {
        runOnJS(triggerHaptic)();
      }
    })
    .onEnd((event) => {
      isSwipeActive.value = false;

      if (event.translationX < -SWIPE_THRESHOLD && onDelete) {
        // Swiped left - Delete
        runOnJS(handleDelete)();
        translateX.value = withSpring(0, springConfigs.drag);
      } else if (event.translationX > SWIPE_THRESHOLD && onEdit) {
        // Swiped right - Edit
        runOnJS(handleEdit)();
        translateX.value = withSpring(0, springConfigs.drag);
      } else {
        // Return to center
        translateX.value = withSpring(0, springConfigs.drag);
      }
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  // Left action (Edit) - revealed when swiping right
  const leftActionStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      translateX.value,
      [0, SWIPE_THRESHOLD],
      [0, 1],
      Extrapolation.CLAMP
    );
    const scale = interpolate(
      translateX.value,
      [0, SWIPE_THRESHOLD],
      [0.8, 1],
      Extrapolation.CLAMP
    );
    return {
      opacity,
      transform: [{ scale }],
    };
  });

  // Right action (Delete) - revealed when swiping left
  const rightActionStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      translateX.value,
      [-SWIPE_THRESHOLD, 0],
      [1, 0],
      Extrapolation.CLAMP
    );
    const scale = interpolate(
      translateX.value,
      [-SWIPE_THRESHOLD, 0],
      [1, 0.8],
      Extrapolation.CLAMP
    );
    return {
      opacity,
      transform: [{ scale }],
    };
  });

  return (
    <View style={styles.container}>
      {/* Left Action - Edit (Blue) */}
      {onEdit && (
        <Animated.View
          style={[styles.actionContainer, styles.leftAction, { backgroundColor: colors.info }, leftActionStyle]}
        >
          <View style={styles.actionContent}>
            <Ionicons name="pencil" size={22} color="#FFFFFF" />
            <Text style={styles.actionText}>Edit</Text>
          </View>
        </Animated.View>
      )}

      {/* Right Action - Delete (Red) */}
      {onDelete && (
        <Animated.View
          style={[
            styles.actionContainer,
            styles.rightAction,
            { backgroundColor: colors.destructive },
            rightActionStyle,
          ]}
        >
          <View style={styles.actionContent}>
            <Ionicons name="trash" size={22} color="#FFFFFF" />
            <Text style={styles.actionText}>Delete</Text>
          </View>
        </Animated.View>
      )}

      {/* Card Content */}
      <GestureDetector gesture={panGesture}>
        <Animated.View style={[styles.cardWrapper, { backgroundColor: colors.card }, cardStyle]}>
          <PostCard post={post} index={index} onPress={onPress} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    marginBottom: 12,
  },
  cardWrapper: {
    borderRadius: 20,
  },
  actionContainer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: ACTION_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 20,
  },
  leftAction: {
    left: 0,
  },
  rightAction: {
    right: 0,
  },
  actionContent: {
    alignItems: 'center',
    gap: 4,
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
});

export default SwipeablePostCard;
