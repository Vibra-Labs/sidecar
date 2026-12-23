import { getToken, AppCheck, AppCheckTokenResult } from 'firebase/app-check';

export const APP_CHECK_HEADER = 'X-Firebase-AppCheck';
const TOKEN_TIMEOUT_MS = 3000;

type FetchFn = typeof fetch;
type GetTokenFn = (appCheck: AppCheck, forceRefresh: boolean) => Promise<AppCheckTokenResult>;
type WrappedFetch = FetchFn & { __appCheckWrapped?: boolean };

/** The parts of `window` the wrapper needs, so tests can pass a stand-in. */
export interface FetchTarget {
  fetch: WrappedFetch;
  location?: { origin: string };
}

// True when `url` points at our API (same origin + path under the API base).
export function isApiRequest(url: string, apiBase: string, origin: string): boolean {
  try {
    const target = new URL(url, origin);
    const base = new URL(apiBase, origin);
    const basePath = base.pathname.replace(/\/+$/, '');
    return target.origin === base.origin
      && (target.pathname === basePath || target.pathname.startsWith(`${basePath}/`));
  } catch (error) {
    console.error('App Check: could not parse request URL:', error);
    return false;
  }
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input?.url || '';
}

async function fetchToken(appCheck: AppCheck, getTokenFn: GetTokenFn): Promise<string | null> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timeoutId = setTimeout(() => resolve(null), TOKEN_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([getTokenFn(appCheck, false), timeout]);
    return result?.token || null;
  } catch (error) {
    // Monitor-mode rollout: never block the request because App Check failed
    console.error('App Check: failed to get token:', error);
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Wrap window.fetch once so every request to our API carries an App Check
 * token. Requests to other hosts are untouched; if no token can be obtained
 * the request is sent without one.
 */
export function installAppCheckFetch(
  appCheck: AppCheck | null | undefined,
  apiBase: string,
  { target = window as FetchTarget, getTokenFn = getToken as GetTokenFn }: { target?: FetchTarget; getTokenFn?: GetTokenFn } = {}
): void {
  if (!appCheck || !target?.fetch || target.fetch.__appCheckWrapped) {
    return;
  }
  const originalFetch: FetchFn = target.fetch.bind(target);
  const origin = target.location?.origin || 'http://localhost';

  const wrappedFetch: WrappedFetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    if (!isApiRequest(getRequestUrl(input), apiBase, origin)) {
      return originalFetch(input, init);
    }
    const token = await fetchToken(appCheck, getTokenFn);
    if (!token) {
      return originalFetch(input, init);
    }
    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    headers.set(APP_CHECK_HEADER, token);
    return originalFetch(input, { ...init, headers });
  };
  wrappedFetch.__appCheckWrapped = true;
  target.fetch = wrappedFetch;
}
