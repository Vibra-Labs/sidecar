import React, { useState, useRef, useCallback } from 'react';
import ReactCrop from 'react-image-crop';
import type { Crop, PixelCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import {
  Modal,
  Button,
  Group,
  Stack,
  Text,
  Slider,
  Box,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconCrop, IconCheck, IconX, IconAspectRatio } from '@tabler/icons-react';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeColors, colors } from '../theme/colors';
import { useTranslation } from 'react-i18next';

const PRIMARY_COLOR = colors?.primary?.[600] || '#6d28d9'; // Purple theme color with fallback

interface AspectRatioOption {
  label: string;
  /** Width / height; 'original' uses the image's own ratio, undefined means free crop */
  value: number | 'original' | undefined;
  tooltip: string;
}

export type AspectRatioKey = 'original' | 'free' | 'square' | 'portrait' | 'landscape';

const ASPECT_RATIOS: Record<AspectRatioKey, AspectRatioOption> = {
  original: { label: 'Original', value: 'original', tooltip: 'Keep original image proportions' },
  free: { label: 'Free', value: undefined, tooltip: 'Crop to any shape you want' },
  square: { label: 'Square', value: 1, tooltip: 'Instagram, Threads, Facebook posts (1:1)' },
  portrait: { label: 'Portrait', value: 4 / 5, tooltip: 'Instagram Reels, TikTok, Stories (4:5)' },
  landscape: { label: 'Wide', value: 16 / 9, tooltip: 'YouTube, Twitter/X, LinkedIn (16:9)' },
};

/** What onCropComplete receives; blob is null for "use original" (or when nothing was cropped). */
export interface ImageCropResult {
  dataUrl: string;
  blob: Blob | null;
  crop: PixelCrop | null;
}

export interface ImageCropperModalProps {
  opened: boolean;
  onClose: () => void;
  imageSrc: string | null;
  onCropComplete: (result: ImageCropResult) => void;
  /** Fixes the aspect ratio and hides the ratio picker */
  aspectRatioLock?: AspectRatioKey | null;
}

const ImageCropperModal = ({ opened, onClose, imageSrc, onCropComplete, aspectRatioLock = null }: ImageCropperModalProps): JSX.Element => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const { t } = useTranslation();
  const imgRef = useRef<HTMLImageElement | null>(null);
  // The modal is only opened with an image to crop
  const source = imageSrc as string;

  const [crop, setCrop] = useState<Crop>({
    unit: '%',
    width: 80,
    height: 80,
    x: 10,
    y: 10,
  });
  const [completedCrop, setCompletedCrop] = useState<PixelCrop | null>(null);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioKey>(aspectRatioLock || 'original');
  const [originalAspect, setOriginalAspect] = useState<number | null>(null);
  const [scale, setScale] = useState<number>(1);

  const onImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>): void => {
    imgRef.current = e.currentTarget;

    // Set initial centered crop
    const { width, height } = e.currentTarget;

    // Calculate and store original aspect ratio
    const imgOriginalAspect = width / height;
    setOriginalAspect(imgOriginalAspect);

    // For original mode, use the image's natural aspect ratio
    let aspect = ASPECT_RATIOS[aspectRatio]?.value;
    if (aspect === 'original') {
      aspect = imgOriginalAspect;
    }

    let cropWidth = 90;
    let cropHeight = 90;

    if (aspect) {
      // Calculate crop dimensions based on aspect ratio
      if (width / height > aspect) {
        // Image is wider than crop ratio
        cropHeight = 90;
        cropWidth = (90 * height * aspect) / width;
      } else {
        // Image is taller than crop ratio
        cropWidth = 90;
        cropHeight = (90 * width) / (height * aspect);
      }
    }

    setCrop({
      unit: '%',
      width: Math.min(cropWidth, 95),
      height: Math.min(cropHeight, 95),
      x: (100 - Math.min(cropWidth, 95)) / 2,
      y: (100 - Math.min(cropHeight, 95)) / 2,
    });
  }, [aspectRatio]);

  const handleAspectChange = (value: AspectRatioKey): void => {
    setAspectRatio(value);

    if (!imgRef.current) return;

    const { width, height } = imgRef.current;
    let aspect = ASPECT_RATIOS[value]?.value;

    // Handle original aspect ratio
    if (aspect === 'original') {
      aspect = originalAspect || (width / height);
    }

    if (!aspect) {
      // Free mode - keep current crop as is
      return;
    }

    // Calculate current crop area (in percentage terms)
    const currentArea = crop.width * crop.height;

    // For the new aspect ratio, calculate dimensions that preserve similar area
    // Using: width * height = area, and width/height = aspect (adjusted for image dimensions)
    const imgAspect = width / height;
    const adjustedAspect = aspect / imgAspect;

    // Solve for new dimensions: newWidth * newHeight = currentArea, newWidth = newHeight * adjustedAspect
    let newHeight = Math.sqrt(currentArea / adjustedAspect);
    let newWidth = newHeight * adjustedAspect;

    // Clamp to valid range (10-90%)
    newWidth = Math.min(90, Math.max(10, newWidth));
    newHeight = Math.min(90, Math.max(10, newHeight));

    // Center the crop
    setCrop({
      unit: '%',
      width: newWidth,
      height: newHeight,
      x: (100 - newWidth) / 2,
      y: (100 - newHeight) / 2,
    });
  };

  // Get the actual aspect ratio value for ReactCrop
  const getAspectValue = (): number | undefined => {
    const value = ASPECT_RATIOS[aspectRatio]?.value;
    if (value === 'original') {
      return originalAspect ?? undefined;
    }
    return value;
  };

  const getCroppedImg = useCallback((): string => {
    if (!imgRef.current || !completedCrop?.width || !completedCrop?.height) {
      // If no crop, return original image
      return source;
    }

    const image = imgRef.current;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return source;
    }

    // Calculate pixel crop dimensions
    const scaleX = image.naturalWidth / image.width;
    const scaleY = image.naturalHeight / image.height;

    const pixelCrop = {
      x: completedCrop.x * scaleX,
      y: completedCrop.y * scaleY,
      width: completedCrop.width * scaleX,
      height: completedCrop.height * scaleY,
    };

    // Set canvas dimensions to cropped area
    canvas.width = pixelCrop.width;
    canvas.height = pixelCrop.height;

    // Draw the cropped image
    ctx.drawImage(
      image,
      pixelCrop.x,
      pixelCrop.y,
      pixelCrop.width,
      pixelCrop.height,
      0,
      0,
      pixelCrop.width,
      pixelCrop.height
    );

    // Return as data URL
    return canvas.toDataURL('image/jpeg', 0.9);
  }, [completedCrop, source]);

  const getCroppedBlob = useCallback(async (): Promise<Blob | null> => {
    if (!imgRef.current || !completedCrop?.width || !completedCrop?.height) {
      // Return null to indicate no crop was made
      return null;
    }

    const image = imgRef.current;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return null;
    }

    const scaleX = image.naturalWidth / image.width;
    const scaleY = image.naturalHeight / image.height;

    const pixelCrop = {
      x: completedCrop.x * scaleX,
      y: completedCrop.y * scaleY,
      width: completedCrop.width * scaleX,
      height: completedCrop.height * scaleY,
    };

    canvas.width = pixelCrop.width;
    canvas.height = pixelCrop.height;

    ctx.drawImage(
      image,
      pixelCrop.x,
      pixelCrop.y,
      pixelCrop.width,
      pixelCrop.height,
      0,
      0,
      pixelCrop.width,
      pixelCrop.height
    );

    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (blob) => {
          resolve(blob);
        },
        'image/jpeg',
        0.9
      );
    });
  }, [completedCrop]);

  const handleApply = async (): Promise<void> => {
    const croppedDataUrl = getCroppedImg();
    const croppedBlob = await getCroppedBlob();

    onCropComplete({
      dataUrl: croppedDataUrl,
      blob: croppedBlob,
      crop: completedCrop,
    });
    onClose();
  };

  const handleCancel = (): void => {
    onClose();
  };

  const handleUseOriginal = (): void => {
    onCropComplete({
      dataUrl: source,
      blob: null, // Signal to use original file
      crop: null,
    });
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={handleCancel}
      title={
        <Group gap="xs">
          <IconCrop size={20} />
          <Text fw={600}>{t('imageCropper.title', { defaultValue: 'Crop Image' })}</Text>
        </Group>
      }
      size="lg"
      centered
    >
      <Stack gap="md">
        {/* Aspect Ratio Selector */}
        {!aspectRatioLock && (
          <Box>
            <Text size="sm" fw={500} mb="xs">
              {t('imageCropper.aspectRatio', { defaultValue: 'Aspect Ratio' })}
            </Text>
            <Group gap="xs" grow>
              {(Object.entries(ASPECT_RATIOS) as [AspectRatioKey, AspectRatioOption][]).map(([key, { label, tooltip }]) => (
                <Tooltip key={key} label={tooltip} position="bottom" withArrow>
                  <UnstyledButton
                    onClick={() => handleAspectChange(key)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '6px',
                      textAlign: 'center',
                      backgroundColor: aspectRatio === key ? PRIMARY_COLOR : themeColors.background.card,
                      border: `1px solid ${aspectRatio === key ? PRIMARY_COLOR : themeColors.border.primary}`,
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <Text size="sm" fw={500} c={aspectRatio === key ? 'white' : undefined}>{label}</Text>
                  </UnstyledButton>
                </Tooltip>
              ))}
            </Group>
          </Box>
        )}

        {/* Cropper */}
        <Box
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            maxHeight: '400px',
            overflow: 'hidden',
            backgroundColor: themeColors.background.card,
            borderRadius: '8px',
          }}
        >
          <ReactCrop
            crop={crop}
            onChange={(_: PixelCrop, percentCrop: Crop) => setCrop(percentCrop)}
            onComplete={(c: PixelCrop) => setCompletedCrop(c)}
            aspect={getAspectValue()}
            style={{ maxHeight: '400px' }}
          >
            <img
              src={source}
              alt="Crop preview"
              onLoad={onImageLoad}
              style={{
                maxHeight: '400px',
                maxWidth: '100%',
                transform: `scale(${scale})`,
              }}
              crossOrigin="anonymous"
            />
          </ReactCrop>
        </Box>

        {/* Zoom Slider */}
        <Box>
          <Text size="sm" fw={500} mb="xs">
            {t('imageCropper.zoom', { defaultValue: 'Zoom' })}
          </Text>
          <Slider
            value={scale}
            onChange={setScale}
            min={0.5}
            max={2}
            step={0.1}
            marks={[
              { value: 0.5, label: '0.5x' },
              { value: 1, label: '1x' },
              { value: 2, label: '2x' },
            ]}
          />
        </Box>

        {/* Action Buttons */}
        <Group justify="space-between" mt="md">
          <Button
            variant="subtle"
            color="gray"
            onClick={handleUseOriginal}
            leftSection={<IconAspectRatio size={16} />}
          >
            {t('imageCropper.useOriginal', { defaultValue: 'Use Original' })}
          </Button>
          <Group gap="sm">
            <Button
              variant="light"
              color="gray"
              onClick={handleCancel}
              leftSection={<IconX size={16} />}
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button
              onClick={handleApply}
              leftSection={<IconCheck size={16} />}
              style={{ backgroundColor: PRIMARY_COLOR }}
            >
              {t('imageCropper.apply', { defaultValue: 'Apply Crop' })}
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
};

export default ImageCropperModal;
