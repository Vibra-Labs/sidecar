import { useCallback, useEffect, useRef, useState } from 'react';

export interface SectionState<T> {
  data: T | null;
  /** True until the first result (success or failure) for the current key arrives. */
  loading: boolean;
  /** True while re-fetching with stale data on screen. */
  refreshing: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

/**
 * Loads one independent piece of the Home screen. Keeps stale data on screen while
 * re-fetching, and ignores out-of-order responses. Pass `null` as fetcher to stay idle.
 */
export function useSection<T>(
  label: string,
  fetcher: (() => Promise<T>) | null,
  key: string
): SectionState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(fetcher !== null);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef<number>(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const run = useCallback(async (): Promise<void> => {
    const current = fetcherRef.current;
    if (!current) return;
    const id = ++requestId.current;
    setRefreshing(true);
    try {
      const result = await current();
      if (id !== requestId.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (id !== requestId.current) return;
      console.error(`[Home] Failed to load ${label}:`, err);
      setError(err instanceof Error ? err.message : `Failed to load ${label}`);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [label]);

  useEffect(() => {
    if (!fetcherRef.current) {
      setData(null);
      setLoading(false);
      return;
    }
    run();
  }, [key, run]);

  const reload = useCallback(async (): Promise<void> => {
    if (data === null) setLoading(true);
    setError(null);
    await run();
  }, [run, data]);

  return { data, loading, refreshing, error, reload };
}
