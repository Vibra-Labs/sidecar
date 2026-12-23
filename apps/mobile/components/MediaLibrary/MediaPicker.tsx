/**
 * MediaPicker Component
 * Bottom sheet interface for picking and uploading media
 * Uses expo-image-picker only (no expo-media-library native module needed)
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, StyleSheet, Alert, ActivityIndicator, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { BottomSheet, BottomSheetRef } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';
import { MediaGrid } from './MediaGrid';
import { useThemeColors } from '../../hooks/useThemeColors';
import { logger } from '../../services/logger';
import {
  MediaAsset,
  pickImageFromLibrary,
  takePhoto,
  uploadImage,
  uploadMultipleImages,
  UploadResult,
} from '../../services/media';

interface MediaPickerProps {
  visible: boolean;
  onClose: () => void;
  onMediaSelected: (urls: UploadResult[]) => void;
  multiSelect?: boolean;
  maxSelection?: number;
  /** Visible height of the host view; keeps the footer buttons on screen inside modal screens */
  maxHeight?: number;
}

const SHEET_SNAP = 0.9;
const HANDLE_HEIGHT = 24;

export function MediaPicker({
  visible,
  onClose,
  onMediaSelected,
  multiSelect = true,
  maxSelection = 10,
  maxHeight,
}: MediaPickerProps) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const bodyHeight: number =
    Math.min(windowHeight * SHEET_SNAP, maxHeight ?? windowHeight) - HANDLE_HEIGHT - insets.bottom;
  const bottomSheetRef = useRef<BottomSheetRef>(null);
  const [selectedMedia, setSelectedMedia] = useState<MediaAsset[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
    percentage: number;
  }>({ current: 0, total: 0, percentage: 0 });

  // Open/close sheet based on visible prop
  useEffect(() => {
    if (visible) {
      bottomSheetRef.current?.open(0.9);
    } else {
      bottomSheetRef.current?.close();
    }
  }, [visible]);

  const handleSelectMedia = useCallback((media: MediaAsset) => {
    setSelectedMedia((prev) => [...prev, media]);
  }, []);

  const handleDeselectMedia = useCallback((media: MediaAsset) => {
    setSelectedMedia((prev) => prev.filter((m) => m.uri !== media.uri));
  }, []);

  const handlePickFromLibrary = useCallback(async () => {
    try {
      const media = await pickImageFromLibrary(multiSelect);
      if (media.length > 0) {
        setSelectedMedia((prev) => [...prev, ...media]);
      }
    } catch (error: any) {
      logger.error('MediaPicker', 'Failed to pick image:', error);
      if (error.message !== 'Media library permission denied') {
        Alert.alert('Error', 'Failed to pick image from library');
      }
    }
  }, [multiSelect]);

  const handleTakePhoto = useCallback(async () => {
    try {
      const media = await takePhoto();
      if (media) {
        setSelectedMedia((prev) => [...prev, media]);
      }
    } catch (error: any) {
      logger.error('MediaPicker', 'Failed to take photo:', error);
      if (error.message !== 'Camera permission denied') {
        Alert.alert('Error', 'Failed to take photo');
      }
    }
  }, []);

  const handleUpload = useCallback(async () => {
    if (selectedMedia.length === 0) return;

    try {
      setUploading(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      let results: UploadResult[];

      if (selectedMedia.length === 1) {
        const result = await uploadImage(selectedMedia[0], (progress) => {
          setUploadProgress({
            current: 1,
            total: 1,
            percentage: progress.percentage,
          });
        });
        results = [result];
      } else {
        results = await uploadMultipleImages(selectedMedia, (index, progress) => {
          setUploadProgress({
            current: index + 1,
            total: selectedMedia.length,
            percentage: progress.percentage,
          });
        });
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onMediaSelected(results);
      handleCancel();
    } catch (error) {
      logger.error('MediaPicker', 'Failed to upload media:', error);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Upload Failed', 'Failed to upload media. Please try again.');
    } finally {
      setUploading(false);
      setUploadProgress({ current: 0, total: 0, percentage: 0 });
    }
  }, [selectedMedia, onMediaSelected]);

  const handleCancel = useCallback(() => {
    setSelectedMedia([]);
    bottomSheetRef.current?.close();
    onClose();
  }, [onClose]);

  return (
    <BottomSheet
      ref={bottomSheetRef}
      onClose={onClose}
      snapPoints={[0.9]}
    >
      <View style={[styles.container, { height: bodyHeight }]}>
        {/* Title */}
        <Text variant="headline" className="px-4 pb-3">
          Select Media
        </Text>

        {/* Action buttons */}
        <View style={styles.actions}>
          <Button
            variant="tinted"
            size="sm"
            onPress={handleTakePhoto}
            disabled={uploading}
            className="flex-1"
          >
            <View className="flex-row items-center gap-2">
              <Ionicons name="camera-outline" size={18} color={colors.primary} />
              <Text variant="labelMedium" className="text-primary">
                Camera
              </Text>
            </View>
          </Button>
          <Button
            variant="tinted"
            size="sm"
            onPress={handlePickFromLibrary}
            disabled={uploading}
            className="flex-1"
          >
            <View className="flex-row items-center gap-2">
              <Ionicons name="images-outline" size={18} color={colors.primary} />
              <Text variant="labelMedium" className="text-primary">
                Library
              </Text>
            </View>
          </Button>
        </View>

        {/* Selected media grid */}
        {selectedMedia.length > 0 && (
          <View style={styles.gridContainer}>
            <MediaGrid
              media={selectedMedia}
              selectedMedia={selectedMedia}
              onSelectMedia={handleSelectMedia}
              onDeselectMedia={handleDeselectMedia}
              multiSelect={multiSelect}
              maxSelection={maxSelection}
            />
          </View>
        )}

        {/* Empty state when no media selected */}
        {selectedMedia.length === 0 && (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIconOuter, { backgroundColor: colors.primary + '0D' }]}>
              <View style={[styles.emptyIconInner, { backgroundColor: colors.primary + '1A' }]}>
                <Ionicons name="images-outline" size={28} color={colors.primary} />
              </View>
            </View>
            <Text variant="title3" className="mt-4 font-semibold">
              No media selected
            </Text>
            <Text variant="callout" className="mt-2 text-center px-8 text-muted-foreground leading-6">
              Use the buttons above to pick photos from your library or take a new one
            </Text>
          </View>
        )}

        {/* Upload progress */}
        {uploading && (
          <View style={[styles.uploadProgress, { backgroundColor: colors.muted }]}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text variant="subheadline" className="ml-3">
              Uploading {uploadProgress.current} of {uploadProgress.total}...{' '}
              {Math.round(uploadProgress.percentage)}%
            </Text>
          </View>
        )}

        {/* Bottom actions */}
        <View style={[styles.bottomActions, { borderTopColor: colors.border }]}>
          <Button variant="gray" onPress={handleCancel} disabled={uploading} className="flex-1">
            Cancel
          </Button>
          <Button
            variant="filled"
            onPress={handleUpload}
            disabled={selectedMedia.length === 0 || uploading}
            loading={uploading}
            className="flex-1"
          >
            {uploading
              ? 'Uploading...'
              : `Upload ${selectedMedia.length > 0 ? `(${selectedMedia.length})` : ''}`}
          </Button>
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  gridContainer: {
    flex: 1,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyIconOuter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIconInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadProgress: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  bottomActions: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
