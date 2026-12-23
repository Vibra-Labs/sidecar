/**
 * Image compression utility for reducing file size
 * Uses canvas-based compression to reduce image quality/size
 */

export interface CompressedImage {
  file: File;
  dataUrl: string;
  originalSize: number;
  compressedSize: number;
}

/**
 * Compress an image file to fit under a maximum size
 * @param file - The image file to compress
 * @param maxSizeBytes - Maximum file size in bytes (default: 1MB for Bluesky)
 * @param initialQuality - Starting quality (0-1)
 */
export async function compressImage(
  file: File,
  maxSizeBytes: number = 1024 * 1024,
  initialQuality: number = 0.9
): Promise<CompressedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const img = new Image();

      img.onload = () => {
        const canvas = document.createElement('canvas');
        // Treated as always available, as before (a null context throws on drawImage)
        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

        // Start with original dimensions
        let width = img.width;
        let height = img.height;

        // If image is very large, scale it down first
        const maxDimension = 2048;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);

        // Try progressively lower quality until under size limit
        let quality = initialQuality;

        const tryCompress = (): void => {
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                reject(new Error('Failed to compress image'));
                return;
              }

              if (blob.size <= maxSizeBytes || quality <= 0.1) {
                // Success or reached minimum quality
                const compressedFile = new File([blob], file.name || 'compressed-image.jpg', {
                  type: 'image/jpeg',
                });

                // Create data URL for preview
                const dataReader = new FileReader();
                dataReader.onload = () => {
                  resolve({
                    file: compressedFile,
                    dataUrl: dataReader.result as string,
                    originalSize: file.size,
                    compressedSize: blob.size,
                  });
                };
                dataReader.readAsDataURL(blob);
              } else {
                // Try lower quality
                quality -= 0.1;
                tryCompress();
              }
            },
            'image/jpeg',
            quality
          );
        };

        tryCompress();
      };

      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = reader.result as string;
    };

    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compress multiple images
 * @param files - Array of image files to compress
 * @param maxSizeBytes - Maximum file size in bytes
 */
export async function compressImages(
  files: File[],
  maxSizeBytes: number = 1024 * 1024
): Promise<CompressedImage[]> {
  const results = await Promise.all(
    files.map(file => compressImage(file, maxSizeBytes))
  );
  return results;
}
