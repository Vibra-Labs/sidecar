import { installAppCheckFetch, isApiRequest, APP_CHECK_HEADER } from '../../services/appCheckFetch';

const ORIGIN = 'https://sidecar.bz';

function createTarget() {
  const fetch = jest.fn().mockResolvedValue({ ok: true });
  return { target: { fetch, location: { origin: ORIGIN } }, originalFetch: fetch };
}

describe('isApiRequest', () => {
  it('matches relative /api URLs on the same origin', () => {
    expect(isApiRequest('/api/posts', '/api', ORIGIN)).toBe(true);
    expect(isApiRequest('/api', '/api', ORIGIN)).toBe(true);
    expect(isApiRequest(`${ORIGIN}/api/posts?x=1`, '/api', ORIGIN)).toBe(true);
  });

  it('matches an absolute API base', () => {
    const base = 'http://localhost:5001/your-project-id/us-central1/api';
    expect(isApiRequest(`${base}/posts`, base, 'http://localhost:3000')).toBe(true);
    expect(isApiRequest('http://localhost:3000/api/posts', base, 'http://localhost:3000')).toBe(false);
  });

  it('does not match other hosts or look-alike paths', () => {
    expect(isApiRequest('https://api.unsplash.com/photos', '/api', ORIGIN)).toBe(false);
    expect(isApiRequest('/apiary', '/api', ORIGIN)).toBe(false);
    expect(isApiRequest('https://evil.example/api/posts', '/api', ORIGIN)).toBe(false);
  });
});

describe('installAppCheckFetch', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    console.error.mockRestore();
  });

  it('adds the App Check header to API requests and keeps existing headers', async () => {
    const { target, originalFetch } = createTarget();
    const getTokenFn = jest.fn().mockResolvedValue({ token: 'tok-123' });
    installAppCheckFetch({}, '/api', { target, getTokenFn });

    await target.fetch('/api/posts', { method: 'POST', headers: { Authorization: 'Bearer abc' } });

    const [url, init] = originalFetch.mock.calls[0];
    expect(url).toBe('/api/posts');
    expect(init.method).toBe('POST');
    expect(init.headers.get(APP_CHECK_HEADER)).toBe('tok-123');
    expect(init.headers.get('Authorization')).toBe('Bearer abc');
  });

  it('leaves non-API requests untouched and does not fetch a token', async () => {
    const { target, originalFetch } = createTarget();
    const getTokenFn = jest.fn();
    installAppCheckFetch({}, '/api', { target, getTokenFn });

    const init = { headers: { 'Accept-Version': 'v1' } };
    await target.fetch('https://api.unsplash.com/photos', init);

    expect(getTokenFn).not.toHaveBeenCalled();
    expect(originalFetch).toHaveBeenCalledWith('https://api.unsplash.com/photos', init);
  });

  it('sends the request without a token when getting one fails', async () => {
    const { target, originalFetch } = createTarget();
    const getTokenFn = jest.fn().mockRejectedValue(new Error('recaptcha blocked'));
    installAppCheckFetch({}, '/api', { target, getTokenFn });

    const init = { headers: { Authorization: 'Bearer abc' } };
    await target.fetch('/api/posts', init);

    expect(originalFetch).toHaveBeenCalledWith('/api/posts', init);
    expect(console.error).toHaveBeenCalled();
  });

  it('does nothing without an App Check instance', () => {
    const { target, originalFetch } = createTarget();
    installAppCheckFetch(null, '/api', { target });
    expect(target.fetch).toBe(originalFetch);
  });

  it('only wraps once', () => {
    const { target } = createTarget();
    installAppCheckFetch({}, '/api', { target, getTokenFn: jest.fn() });
    const wrapped = target.fetch;
    installAppCheckFetch({}, '/api', { target, getTokenFn: jest.fn() });
    expect(target.fetch).toBe(wrapped);
  });
});
