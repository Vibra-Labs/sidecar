import React from 'react';
import { Modal } from '@mantine/core';
import type { ModalProps } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';

export interface ResponsiveModalProps extends ModalProps {
  /** Enable fullscreen on mobile (default: true) */
  fullScreenOnMobile?: boolean;
  /** Breakpoint in px for mobile detection (default: 768) */
  breakpoint?: number;
}

/**
 * ResponsiveModal - A wrapper around Mantine Modal that automatically
 * goes fullscreen on mobile devices for better UX
 */
const ResponsiveModal = ({
  children,
  fullScreenOnMobile = true,
  breakpoint = 768,
  fullScreen: fullScreenProp,
  ...modalProps
}: ResponsiveModalProps): JSX.Element => {
  const isMobile = useMediaQuery(`(max-width: ${breakpoint}px)`);

  // Determine if modal should be fullscreen
  // Use explicit prop if provided, otherwise use mobile detection
  const shouldBeFullScreen = fullScreenProp !== undefined
    ? fullScreenProp
    : (fullScreenOnMobile && isMobile);

  return (
    <Modal
      {...modalProps}
      fullScreen={shouldBeFullScreen}
      transitionProps={{
        transition: isMobile ? 'slide-up' : 'fade',
        duration: 200,
      }}
    >
      {children}
    </Modal>
  );
};

export default ResponsiveModal;
