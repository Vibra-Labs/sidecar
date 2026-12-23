/**
 * Media Service
 * Handles image upload, optimization, and caching for the mobile app
 * Uses lazy imports for native modules to avoid crashes in Expo Go
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStorage, ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { Alert } from 'react-native';
import { auth } from './firebase';
import { logger } from './logger';

const CACHE_KEY_PREFIX = '@media_cache_';
const MAX_IMAGE_WIDTH = 1920;
const MAX_IMAGE_HEIGHT = 1920;
const IMAGE_QUALITY = 0.8;

// Lazy-loaded native modules (avoid crash in Expo Go)
let ImagePicker: typeof import('expo-image-picker') | null = null;
let ImageManipulator: typeof import('expo-image-manipulator') | null = null;

async function getImagePicker() {
  if (!ImagePicker) {
    try {
      ImagePicker = await import('expo-image-picker');
    } catch (error) {
      logger.warn('Media', 'expo-image-picker unavailable:', error);
      Alert.alert(
        'Feature Unavailable',
        'Media picking requires a development build. Please run "npx expo run:ios" instead of Expo Go.'
      );
      return null;
    }
  }
  return ImagePicker;
}

async function getImageManipulator() {
  if (!ImageManipulator) {
    try {
      ImageManipulator = await import('expo-image-manipulator');
    } catch (error) {
      logger.warn('Media', 'expo-image-manipulator unavailable:', error);
      return null;
    }
  }
  return ImageManipulator;
}

export interface MediaAsset {
  uri: string;
  width: number;
  height: number;
  type: 'image' | 'video';
  fileName?: string;
  fileSize?: number;
}

interface PickerAssetLike {
  uri: string;
  width: number;
  height: number;
  type?: string | null;
  fileName?: string | null;
  fileSize?: number;
}

/**
 * Map an expo-image-picker asset to our MediaAsset.
 * Live photos / paired videos are treated as their primary still image or video.
 */
function toMediaAsset(asset: PickerAssetLike): MediaAsset {
  const type: MediaAsset['type'] =
    asset.type === 'video' || asset.type === 'pairedVideo' ? 'video' : 'image';
  return {
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    type,
    fileName: asset.fileName ?? undefined,
    fileSize: asset.fileSize,
  };
}

export interface UploadProgress {
  bytesTransferred: number;
  totalBytes: number;
  percentage: number;
}

export interface UploadResult {
  url: string;
  path: string;
  width: number;
  height: number;
}

/**
 * Request camera roll permissions
 */
export async function requestMediaLibraryPermissions(): Promise<boolean> {
  const picker = await getImagePicker();
  if (!picker) return false;
  const { status } = await picker.requestMediaLibraryPermissionsAsync();
  return status === 'granted';
}

/**
 * Request camera permissions
 */
export async function requestCameraPermissions(): Promise<boolean> {
  const picker = await getImagePicker();
  if (!picker) return false;
  const { status } = await picker.requestCameraPermissionsAsync();
  return status === 'granted';
}

/**
 * Pick an image from the media library
 */
export async function pickImageFromLibrary(
  allowsMultipleSelection = false
): Promise<MediaAsset[]> {
  const picker = await getImagePicker();
  if (!picker) return [];

  const hasPermission = await requestMediaLibraryPermissions();
  if (!hasPermission) {
    throw new Error('Media library permission denied');
  }

  const result = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection,
    quality: 1,
    allowsEditing: !allowsMultipleSelection,
    aspect: allowsMultipleSelection ? undefined : [1, 1],
  });

  if (result.canceled) {
    return [];
  }

  return result.assets.map(toMediaAsset);
}

/**
 * Take a photo with the camera
 */
export async function takePhoto(): Promise<MediaAsset | null> {
  const picker = await getImagePicker();
  if (!picker) return null;

  const hasPermission = await requestCameraPermissions();
  if (!hasPermission) {
    throw new Error('Camera permission denied');
  }

  const result = await picker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 1,
    allowsEditing: true,
    aspect: [1, 1],
  });

  if (result.canceled) {
    return null;
  }

  return toMediaAsset(result.assets[0]);
}

/**
 * Optimize an image (resize and compress)
 */
export async function optimizeImage(asset: MediaAsset): Promise<MediaAsset> {
  // Skip optimization if image is already small enough
  if (asset.width <= MAX_IMAGE_WIDTH && asset.height <= MAX_IMAGE_HEIGHT) {
    return asset;
  }

  const manipulator = await getImageManipulator();
  if (!manipulator) {
    return asset; // Return unoptimized if manipulator unavailable
  }

  // Calculate new dimensions maintaining aspect ratio
  let newWidth = asset.width;
  let newHeight = asset.height;

  if (asset.width > MAX_IMAGE_WIDTH || asset.height > MAX_IMAGE_HEIGHT) {
    const ratio = Math.min(MAX_IMAGE_WIDTH / asset.width, MAX_IMAGE_HEIGHT / asset.height);
    newWidth = Math.round(asset.width * ratio);
    newHeight = Math.round(asset.height * ratio);
  }

  const manipulatedImage = await manipulator.manipulateAsync(
    asset.uri,
    [{ resize: { width: newWidth, height: newHeight } }],
    { compress: IMAGE_QUALITY, format: manipulator.SaveFormat.JPEG }
  );

  return {
    ...asset,
    uri: manipulatedImage.uri,
    width: manipulatedImage.width,
    height: manipulatedImage.height,
  };
}

/**
 * Upload image to Firebase Storage
 */
export async function uploadImage(
  asset: MediaAsset,
  onProgress?: (progress: UploadProgress) => void
): Promise<UploadResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User not authenticated');
  }

  // Optimize image before upload
  const optimizedAsset = await optimizeImage(asset);

  // Fetch the image as a blob
  const response = await fetch(optimizedAsset.uri);
  const blob = await response.blob();

  // Generate unique filename
  const timestamp = Date.now();
  const extension = optimizedAsset.fileName?.split('.').pop() || 'jpg';
  const fileName = `${user.uid}/${timestamp}.${extension}`;

  // Create storage reference
  const storage = getStorage();
  const storageRef = ref(storage, `media/${fileName}`);

  // Upload with progress tracking
  return new Promise((resolve, reject) => {
    const uploadTask = uploadBytesResumable(storageRef, blob);

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        const progress = {
          bytesTransferred: snapshot.bytesTransferred,
          totalBytes: snapshot.totalBytes,
          percentage: (snapshot.bytesTransferred / snapshot.totalBytes) * 100,
        };
        onProgress?.(progress);
      },
      (error) => {
        reject(error);
      },
      async () => {
        const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);

        // Cache the URL locally
        await cacheMediaUrl(optimizedAsset.uri, downloadURL);

        resolve({
          url: downloadURL,
          path: fileName,
          width: optimizedAsset.width,
          height: optimizedAsset.height,
        });
      }
    );
  });
}

/**
 * Upload multiple images
 */
export async function uploadMultipleImages(
  assets: MediaAsset[],
  onProgress?: (index: number, progress: UploadProgress) => void
): Promise<UploadResult[]> {
  const results: UploadResult[] = [];

  for (let i = 0; i < assets.length; i++) {
    const result = await uploadImage(assets[i], (progress) => {
      onProgress?.(i, progress);
    });
    results.push(result);
  }

  return results;
}

/**
 * Cache media URL locally
 */
async function cacheMediaUrl(localUri: string, remoteUrl: string): Promise<void> {
  try {
    await AsyncStorage.setItem(`${CACHE_KEY_PREFIX}${localUri}`, remoteUrl);
  } catch (error) {
    console.error('Failed to cache media URL:', error);
  }
}

/**
 * Get cached media URL
 */
export async function getCachedMediaUrl(localUri: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(`${CACHE_KEY_PREFIX}${localUri}`);
  } catch (error) {
    console.error('Failed to get cached media URL:', error);
    return null;
  }
}

/**
 * Clear media cache
 */
export async function clearMediaCache(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mediaCacheKeys = keys.filter((key) => key.startsWith(CACHE_KEY_PREFIX));
    await AsyncStorage.multiRemove(mediaCacheKeys);
  } catch (error) {
    console.error('Failed to clear media cache:', error);
  }
}
