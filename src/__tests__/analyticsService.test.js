// Real analytics service (setupTests mocks it globally).
jest.unmock('../services/analyticsService');

jest.mock('../services/activityTracking', () => ({
  __esModule: true,
  default: { trackActivity: jest.fn(), flushActivities: jest.fn(), clearActivities: jest.fn() },
}));

const GA_ID = 'G-XXXXXXXXXX';
const mockGtag = jest.fn();
global.window = global.window || {};
Object.assign(global.window, {
  gtag: mockGtag,
  location: { href: 'http://localhost:3000', pathname: '/' },
  sessionStorage: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
});

// eslint-disable-next-line import/first
import analyticsService from '../services/analyticsService';

const gaEvents = () => mockGtag.mock.calls.filter(([type]) => type === 'event');

describe('AnalyticsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.gtag = mockGtag;
    analyticsService.hasConsented = true;
    analyticsService.anonymousId = null;
    analyticsService.trackAmplitude = jest.fn();
  });

  describe('consent', () => {
    test('nothing is sent to GA before the visitor consents', () => {
      analyticsService.setConsent(false);
      mockGtag.mockClear();

      analyticsService.trackPageView('Test Page');
      analyticsService.trackLogin('google', 'user-123');
      analyticsService.trackLandingEvent('click', {});

      expect(mockGtag).not.toHaveBeenCalled();
    });

    test('granting consent enables analytics storage but never ad storage', () => {
      analyticsService.anonymousId = 'anon-1';
      analyticsService.setConsent(true);

      expect(mockGtag).toHaveBeenCalledWith('consent', 'update', {
        analytics_storage: 'granted',
        ad_storage: 'denied',
      });
      expect(mockGtag).toHaveBeenCalledWith('config', GA_ID, { client_id: 'anon-1' });
    });

    test('does not throw or track when gtag is missing (ad blockers)', () => {
      delete window.gtag;
      expect(() => analyticsService.trackBeginCheckout('monthly', 15)).not.toThrow();
      expect(mockGtag).not.toHaveBeenCalled();
    });
  });

  describe('identity', () => {
    test('reuses the anonymous id stored for this session', () => {
      window.sessionStorage.getItem.mockReturnValue('anon_123_existing');
      analyticsService.initializeAnonymousTracking();
      expect(analyticsService.anonymousId).toBe('anon_123_existing');
    });

    test('signing in replaces the anonymous id with the user id', () => {
      analyticsService.anonymousId = 'anon_123';
      analyticsService.trackLandingEvent('page_view', {});
      expect(gaEvents()[0][2].custom_parameters.user_type).toBe('anonymous');

      analyticsService.setUserId('user-123');

      expect(mockGtag).toHaveBeenCalledWith('config', GA_ID, { user_id: 'user-123', client_id: undefined });
      expect(window.sessionStorage.removeItem).toHaveBeenCalledWith('analytics_anonymous_id');
      analyticsService.trackLandingEvent('post_auth_action', {});
      expect(gaEvents().pop()[2].custom_parameters.user_type).toBe('authenticated');
    });

    test('setUserId(null) keeps the anonymous id', () => {
      analyticsService.anonymousId = 'anon_123';
      analyticsService.setUserId(null);
      expect(analyticsService.anonymousId).toBe('anon_123');
      expect(window.sessionStorage.removeItem).not.toHaveBeenCalled();
    });

    test('logout clears the GA user id', () => {
      analyticsService.trackLogout();
      expect(mockGtag).toHaveBeenCalledWith('config', GA_ID, { user_id: null });
    });
  });

  describe('data hygiene', () => {
    test('ignores unknown subscription actions', () => {
      analyticsService.trackSubscription('invalid_action', 'premium');
      expect(mockGtag).not.toHaveBeenCalled();
    });

    test('truncates error messages sent to GA to 150 chars', () => {
      const longMessage = 'A'.repeat(200);
      analyticsService.trackError('test_error', longMessage);
      const [, , payload] = gaEvents().find(([, name]) => name === 'exception');
      expect(payload.custom_parameters.error_message).toBe(longMessage.substring(0, 150));
    });
  });

  describe('conversion events (ads attribution and revenue)', () => {
    test('signup fires the Google Ads conversion and GA4 sign_up', () => {
      analyticsService.trackGoogleAdsSignup('google');
      expect(mockGtag).toHaveBeenCalledWith('event', 'New_User_Sign_Up');
      expect(mockGtag).toHaveBeenCalledWith('event', 'sign_up', { method: 'google' });
    });

    test('begin_checkout reports the plan and its price', () => {
      analyticsService.trackBeginCheckout('monthly', 15);
      expect(mockGtag).toHaveBeenCalledWith('event', 'begin_checkout', {
        currency: 'USD',
        value: 15,
        items: [{ item_id: 'monthly', item_name: 'Sidecar monthly' }],
      });
    });

    test('purchase fires the Ads conversion and GA4 purchase with revenue', () => {
      analyticsService.trackGoogleAdsPurchase('yearly', 100);
      expect(mockGtag).toHaveBeenCalledWith('event', 'Purchase_Yearly', { value: 100, currency: 'USD' });
      expect(mockGtag).toHaveBeenCalledWith('event', 'purchase', {
        currency: 'USD',
        value: 100,
        items: [{ item_id: 'yearly', item_name: 'Sidecar yearly' }],
      });
    });

    test('paywall hits name the limit that was reached', () => {
      analyticsService.trackPaywallHit('scheduledPosts');
      expect(analyticsService.trackAmplitude).toHaveBeenCalledWith('Paywall Hit', { limit: 'scheduledPosts' });
      expect(mockGtag).toHaveBeenCalledWith('event', 'paywall_hit', { limit: 'scheduledPosts' });
    });

    test('signup started records the method', () => {
      analyticsService.trackSignupStarted('email');
      expect(analyticsService.trackAmplitude).toHaveBeenCalledWith('Signup Started', { method: 'email' });
      expect(mockGtag).toHaveBeenCalledWith('event', 'signup_started', { method: 'email' });
    });

    test.each([
      ['trackUpgradePageView', 'upgrade_page_view'],
      ['trackCheckoutCancelled', 'checkout_cancelled'],
      ['trackFirstPostCreated', 'first_post_created'],
    ])('%s fires GA4 %s', (method, eventName) => {
      analyticsService[method]();
      expect(mockGtag).toHaveBeenCalledWith('event', eventName, expect.any(Object));
    });
  });
});
