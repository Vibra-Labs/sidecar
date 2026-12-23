import * as React from 'react';

import { ErrorState } from '../ui/ErrorState';
import { ShimmerSkeleton } from '../ui/Skeleton';
import type { SectionState } from './useSection';

interface SectionBodyProps<T> {
  state: SectionState<T>;
  skeletonHeight: number;
  errorMessage: string;
  children: (data: T) => React.ReactNode;
}

/** Renders a section's skeleton while loading, its own ErrorState on failure, else its content. */
export function SectionBody<T>({ state, skeletonHeight, errorMessage, children }: SectionBodyProps<T>) {
  if (state.data === null) {
    if (state.loading) return <ShimmerSkeleton height={skeletonHeight} borderRadius={20} />;
    if (state.error) return <ErrorState message={errorMessage} onRetry={() => void state.reload()} />;
    return null;
  }
  return <>{children(state.data)}</>;
}
