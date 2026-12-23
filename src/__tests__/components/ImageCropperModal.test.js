import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import ImageCropperModal from '../../components/ImageCropperModal';

// CRA's resetMocks wipes the global jest.fn() context mocks, so use plain functions here.
jest.mock('../../contexts/ThemeContext', () => ({ useTheme: () => ({ colorScheme: 'dark' }) }));
jest.mock('../../theme/colors', () => ({
  getThemeColors: () => ({ background: { modal: '#000', card: '#111' }, border: { primary: '#333' } }),
  colors: { primary: { 600: '#6d28d9' } },
}));

// react-image-crop needs real layout; the stub reports one completed crop (in display pixels).
jest.mock('react-image-crop', () => {
  const React = require('react');
  const MockReactCrop = ({ children, onComplete }) => {
    React.useEffect(() => {
      onComplete({ unit: 'px', x: 50, y: 50, width: 100, height: 80 });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <div>{children}</div>;
  };
  return { __esModule: true, default: MockReactCrop };
});

const IMAGE_SRC = 'data:image/jpeg;base64,original';

function renderCropper(props = {}) {
  const onClose = jest.fn();
  const onCropComplete = jest.fn();
  render(
    <MantineProvider>
      <ImageCropperModal opened imageSrc={IMAGE_SRC} onClose={onClose} onCropComplete={onCropComplete} {...props} />
    </MantineProvider>
  );
  return { onClose, onCropComplete };
}

// jsdom images have no size; give the preview a 400x300 display size for a 1600x1200 file.
function loadPreviewImage() {
  const img = screen.getByAltText('Crop preview');
  Object.defineProperties(img, {
    width: { value: 400, configurable: true },
    height: { value: 300, configurable: true },
    naturalWidth: { value: 1600, configurable: true },
    naturalHeight: { value: 1200, configurable: true },
  });
  fireEvent.load(img);
  return img;
}

describe('ImageCropperModal', () => {
  let drawImage;
  let canvases;

  beforeEach(() => {
    drawImage = jest.fn();
    canvases = [];
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation((tagName, options) => {
      const el = originalCreateElement(tagName, options);
      if (tagName === 'canvas') {
        el.getContext = () => ({ drawImage });
        el.toDataURL = () => 'data:image/jpeg;base64,cropped';
        el.toBlob = (cb) => cb(new Blob(['cropped'], { type: 'image/jpeg' }));
        canvases.push(el);
      }
      return el;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('Apply crops at full resolution (display crop scaled to the natural image size)', async () => {
    const { onClose, onCropComplete } = renderCropper();
    const img = loadPreviewImage();

    fireEvent.click(screen.getByText('imageCropper.apply'));

    await waitFor(() => expect(onCropComplete).toHaveBeenCalled());
    // 4x scale: x/y 50 → 200, 100x80 → 400x320
    expect(drawImage).toHaveBeenCalledWith(img, 200, 200, 400, 320, 0, 0, 400, 320);
    expect(canvases[0].width).toBe(400);
    expect(canvases[0].height).toBe(320);
    expect(onCropComplete).toHaveBeenCalledWith({
      dataUrl: 'data:image/jpeg;base64,cropped',
      blob: expect.any(Blob),
      crop: expect.objectContaining({ x: 50, y: 50, width: 100, height: 80 }),
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('Apply before the image has loaded returns the original image (no blob)', async () => {
    const { onCropComplete } = renderCropper();

    fireEvent.click(screen.getByText('imageCropper.apply'));

    await waitFor(() => expect(onCropComplete).toHaveBeenCalledWith(
      expect.objectContaining({ dataUrl: IMAGE_SRC, blob: null })
    ));
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('Use Original passes the source image through and signals no crop', () => {
    const { onClose, onCropComplete } = renderCropper();
    loadPreviewImage();

    fireEvent.click(screen.getByText('imageCropper.useOriginal'));

    expect(onCropComplete).toHaveBeenCalledWith({ dataUrl: IMAGE_SRC, blob: null, crop: null });
    expect(onClose).toHaveBeenCalled();
  });

  it('Cancel closes without changing the image', () => {
    const { onClose, onCropComplete } = renderCropper();
    loadPreviewImage();

    fireEvent.click(screen.getByText('common.cancel'));

    expect(onClose).toHaveBeenCalled();
    expect(onCropComplete).not.toHaveBeenCalled();
  });

  it('hides the aspect ratio picker when the aspect ratio is locked', () => {
    renderCropper({ aspectRatioLock: 'square' });
    expect(screen.queryByText('Portrait')).not.toBeInTheDocument();
  });
});
