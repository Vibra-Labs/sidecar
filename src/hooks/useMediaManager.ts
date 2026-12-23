import { useState, useRef, useEffect } from 'react';
import type { Dispatch, DragEvent, MutableRefObject, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import { notifications } from '@mantine/notifications';
import { compressImages } from '../utils/imageCompression';

/** The composer's post being edited. Images are data/blob URLs, parallel to imageFiles. */
export interface PostData {
  text: string;
  images: string[];
  imageFiles: File[];
  video: string | null;
  videoFile: File | null;
  videoDuration: number | null;
  isReel: boolean;
}

export type SetPostData = Dispatch<SetStateAction<PostData>>;

/** What ImageCropperModal passes back; blob is null for "use original". */
export interface CropResult {
  dataUrl: string;
  blob: Blob | null;
}

export interface StockPhotoSelection {
  file: File;
  previewUrl: string;
}

export interface UseMediaManagerParams {
  t: TFunction;
  postData: PostData;
  setPostData: SetPostData;
}

export interface UseMediaManagerResult {
  cropperOpened: boolean;
  setCropperOpened: Dispatch<SetStateAction<boolean>>;
  imageToCrop: string | null;
  pendingFile: File | null;
  editingImageIndex: number | null;
  stockPhotoOpened: boolean;
  setStockPhotoOpened: Dispatch<SetStateAction<boolean>>;
  isDragging: boolean;
  draggedImageIndex: number | null;
  compressingImages: boolean;
  // Mantine's FileInput forwards its ref to a button
  mobileFileInputRef: MutableRefObject<HTMLButtonElement | null>;
  handleMobileImageSelect: (file: File | null | undefined) => void;
  handleMultipleImages: (files: File[] | null | undefined) => Promise<void>;
  handleFileInputChange: (files: File | File[] | null | undefined) => void;
  handleEditImage: (index: number) => void;
  handleCropComplete: (result: CropResult) => void;
  handleStockPhotoSelect: (selection: StockPhotoSelection) => void;
  handleRemoveImage: (index: number) => void;
  handleRemoveVideo: () => void;
  handleDragOver: (e: DragEvent) => void;
  handleDragLeave: (e: DragEvent) => void;
  handleDrop: (e: DragEvent) => void;
  handleImageDragStart: (e: DragEvent, index: number) => void;
  handleImageDragOver: (e: DragEvent) => void;
  handleImageDrop: (e: DragEvent, targetIndex: number) => void;
  handleImageDragEnd: () => void;
  handleCompressImages: (oversizedFiles: File[], maxSize: number) => Promise<void>;
}

/**
 * Hook for managing media (images/videos) in post creation
 */
export function useMediaManager({ t, postData, setPostData }: UseMediaManagerParams): UseMediaManagerResult {
  const [cropperOpened, setCropperOpened] = useState<boolean>(false);
  const [imageToCrop, setImageToCrop] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [editingImageIndex, setEditingImageIndex] = useState<number | null>(null);
  const [stockPhotoOpened, setStockPhotoOpened] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(null);
  const [compressingImages, setCompressingImages] = useState<boolean>(false);

  const mobileFileInputRef = useRef<HTMLButtonElement | null>(null);
  const postDataRef = useRef<PostData>(postData);

  // Keep ref updated
  useEffect(() => {
    postDataRef.current = postData;
  }, [postData]);

  // Cleanup blob URLs on unmount
  useEffect(() => {
    return () => {
      const currentData = postDataRef.current;
      currentData.images.forEach(url => {
        if (url?.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
      });
      if (currentData.video?.startsWith('blob:')) {
        URL.revokeObjectURL(currentData.video);
      }
    };
  }, []);

  // Handle mobile image/video selection
  const handleMobileImageSelect = (file: File | null | undefined): void => {
    if (!file) return;

    const isVideo = file.type?.startsWith('video/');
    const isImage = file.type?.startsWith('image/');
    const maxSize = isVideo ? 100 * 1024 * 1024 : 10 * 1024 * 1024;
    const maxSizeLabel = isVideo ? '100MB' : '10MB';

    if (file.size > maxSize) {
      notifications.show({
        title: t('postComposer.fileTooLarge', { defaultValue: 'File too large' }),
        message: t('postComposer.fileTooLargeMsg', { defaultValue: `Max file size is ${maxSizeLabel}` }),
        color: 'red',
      });
      return;
    }

    if (!isImage && !isVideo) {
      notifications.show({
        title: t('postComposer.invalidFileType', { defaultValue: 'Invalid file' }),
        message: t('postComposer.invalidFileTypeMsg', { defaultValue: 'Please select an image or video file' }),
        color: 'red',
      });
      return;
    }

    if (isVideo) {
      handleVideoFile(file);
    } else {
      handleImageFile(file);
    }
  };

  const handleVideoFile = (file: File): void => {
    const videoUrl = URL.createObjectURL(file);
    const videoElement = document.createElement('video');
    videoElement.preload = 'metadata';

    videoElement.onloadedmetadata = () => {
      const duration = videoElement.duration;
      URL.revokeObjectURL(videoElement.src);

      const maxDuration = 60 * 60; // 60 minutes
      const reelsMaxDuration = 90; // 90 seconds for Reels

      if (duration > maxDuration) {
        notifications.show({
          title: t('postComposer.videoTooLong', { defaultValue: 'Video too long' }),
          message: t('postComposer.videoTooLongMsg', { defaultValue: 'Videos must be under 60 minutes' }),
          color: 'red',
        });
        return;
      }

      const reelsWarning = duration > reelsMaxDuration;

      if (postDataRef.current.images.length > 0) {
        notifications.show({
          title: t('postComposer.videoReplacesImages', { defaultValue: 'Video replaces images' }),
          message: t('postComposer.videoReplacesImagesMsg', { defaultValue: 'Adding a video will remove your attached images.' }),
          color: 'orange',
          autoClose: 3000,
        });
      }

      // Revoke existing video URL if any
      if (postDataRef.current.video?.startsWith('blob:')) {
        URL.revokeObjectURL(postDataRef.current.video);
      }

      const newVideoUrl = URL.createObjectURL(file);
      setPostData(prev => ({
        ...prev,
        video: newVideoUrl,
        videoFile: file,
        videoDuration: duration,
        images: [],
        imageFiles: [],
        isReel: false,
      }));

      notifications.show({
        title: t('postComposer.videoAdded', { defaultValue: 'Video added' }),
        message: reelsWarning
          ? t('postComposer.videoAddedReelsWarning', { defaultValue: 'Video attached. Note: Too long for Reels (max 90s)' })
          : t('postComposer.videoAddedMsg', { defaultValue: 'Video attached to your post' }),
        color: reelsWarning ? 'orange' : 'green',
        autoClose: 3000,
      });
    };

    videoElement.onerror = () => {
      URL.revokeObjectURL(videoUrl);
      notifications.show({
        title: t('postComposer.videoError', { defaultValue: 'Video error' }),
        message: t('postComposer.videoErrorMsg', { defaultValue: 'Could not read video file. Please try another format.' }),
        color: 'red',
      });
    };

    videoElement.src = videoUrl;
  };

  const handleImageFile = (file: File): void => {
    if (postDataRef.current.video) {
      notifications.show({
        title: t('postComposer.imageReplacesVideo', { defaultValue: 'Image replaces video' }),
        message: t('postComposer.imageReplacesVideoMsg', { defaultValue: 'Adding an image will remove your attached video.' }),
        color: 'orange',
        autoClose: 3000,
      });
      if (postDataRef.current.video.startsWith('blob:')) {
        URL.revokeObjectURL(postDataRef.current.video);
      }
    }

    const reader = new FileReader();
    reader.onload = (e: ProgressEvent<FileReader>) => {
      // readAsDataURL always yields a string result
      const dataUrl = e.target?.result as string;
      setPostData(prev => ({
        ...prev,
        images: [...prev.images, dataUrl],
        imageFiles: [...prev.imageFiles, file],
        video: null,
        videoFile: null,
        isReel: false,
      }));
      notifications.show({
        title: t('postComposer.imageAdded', { defaultValue: 'Image added' }),
        message: t('postComposer.imageAddedMsg', { defaultValue: 'Image attached to your post' }),
        color: 'green',
        autoClose: 2000,
      });
    };
    reader.onerror = () => {
      notifications.show({
        title: t('postComposer.fileReadError', { defaultValue: 'File read error' }),
        message: t('postComposer.fileReadErrorMsg', { defaultValue: 'Could not read the image file. Please try again.' }),
        color: 'red',
      });
    };
    reader.readAsDataURL(file);
  };

  // Handle multiple image files
  const handleMultipleImages = async (files: File[] | null | undefined): Promise<void> => {
    if (!files || files.length === 0) return;

    const maxSize = 10 * 1024 * 1024;
    const validFiles: File[] = [];
    const oversizedFiles: string[] = [];

    for (const file of files) {
      if (file.size > maxSize) {
        oversizedFiles.push(file.name);
      } else {
        validFiles.push(file);
      }
    }

    if (oversizedFiles.length > 0) {
      notifications.show({
        title: 'Some files too large',
        message: `Skipped ${oversizedFiles.length} file(s) over 10MB limit`,
        color: 'yellow',
      });
    }

    if (validFiles.length === 0) return;

    if (postDataRef.current.video) {
      notifications.show({
        title: t('postComposer.imageReplacesVideo', { defaultValue: 'Images replace video' }),
        message: t('postComposer.imageReplacesVideoMsg', { defaultValue: 'Adding images will remove your attached video.' }),
        color: 'orange',
        autoClose: 3000,
      });
      if (postDataRef.current.video.startsWith('blob:')) {
        URL.revokeObjectURL(postDataRef.current.video);
      }
    }

    const newImages: string[] = [];
    const newImageFiles: File[] = [];

    for (const file of validFiles) {
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e: ProgressEvent<FileReader>) => resolve(e.target?.result as string);
          reader.onerror = () => reject(new Error('Failed to read file'));
          reader.readAsDataURL(file);
        });
        newImages.push(dataUrl);
        newImageFiles.push(file);
      } catch (err) {
        console.error('Failed to read image:', file.name, err);
      }
    }

    if (newImages.length > 0) {
      setPostData(prev => ({
        ...prev,
        images: [...prev.images, ...newImages],
        imageFiles: [...prev.imageFiles, ...newImageFiles],
        video: null,
        videoFile: null,
        isReel: false,
      }));

      notifications.show({
        title: t('postComposer.imagesAdded', { defaultValue: 'Images added' }),
        message: `${newImages.length} image${newImages.length > 1 ? 's' : ''} attached to your post`,
        color: 'green',
        autoClose: 2000,
      });
    }
  };

  // Handle file input change
  const handleFileInputChange = (files: File | File[] | null | undefined): void => {
    if (!files) return;
    const fileArray = Array.isArray(files) ? files : [files];
    const imageFiles = fileArray.filter(f => f?.type?.startsWith('image/'));
    const videoFile = fileArray.find(f => f?.type?.startsWith('video/'));

    if (videoFile) {
      handleMobileImageSelect(videoFile);
      return;
    }

    if (imageFiles.length > 0) {
      handleMultipleImages(imageFiles);
    }
  };

  // Edit/crop existing image
  const handleEditImage = (index: number): void => {
    const imageSrc = postData.images[index];
    const imageFile = postData.imageFiles[index];
    setEditingImageIndex(index);
    setImageToCrop(imageSrc);
    setPendingFile(imageFile);
    setCropperOpened(true);
  };

  // Handle crop completion
  const handleCropComplete = ({ dataUrl, blob }: CropResult): void => {
    // pendingFile is always set here: the cropper is only opened via handleEditImage
    let fileToUse = pendingFile as File;

    if (blob) {
      fileToUse = new File([blob], pendingFile?.name || 'cropped-image.jpg', {
        type: 'image/jpeg',
      });
    }

    if (editingImageIndex !== null) {
      setPostData(prev => {
        const newImages = [...prev.images];
        const newImageFiles = [...prev.imageFiles];
        newImages[editingImageIndex] = dataUrl;
        newImageFiles[editingImageIndex] = fileToUse;
        return { ...prev, images: newImages, imageFiles: newImageFiles };
      });

      notifications.show({
        title: t('postComposer.imageCropped', { defaultValue: 'Image cropped' }),
        message: t('postComposer.imageCroppedMsg', { defaultValue: 'Image has been updated' }),
        color: 'green',
        autoClose: 2000,
      });
    } else {
      setPostData(prev => ({
        ...prev,
        images: [...prev.images, dataUrl],
        imageFiles: [...prev.imageFiles, fileToUse],
      }));

      notifications.show({
        title: t('postComposer.imageAdded', { defaultValue: 'Image added' }),
        message: t('postComposer.imageAddedMsg', { defaultValue: 'Image attached to your post' }),
        color: 'green',
        autoClose: 2000,
      });
    }

    setImageToCrop(null);
    setPendingFile(null);
    setEditingImageIndex(null);
  };

  // Stock photo selection
  const handleStockPhotoSelect = ({ file, previewUrl }: StockPhotoSelection): void => {
    if (postData.images.length >= 10) {
      notifications.show({
        title: t('postComposer.maxImagesTitle', { defaultValue: 'Maximum images reached' }),
        message: t('postComposer.maxImagesMsg', { defaultValue: 'You can only attach up to 10 images' }),
        color: 'orange',
      });
      return;
    }

    setPostData(prev => ({
      ...prev,
      images: [...prev.images, previewUrl],
      imageFiles: [...prev.imageFiles, file],
    }));
  };

  // Remove image
  const handleRemoveImage = (index: number): void => {
    const imageToRemove = postData.images[index];
    if (imageToRemove?.startsWith('blob:')) {
      URL.revokeObjectURL(imageToRemove);
    }
    setPostData(prev => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
      imageFiles: prev.imageFiles.filter((_, i) => i !== index),
    }));
  };

  // Remove video
  const handleRemoveVideo = (): void => {
    if (postData.video?.startsWith('blob:')) {
      URL.revokeObjectURL(postData.video);
    }
    setPostData(prev => ({
      ...prev,
      video: null,
      videoFile: null,
      videoDuration: null,
      isReel: false,
    }));
  };

  // Drag and drop handlers
  const handleDragOver = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      const fileArray = Array.from(files);
      const imageFiles = fileArray.filter(f => f.type?.startsWith('image/'));
      const videoFile = fileArray.find(f => f.type?.startsWith('video/'));

      if (videoFile) {
        handleMobileImageSelect(videoFile);
        return;
      }

      if (imageFiles.length > 0) {
        handleMultipleImages(imageFiles);
      } else {
        notifications.show({
          title: t('postComposer.invalidFileType', { defaultValue: 'Invalid file' }),
          message: t('postComposer.invalidFileTypeMsg', { defaultValue: 'Please select image or video files' }),
          color: 'red',
        });
      }
    }
  };

  // Image reordering
  const handleImageDragStart = (e: DragEvent, index: number): void => {
    setDraggedImageIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index.toString());
  };

  const handleImageDragOver = (e: DragEvent): void => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleImageDrop = (e: DragEvent, targetIndex: number): void => {
    e.preventDefault();
    e.stopPropagation();

    if (draggedImageIndex === null || draggedImageIndex === targetIndex) {
      setDraggedImageIndex(null);
      return;
    }

    setPostData(prev => {
      const newImages = [...prev.images];
      const newImageFiles = [...prev.imageFiles];

      const [draggedImage] = newImages.splice(draggedImageIndex, 1);
      const [draggedFile] = newImageFiles.splice(draggedImageIndex, 1);

      newImages.splice(targetIndex, 0, draggedImage);
      newImageFiles.splice(targetIndex, 0, draggedFile);

      return { ...prev, images: newImages, imageFiles: newImageFiles };
    });

    setDraggedImageIndex(null);
  };

  const handleImageDragEnd = (): void => {
    setDraggedImageIndex(null);
  };

  // Compress oversized images for Bluesky
  const handleCompressImages = async (oversizedFiles: File[], maxSize: number): Promise<void> => {
    if (!oversizedFiles.length) return;

    setCompressingImages(true);
    try {
      const compressedResults = await compressImages(oversizedFiles, maxSize);

      const newImages = [...postData.images];
      const newImageFiles = [...postData.imageFiles];

      oversizedFiles.forEach((oversizedFile, i) => {
        const originalIndex = postData.imageFiles.findIndex(f => f === oversizedFile);
        if (originalIndex !== -1) {
          newImages[originalIndex] = compressedResults[i].dataUrl;
          newImageFiles[originalIndex] = compressedResults[i].file;
        }
      });

      setPostData(prev => ({
        ...prev,
        images: newImages,
        imageFiles: newImageFiles,
      }));

      const totalOriginal = compressedResults.reduce((sum, r) => sum + r.originalSize, 0);
      const totalCompressed = compressedResults.reduce((sum, r) => sum + r.compressedSize, 0);
      const savedKB = Math.round((totalOriginal - totalCompressed) / 1024);

      notifications.show({
        title: t('postCreator.imagesCompressed', { defaultValue: 'Images compressed' }),
        message: t('postCreator.imagesCompressedMsg', {
          defaultValue: 'Saved {{savedKB}}KB - images now ready for Bluesky',
          savedKB,
        }),
        color: 'green',
      });
    } catch (error) {
      console.error('Failed to compress images:', error);
      notifications.show({
        title: t('postCreator.compressionFailed', { defaultValue: 'Compression failed' }),
        message: (error as Error).message || t('postCreator.compressionFailedMsg', { defaultValue: 'Could not compress images' }),
        color: 'red',
      });
    } finally {
      setCompressingImages(false);
    }
  };

  return {
    // State
    cropperOpened,
    setCropperOpened,
    imageToCrop,
    pendingFile,
    editingImageIndex,
    stockPhotoOpened,
    setStockPhotoOpened,
    isDragging,
    draggedImageIndex,
    compressingImages,
    mobileFileInputRef,

    // Handlers
    handleMobileImageSelect,
    handleMultipleImages,
    handleFileInputChange,
    handleEditImage,
    handleCropComplete,
    handleStockPhotoSelect,
    handleRemoveImage,
    handleRemoveVideo,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleImageDragStart,
    handleImageDragOver,
    handleImageDrop,
    handleImageDragEnd,
    handleCompressImages,
  };
}
