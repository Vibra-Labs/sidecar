const ENV = process.env;

const load = (env = {}) => {
  jest.resetModules();
  jest.doMock('../../firebase', () => ({ db: {}, auth: {} }));
  process.env = { ...ENV, REACT_APP_USE_EMULATORS: 'false', ...env };
  return {
    api: require('../../services/api'),
    instagram: require('../../services/instagramApi'),
  };
};

afterEach(() => {
  process.env = ENV;
  sessionStorage.clear();
});

describe('API and OAuth URLs', () => {
  it('uses the hosting rewrite by default', () => {
    const { api } = load();
    expect(api.getApiBaseUrl()).toBe('/api');
    expect(api.getAbsoluteApiUrl('/mastodon/callback')).toBe(`${window.location.origin}/api/mastodon/callback`);
  });

  it('uses the configured project in the emulator', () => {
    const { api } = load({ REACT_APP_USE_EMULATORS: 'true', REACT_APP_FIREBASE_PROJECT_ID: 'demo-app' });
    expect(api.getAbsoluteApiUrl('/mastodon/callback'))
      .toBe('http://localhost:5001/demo-app/us-central1/api/mastodon/callback');
  });

  it('can point at a deployed API', () => {
    const { api } = load({ REACT_APP_API_URL: 'https://example.com/api' });
    expect(api.getAbsoluteApiUrl('/mastodon/callback')).toBe('https://example.com/api/mastodon/callback');
  });

  it('sends Instagram back to the current site', () => {
    const { instagram } = load({ REACT_APP_INSTAGRAM_APP_ID: '123' });
    const url = new URL(instagram.instagramApiService.startAuth().authorizationUrl);
    expect(url.searchParams.get('client_id')).toBe('123');
    expect(url.searchParams.get('redirect_uri')).toBe(`${window.location.origin}/auth/instagram/callback`);
  });

  it('fails clearly when the Instagram app ID is missing', () => {
    const { instagram } = load({ REACT_APP_INSTAGRAM_APP_ID: '' });
    expect(() => instagram.instagramApiService.startAuth()).toThrow('REACT_APP_INSTAGRAM_APP_ID');
  });
});
