import * as admin from 'firebase-admin';
import { v4 as uuidv4 } from 'uuid';
import logger from './logger';

export interface ImageDownloadResult {
  success: boolean;
  url?: string;
  error?: string;
}

/**
 * Downloads an image from a URL and saves it to Firebase Storage
 * @param imageUrl - The URL of the image to download
 * @param userId - The user ID for organizing storage
 * @param filename - Optional filename (will generate UUID if not provided)
 * @returns The public URL of the saved image or null if failed
 */
export async function downloadAndSaveImage(
  imageUrl: string,
  userId: string,
  filename?: string
): Promise<ImageDownloadResult> {
  try {
    if (!imageUrl || imageUrl.trim() === '') {
      logger.info('🖼️ [DOWNLOAD] No image URL provided, skipping download');
      return { success: false, error: 'No image URL provided' };
    }

    logger.info(`🖼️ [DOWNLOAD] Starting download from: ${imageUrl.substring(0, 60)}...`);

    // Download the image from the URL
    const response = await fetch(imageUrl);

    if (!response.ok) {
      logger.error(`❌ [DOWNLOAD] Failed to download image: HTTP ${response.status}`);
      return {
        success: false,
        error: `Failed to download image: HTTP ${response.status}`
      };
    }

    // Get the image buffer
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    logger.info(`🖼️ [DOWNLOAD] Downloaded ${buffer.length} bytes`);

    // Determine file extension from Content-Type or URL
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    let extension = 'jpg';

    if (contentType.includes('png')) {
      extension = 'png';
    } else if (contentType.includes('gif')) {
      extension = 'gif';
    } else if (contentType.includes('webp')) {
      extension = 'webp';
    }

    // Generate filename if not provided
    const finalFilename = filename || `${uuidv4()}.${extension}`;
    const storagePath = `users/${userId}/avatars/${finalFilename}`;

    logger.info(`🖼️ [STORAGE] Uploading to path: ${storagePath}`);

    // Get Firebase Storage bucket
    const bucket = admin.storage().bucket();
    logger.info(`🖼️ [STORAGE] Bucket name: ${bucket.name}`);

    const file = bucket.file(storagePath);

    // Generate a download token for authenticated access
    const downloadToken = uuidv4();

    // Upload the image with private access
    await file.save(buffer, {
      contentType,
      metadata: {
        firebaseStorageDownloadTokens: downloadToken,
        cacheControl: 'private, max-age=31536000', // Cache for 1 year, but private
        contentDisposition: 'inline', // Display in browser, don't force download
      },
    });

    logger.info(`✅ [STORAGE] Image saved to Firebase Storage (private): ${storagePath}`);

    // Generate authenticated download URL using the token
    // This URL is only accessible with the token, not publicly
    const authenticatedUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;

    logger.info(`✅ [STORAGE] Image accessible via authenticated URL`);
    logger.info(`✅ [STORAGE] URL: ${authenticatedUrl.substring(0, 100)}...`);

    return {
      success: true,
      url: authenticatedUrl,
    };
  } catch (error) {
    logger.error('❌ [DOWNLOAD/STORAGE] Error downloading and saving image:', error);
    if (error instanceof Error) {
      logger.error('❌ [DOWNLOAD/STORAGE] Error details:', error.message, error.stack);
    }
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

/**
 * Downloads a Threads/Instagram profile picture and saves it locally
 * @param threadsProfilePictureUrl - The URL from Threads API
 * @param userId - The user ID
 * @param threadsUserId - The Threads user ID for unique naming
 * @returns The permanent storage URL or the original URL if download fails
 */
export async function saveThreadsProfilePicture(
  threadsProfilePictureUrl: string | undefined,
  userId: string,
  threadsUserId: string
): Promise<string | undefined> {
  logger.info('🖼️ [IMAGE STORAGE] saveThreadsProfilePicture called:', {
    hasUrl: !!threadsProfilePictureUrl,
    userId,
    threadsUserId,
    urlPreview: threadsProfilePictureUrl?.substring(0, 60)
  });

  if (!threadsProfilePictureUrl) {
    logger.info('🖼️ [IMAGE STORAGE] No Threads profile picture URL provided');
    return undefined;
  }

  try {
    const filename = `threads_${threadsUserId}_avatar.jpg`;
    logger.info('🖼️ [IMAGE STORAGE] Downloading image, target filename:', filename);

    const result = await downloadAndSaveImage(threadsProfilePictureUrl, userId, filename);

    logger.info('🖼️ [IMAGE STORAGE] Download result:', {
      success: result.success,
      hasUrl: !!result.url,
      error: result.error,
      savedUrl: result.url?.substring(0, 80)
    });

    if (result.success && result.url) {
      logger.info(`✅ [IMAGE STORAGE] Successfully saved Threads profile picture for user ${threadsUserId}`);
      logger.info(`✅ [IMAGE STORAGE] Storage URL: ${result.url}`);
      return result.url;
    } else {
      logger.warn(`⚠️ [IMAGE STORAGE] Failed to save profile picture, using original URL: ${result.error}`);
      // Fallback to original URL if download fails
      return threadsProfilePictureUrl;
    }
  } catch (error) {
    logger.error('❌ [IMAGE STORAGE] Error in saveThreadsProfilePicture:', error);
    // Fallback to original URL on any error
    return threadsProfilePictureUrl;
  }
}

/**
 * Deletes a user's avatar from Firebase Storage
 * @param userId - The user ID
 * @param threadsUserId - The Threads user ID
 */
export async function deleteThreadsProfilePicture(
  userId: string,
  threadsUserId: string
): Promise<void> {
  try {
    const filename = `threads_${threadsUserId}_avatar.jpg`;
    const storagePath = `users/${userId}/avatars/${filename}`;

    const bucket = admin.storage().bucket();
    const file = bucket.file(storagePath);

    await file.delete();
    logger.info(`Deleted profile picture: ${storagePath}`);
  } catch (error) {
    // Ignore errors if file doesn't exist
    logger.warn('Could not delete profile picture (may not exist):', error);
  }
}

/**
 * Deletes a brand set logo from Firebase Storage
 * @param logoUrl - The Firebase Storage URL of the logo to delete
 */
export async function deleteBrandSetLogo(logoUrl: string): Promise<void> {
  if (!logoUrl) {
    return;
  }

  try {
    // Parse the storage path from the Firebase Storage URL
    // URL format: https://firebasestorage.googleapis.com/v0/b/BUCKET/o/PATH?alt=media&token=TOKEN
    const urlPattern = /\/o\/([^?]+)\?/;
    const match = logoUrl.match(urlPattern);

    if (!match) {
      logger.warn('Could not parse storage path from logo URL:', logoUrl.substring(0, 100));
      return;
    }

    const encodedPath = match[1];
    const storagePath = decodeURIComponent(encodedPath);

    const bucket = admin.storage().bucket();
    const file = bucket.file(storagePath);

    await file.delete();
    logger.info(`Deleted brand set logo: ${storagePath}`);
  } catch (error: any) {
    // Ignore errors if file doesn't exist (404) or other issues
    if (error?.code === 404) {
      logger.info('Brand set logo already deleted or does not exist');
    } else {
      logger.warn('Could not delete brand set logo:', error?.message || error);
    }
  }
}
