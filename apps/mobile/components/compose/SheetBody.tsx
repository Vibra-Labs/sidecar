import * as React from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useKeyboardHeight } from './useKeyboardHeight';

const HANDLE_HEIGHT = 24;

export type SheetSnap = 0.5 | 0.9;

interface SheetBodyProps {
  /** Snap point the sheet is opened at (the host sheet only ever uses this one) */
  snap: SheetSnap;
  /** Visible height of the host screen (root onLayout); sheets are clipped to it */
  maxHeight: number;
  children: React.ReactNode;
}

/**
 * Scrollable content area sized to the part of the BottomSheet that is actually visible.
 * BottomSheet itself is screen-height tall, so un-sized children would run off-screen.
 */
export function SheetBody({ snap, maxHeight, children }: SheetBodyProps) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const visible: number = Math.min(windowHeight * snap, maxHeight > 0 ? maxHeight : windowHeight);
  const height: number = visible - HANDLE_HEIGHT - insets.bottom;

  return (
    <View style={{ height }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 + keyboardHeight }}
      >
        {children}
      </ScrollView>
    </View>
  );
}
