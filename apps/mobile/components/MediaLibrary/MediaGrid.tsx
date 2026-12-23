/**
 * MediaGrid Component
 * 3-column grid for displaying and selecting media from camera roll
 */

import React, { useState, useCallback } from 'react';
import {
  View,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Dimensions,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  FadeIn,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import { MediaAsset } from '../../services/media';
import { Text } from '../ui/Text';
import { springConfigs } from '../../theme/animations';
import { useThemeColors } from '../../hooks/useThemeColors';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface MediaGridProps {
  media: MediaAsset[];
  selectedMedia: MediaAsset[];
  onSelectMedia: (media: MediaAsset) => void;
  onDeselectMedia: (media: MediaAsset) => void;
  multiSelect?: boolean;
  maxSelection?: number;
  loading?: boolean;
  onEndReached?: () => void;
}

const SCREEN_WIDTH = Dimensions.get('window').width;
const GRID_SPACING = 2;
const GRID_COLUMNS = 3;
const ITEM_SIZE = (SCREEN_WIDTH - GRID_SPACING * (GRID_COLUMNS + 1)) / GRID_COLUMNS;

export function MediaGrid({
  media,
  selectedMedia,
  onSelectMedia,
  onDeselectMedia,
  multiSelect = true,
  maxSelection = 10,
  loading = false,
  onEndReached,
}: MediaGridProps) {
  const colors = useThemeColors();
  const isMediaSelected = useCallback(
    (asset: MediaAsset) => {
      return selectedMedia.some((selected) => selected.uri === asset.uri);
    },
    [selectedMedia]
  );

  const getSelectionIndex = useCallback(
    (asset: MediaAsset) => {
      return selectedMedia.findIndex((selected) => selected.uri === asset.uri);
    },
    [selectedMedia]
  );

  const handleMediaPress = useCallback(
    (asset: MediaAsset) => {
      const isSelected = isMediaSelected(asset);

      if (isSelected) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onDeselectMedia(asset);
      } else {
        if (!multiSelect && selectedMedia.length > 0) {
          // Single selection mode - replace existing selection
          onDeselectMedia(selectedMedia[0]);
        }

        if (selectedMedia.length >= maxSelection) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          return;
        }

        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onSelectMedia(asset);
      }
    },
    [
      isMediaSelected,
      multiSelect,
      selectedMedia,
      maxSelection,
      onSelectMedia,
      onDeselectMedia,
    ]
  );

  const renderItem = ({ item, index }: { item: MediaAsset; index: number }) => (
    <MediaGridItem
      asset={item}
      index={index}
      isSelected={isMediaSelected(item)}
      selectionIndex={getSelectionIndex(item)}
      onPress={handleMediaPress}
    />
  );

  const keyExtractor = (item: MediaAsset, index: number) => item.uri || index.toString();

  return (
    <View style={styles.container}>
      <FlatList
        data={media}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        numColumns={GRID_COLUMNS}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          loading ? (
            <View style={styles.emptyContainer}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text variant="body" className="text-muted-foreground mt-4">
                Loading media...
              </Text>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <Ionicons name="images-outline" size={64} color={colors.placeholder} />
              <Text variant="headline" className="mt-4">
                No media found
              </Text>
              <Text variant="subheadline" className="mt-2 text-center px-8">
                Grant camera roll access to select photos
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          loading ? (
            <View style={styles.footer}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : null
        }
      />
    </View>
  );
}

interface MediaGridItemProps {
  asset: MediaAsset;
  index: number;
  isSelected: boolean;
  selectionIndex: number;
  onPress: (asset: MediaAsset) => void;
}

function MediaGridItem({
  asset,
  index,
  isSelected,
  selectionIndex,
  onPress,
}: MediaGridItemProps) {
  const scale = useSharedValue(1);
  const checkScale = useSharedValue(isSelected ? 1 : 0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const checkAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  const handlePressIn = () => {
    scale.value = withSpring(0.95, springConfigs.buttonPress);
  };

  const handlePressOut = () => {
    scale.value = withSpring(1, springConfigs.buttonPress);
  };

  const handlePress = () => {
    onPress(asset);
    checkScale.value = withSpring(isSelected ? 0 : 1, springConfigs.buttonPress);
  };

  React.useEffect(() => {
    checkScale.value = withSpring(isSelected ? 1 : 0, springConfigs.gentle);
  }, [isSelected, checkScale]);

  return (
    <Animated.View
      entering={FadeIn.delay(index * 20).duration(200)}
      style={styles.itemContainer}
    >
      <AnimatedPressable
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={[styles.item, animatedStyle]}
      >
        <Image source={{ uri: asset.uri }} style={styles.image} resizeMode="cover" />

        {/* Selection overlay */}
        {isSelected && <View style={styles.selectedOverlay} />}

        {/* Selection indicator */}
        <Animated.View style={[styles.checkContainer, checkAnimatedStyle]}>
          <View style={styles.checkBackground}>
            <Ionicons name="checkmark" size={16} color="#FFFFFF" />
          </View>
          {selectionIndex >= 0 && (
            <View style={styles.numberBadge}>
              <Text variant="caption1" className="text-white font-bold">
                {selectionIndex + 1}
              </Text>
            </View>
          )}
        </Animated.View>

        {/* Video indicator */}
        {asset.type === 'video' && (
          <View style={styles.videoBadge}>
            <Ionicons name="videocam" size={16} color="#FFFFFF" />
          </View>
        )}
      </AnimatedPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingVertical: GRID_SPACING,
  },
  row: {
    gap: GRID_SPACING,
    paddingHorizontal: GRID_SPACING,
    marginBottom: GRID_SPACING,
  },
  itemContainer: {
    width: ITEM_SIZE,
    height: ITEM_SIZE,
  },
  item: {
    width: '100%',
    height: '100%',
    borderRadius: 4,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  selectedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(139, 92, 246, 0.3)',
  },
  checkContainer: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    gap: 4,
  },
  checkBackground: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#8B5CF6',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  numberBadge: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#8B5CF6',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
  videoBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  footer: {
    paddingVertical: 16,
    alignItems: 'center',
  },
});
