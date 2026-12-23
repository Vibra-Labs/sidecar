import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../firebase';
import mediaLibraryService from './mediaLibraryService';

/** A File that callers may have tagged with its pixel dimensions. */
export type UploadFile = File & { width?: number; height?: number };

/** Metadata for an uploaded file, used in scheduling payloads. */
export interface UploadedMedia {
  url: string;
  path: string;
  type: 'image' | 'video' | 'reels';
  order?: number;
  isReel?: boolean;
  alt: string;
  width?: number;
  height?: number;
  size: number;
  contentType: string;
  filename: string;
  mediaId?: string;
}

export interface UploadOptions {
  /** Register uploads in the media library (default: true) */
  registerInLibrary?: boolean;
  /** Optional folder ID for library organization */
  folderId?: string | null;
}

export interface VideoUploadOptions extends UploadOptions {
  /** Marks the video as a Reel for Instagram */
  isReel?: boolean;
}

const sanitizeFilename = (name: string | undefined): string => (name || 'image')
  .replace(/[^\w.-]+/g, '_')
  .slice(-80);

const mediaUploadService = {
  /**
   * Upload one or more image files to Firebase Storage.
   * Returns metadata suitable for scheduling payloads.
   */
  async uploadImages(files: UploadFile[] = [], userId: string, options: UploadOptions = {}): Promise<UploadedMedia[]> {
    const { registerInLibrary = true, folderId = null } = options;
    console.log('📸 mediaUploadService.uploadImages called:', { filesCount: files?.length || 0, userId, registerInLibrary });

    if (!userId) {
      throw new Error('Missing userId for upload');
    }

    const uploads: UploadedMedia[] = [];

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      console.log(`📸 Uploading file ${i + 1}/${files.length}:`, { name: file?.name, size: file?.size, type: file?.type });

      const safeName = sanitizeFilename(file?.name);
      const path = `threads-media/${userId}/${Date.now()}_${i}_${safeName}`;
      const storageRef = ref(storage, path);

      await uploadBytes(storageRef, file, { contentType: file.type });
      const url = await getDownloadURL(storageRef);
      console.log(`📸 File ${i + 1} uploaded, URL:`, url?.substring(0, 80));

      const uploadData: UploadedMedia = {
        url,
        path,
        type: 'image',
        order: i,
        alt: '',
        width: file.width,
        height: file.height,
        size: file.size,
        contentType: file.type,
        filename: file.name,
      };

      uploads.push(uploadData);

      // Register in media library
      if (registerInLibrary) {
        try {
          const mediaId = await mediaLibraryService.registerMedia({
            url,
            storagePath: path,
            filename: file.name || safeName,
            contentType: file.type || 'image/jpeg',
            size: file.size || 0,
            width: file.width,
            height: file.height,
            folderId,
            tags: [],
          });
          uploadData.mediaId = mediaId;
          console.log(`📸 File ${i + 1} registered in library:`, mediaId);
        } catch (err) {
          // Don't fail the upload if library registration fails
          console.warn('📸 Failed to register in media library:', err);
        }
      }
    }

    console.log('📸 mediaUploadService.uploadImages complete:', { uploadedCount: uploads.length });
    return uploads;
  },

  /**
   * Upload a video file to Firebase Storage.
   * Returns metadata suitable for scheduling payloads.
   */
  async uploadVideo(file: File, userId: string, options: VideoUploadOptions = {}): Promise<UploadedMedia> {
    const { isReel = false, registerInLibrary = true, folderId = null } = options;
    console.log('🎬 mediaUploadService.uploadVideo called:', { fileName: file?.name, size: file?.size, type: file?.type, userId, isReel });

    if (!userId) {
      throw new Error('Missing userId for upload');
    }

    if (!file) {
      throw new Error('Missing video file for upload');
    }

    const safeName = sanitizeFilename(file?.name);
    const path = `threads-media/${userId}/videos/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, path);

    await uploadBytes(storageRef, file, { contentType: file.type });
    const url = await getDownloadURL(storageRef);
    console.log('🎬 Video uploaded, URL:', url?.substring(0, 80));

    const uploadData: UploadedMedia = {
      url,
      path,
      type: isReel ? 'reels' : 'video',
      isReel,
      alt: '',
      size: file.size,
      contentType: file.type,
      filename: file.name,
    };

    // Register in media library
    if (registerInLibrary) {
      try {
        const mediaId = await mediaLibraryService.registerMedia({
          url,
          storagePath: path,
          filename: file.name || safeName,
          contentType: file.type || 'video/mp4',
          size: file.size || 0,
          folderId,
          tags: isReel ? ['reel'] : ['video'],
        });
        uploadData.mediaId = mediaId;
        console.log('🎬 Video registered in library:', mediaId);
      } catch (err) {
        // Don't fail the upload if library registration fails
        console.warn('🎬 Failed to register video in media library:', err);
      }
    }

    console.log('🎬 mediaUploadService.uploadVideo complete');
    return uploadData;
  },
};

export default mediaUploadService;
