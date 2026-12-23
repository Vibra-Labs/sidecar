import activityTrackingService from './activityTracking';
import * as amplitude from '@amplitude/analytics-browser';

// Analytics service for tracking user behavior and events
// Supports Google Analytics and Amplitude
const GA_MEASUREMENT_ID = 'G-XXXXXXXXXX';

/** Loose event properties sent to Amplitude and GA. */
export type EventProperties = Record<string, unknown>;

type GtagFn = (command: string, target: string, params?: EventProperties) => void;
type ClarityFn = (command: string, key: string, value: string) => void;

declare global {
  interface Window {
    gtag?: GtagFn;
    clarity?: ClarityFn;
    amplitude?: typeof amplitude;
  }
}

/** Funnel step extras; `method`, `status` and `platform` also become Clarity tags. */
export interface FunnelMetadata {
  method?: string;
  status?: string;
  platform?: string;
  [field: string]: unknown;
}

/** Properties for trackEvent; category/label/value map onto GA fields. */
export interface TrackEventProperties {
  category?: string;
  label?: string;
  value?: number;
  [field: string]: unknown;
}

export type PlanType = 'monthly' | 'yearly' | 'annual' | string;

class AnalyticsService {
  isEnabled: boolean;
  isAmplitudeEnabled: boolean;
  hasConsented: boolean;
  anonymousId: string | null;
  currentUserId: string | null;
  amplitudeInstance: typeof amplitude | null;

  constructor() {
    this.isEnabled = typeof window !== 'undefined' && Boolean(window.gtag);
    this.isAmplitudeEnabled = false;
    this.hasConsented = false;
    this.anonymousId = null;
    this.currentUserId = null;
    this.amplitudeInstance = null;

    // Initialize Amplitude
    this.initializeAmplitude();

    if (this.isEnabled) {
      this.initializeAnonymousTracking();
    }
  }

  // Initialize Amplitude SDK
  initializeAmplitude(): void {
    if (typeof window === 'undefined') return;

    try {
      amplitude.init('your-amplitude-api-key', {
        autocapture: {
          elementInteractions: true,
          pageViews: true,
          sessions: true,
          formInteractions: true,
          fileDownloads: true
        }
      });
      this.amplitudeInstance = amplitude;
      this.isAmplitudeEnabled = true;

      // Expose on window for backward compatibility with direct calls
      window.amplitude = amplitude;

      console.log('[Analytics] Amplitude initialized successfully');
    } catch (error) {
      console.error('[Analytics] Failed to initialize Amplitude:', error);
      this.isAmplitudeEnabled = false;
    }
  }

  // Helper to track in Amplitude
  trackAmplitude(eventName: string, properties: EventProperties = {}): void {
    if (this.isAmplitudeEnabled && this.amplitudeInstance) {
      this.amplitudeInstance.track(eventName, properties);
    }
  }

  // Generate anonymous ID for pre-login tracking
  initializeAnonymousTracking(): void {
    if (typeof window === 'undefined') return;
    
    // Use existing anonymous ID from sessionStorage or generate new one
    this.anonymousId = sessionStorage.getItem('analytics_anonymous_id') || 
                      `anon_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    sessionStorage.setItem('analytics_anonymous_id', this.anonymousId);
    
    // Set anonymous ID as initial client ID
    if (this.hasConsented && window.gtag) {
      window.gtag('config', GA_MEASUREMENT_ID, {
        client_id: this.anonymousId
      });
    }
  }

  // Check if analytics is available and user has consented
  isAvailable(): boolean {
    return this.isEnabled && this.hasConsented && typeof window.gtag === 'function';
  }

  // Set user consent for analytics
  setConsent(hasConsented: boolean = true): void {
    this.hasConsented = hasConsented;
    
    if (this.isEnabled && window.gtag) {
      window.gtag('consent', 'update', {
        analytics_storage: hasConsented ? 'granted' : 'denied',
        ad_storage: 'denied' // We don't use ads
      });
      
      // Set anonymous client ID if user hasn't logged in yet
      if (hasConsented && this.anonymousId) {
        window.gtag('config', GA_MEASUREMENT_ID, {
          client_id: this.anonymousId
        });
      }
    }
  }

  // Track page views
  trackPageView(pageName: string, path: string = window.location.pathname): void {
    if (!this.isAvailable()) return;
    
    window.gtag?.('config', GA_MEASUREMENT_ID, {
      page_title: pageName,
      page_location: window.location.href,
      page_path: path,
    });
  }

  // Set user ID for better tracking across sessions and browsers
  setUserId(userId: string | null): void {
    this.currentUserId = userId;

    // Set user ID in Amplitude
    if (this.isAmplitudeEnabled && this.amplitudeInstance) {
      if (userId) {
        this.amplitudeInstance.setUserId(userId);
      } else {
        this.amplitudeInstance.reset(); // Clear user on logout
      }
    }

    if (!this.isAvailable()) return;

    // Clear anonymous tracking when real user logs in
    if (userId && this.anonymousId) {
      sessionStorage.removeItem('analytics_anonymous_id');
      this.anonymousId = null;
    }

    window.gtag?.('config', GA_MEASUREMENT_ID, {
      user_id: userId,
      // Clear client_id override when user logs in
      client_id: undefined
    });
  }

  // Track user login
  trackLogin(method: string = 'google', userId: string | null = null): void {
    // Set user ID if provided
    if (userId) {
      this.setUserId(userId);
    }

    // Track in Amplitude
    this.trackAmplitude('Login', { method });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'login', {
      method: method,
      event_category: 'authentication',
      event_label: 'user_login'
    });

    // Track in Clarity
    this.trackClarityTag('login_completed', 'true');
    this.trackClarityTag('login_method', method);
    if (userId) {
      // Store anonymized user ID for session filtering
      this.trackClarityTag('user_id', userId.substring(0, 8));
    }
  }

  // Track user logout
  trackLogout(): void {
    // Track in Amplitude and clear user
    this.trackAmplitude('Logout');
    if (this.isAmplitudeEnabled && this.amplitudeInstance) {
      this.amplitudeInstance.reset();
    }

    if (!this.isAvailable()) return;

    // Clear user ID on logout
    window.gtag?.('config', GA_MEASUREMENT_ID, {
      user_id: null
    });

    window.gtag?.('event', 'logout', {
      event_category: 'authentication',
      event_label: 'user_logout'
    });
  }

  // Track AI analysis usage
  trackAIAnalysis(type: string, postCount: number, success: boolean = true): void {
    // Track activity in Firestore
    if (this.currentUserId) {
      activityTrackingService.trackActivity(this.currentUserId, 'ai_analysis');
    }

    // Track in Amplitude
    this.trackAmplitude('AI Analysis', {
      analysis_type: type,
      posts_analyzed: postCount,
      success
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'ai_analysis', {
      event_category: 'ai_features',
      event_label: type,
      value: postCount,
      success: success,
      custom_parameters: {
        analysis_type: type,
        posts_analyzed: postCount
      }
    });
  }

  // Track content generation
  trackContentGeneration(contentCount: number, type: string = 'ai_generated', success: boolean = true): void {
    // Track activity in Firestore
    if (this.currentUserId) {
      activityTrackingService.trackActivity(this.currentUserId, 'content_generation');
    }

    // Track in Amplitude
    this.trackAmplitude('Content Generation', {
      content_type: type,
      items_generated: contentCount,
      success
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'content_generation', {
      event_category: 'ai_features',
      event_label: type,
      value: contentCount,
      success: success,
      custom_parameters: {
        content_type: type,
        items_generated: contentCount
      }
    });
  }

  // Track post scheduling
  trackPostScheduling(postCount: number, scheduleType: string = 'manual'): void {
    // Track activity in Firestore
    if (this.currentUserId) {
      activityTrackingService.trackActivity(this.currentUserId, 'post_scheduled');
    }

    // Track in Amplitude
    this.trackAmplitude('Post Scheduled', {
      schedule_type: scheduleType,
      posts_scheduled: postCount
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'post_scheduling', {
      event_category: 'content_management',
      event_label: scheduleType,
      value: postCount,
      custom_parameters: {
        schedule_type: scheduleType,
        posts_scheduled: postCount
      }
    });
  }

  // Track post sync
  trackPostSync(postCount: number, accountId: string | null = null, success: boolean = true): void {
    // Track activity in Firestore
    if (this.currentUserId) {
      activityTrackingService.trackActivity(this.currentUserId, 'post_sync');
    }

    // Track in Amplitude
    this.trackAmplitude('Post Sync', {
      posts_synced: postCount,
      success,
      sync_status: success ? 'success' : 'failed'
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'post_sync', {
      event_category: 'content_management',
      event_label: success ? 'sync_success' : 'sync_failed',
      value: postCount,
      success: success,
      custom_parameters: {
        posts_synced: postCount,
        account_id: accountId ? accountId.substring(0, 8) : 'unknown',
        sync_success: success
      }
    });

    // Track in Clarity
    this.trackClarityTag('first_sync_completed', 'true');
    this.trackClarityTag('sync_status', success ? 'success' : 'failed');
    this.trackClarityTag('posts_synced', postCount.toString());
  }

  // Track account connection
  trackAccountConnection(platform: string = 'threads', accountHandle: string | null = null, isPrimary: boolean = false): void {
    // Track activity in Firestore
    if (this.currentUserId) {
      activityTrackingService.trackActivity(this.currentUserId, 'account_connected');
    }

    // Track in Amplitude
    this.trackAmplitude('Account Connected', {
      platform,
      is_primary: isPrimary
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'account_connection', {
      event_category: 'account_management',
      event_label: platform,
      custom_parameters: {
        platform: platform,
        account_handle: accountHandle,
        is_primary: isPrimary,
        connection_time: new Date().toISOString()
      }
    });

    // Track in Clarity
    this.trackClarityTag('account_connected', 'true');
    this.trackClarityTag('connected_platform', platform);
    if (accountHandle) {
      this.trackClarityTag('has_account_handle', 'true');
    }
    if (isPrimary) {
      this.trackClarityTag('is_primary_account', 'true');
    }
  }

  // Track subscription events
  trackSubscription(action: string, planType: string = 'premium'): void {
    const validActions = ['subscribe', 'upgrade', 'downgrade', 'cancel', 'renew'];
    if (!validActions.includes(action)) return;

    // Track in Amplitude
    this.trackAmplitude('Subscription', {
      subscription_action: action,
      plan_type: planType
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'subscription', {
      event_category: 'monetization',
      event_label: `${action}_${planType}`,
      value: action === 'subscribe' || action === 'upgrade' ? 1 : 0,
      custom_parameters: {
        subscription_action: action,
        plan_type: planType
      }
    });
  }

  // Track errors
  trackError(errorType: string, errorMessage: string, page: string = window.location.pathname): void {
    // Track in Amplitude
    this.trackAmplitude('Error', {
      error_type: errorType,
      error_message: errorMessage.substring(0, 150),
      page
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'exception', {
      description: `${errorType}: ${errorMessage}`,
      fatal: false,
      custom_parameters: {
        error_type: errorType,
        error_message: errorMessage.substring(0, 150), // Limit length
        page: page
      }
    });
  }

  // Track feature usage
  trackFeatureUsage(featureName: string, action: string = 'used', metadata: EventProperties = {}): void {
    // Track in Amplitude
    this.trackAmplitude('Feature Usage', {
      feature_name: featureName,
      action,
      ...metadata
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'feature_usage', {
      event_category: 'features',
      event_label: featureName,
      event_action: action,
      custom_parameters: {
        feature_name: featureName,
        action: action,
        ...metadata
      }
    });
  }

  // Track conversion funnel steps
  trackFunnelStep(step: string, funnelName: string = 'onboarding', metadata: EventProperties = {}): void {
    // Track in Amplitude
    this.trackAmplitude('Funnel Step', {
      funnel_name: funnelName,
      step,
      ...metadata
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'funnel_step', {
      event_category: 'conversion',
      event_label: funnelName,
      custom_parameters: {
        funnel_name: funnelName,
        step: step,
        ...metadata
      }
    });
  }

  // Track landing page events
  trackLandingEvent(eventName: string, details: EventProperties = {}): void {
    // Track in Amplitude
    this.trackAmplitude(eventName, {
      page: 'landing',
      ...details
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', eventName, {
      event_category: 'landing_page',
      event_label: eventName,
      custom_parameters: {
        page: 'landing',
        user_type: this.anonymousId ? 'anonymous' : 'authenticated',
        ...details
      }
    });
  }

  // Helper method to send custom tags to Microsoft Clarity
  trackClarityTag(tagName: string, value: string = 'true'): void {
    if (typeof window !== 'undefined' && window.clarity) {
      window.clarity('set', tagName, value);
    }
  }

  // Track signup/login funnel steps
  trackFunnelSignup(step: string, metadata: FunnelMetadata = {}): void {
    // Track in Google Analytics
    this.trackFunnelStep(step, 'signup_funnel', metadata);

    // Track in Clarity for session replay filtering
    this.trackClarityTag('signup_funnel_step', step);
    if (metadata.method) {
      this.trackClarityTag('signup_method', metadata.method);
    }
    if (metadata.status) {
      this.trackClarityTag(`signup_${step}_status`, metadata.status);
    }
  }

  // Track account connection funnel
  trackFunnelAccountConnection(step: string, metadata: FunnelMetadata = {}): void {
    // Track in Google Analytics
    this.trackFunnelStep(step, 'account_connection_funnel', metadata);

    // Track in Clarity
    this.trackClarityTag('account_connection_step', step);
    if (metadata.platform) {
      this.trackClarityTag('connection_platform', metadata.platform);
    }
    if (metadata.status) {
      this.trackClarityTag(`connection_${step}_status`, metadata.status);
    }
  }

  // Track general events with custom properties
  trackEvent(eventName: string, properties: TrackEventProperties = {}): void {
    // Track in Amplitude
    this.trackAmplitude(eventName, properties);

    if (!this.isAvailable()) return;

    window.gtag?.('event', eventName, {
      event_category: properties.category || 'user_interaction',
      event_label: properties.label || eventName,
      value: properties.value,
      custom_parameters: properties
    });
  }

  // Track button clicks
  trackButtonClick(buttonName: string, metadata: EventProperties = {}): void {
    // Track in Amplitude
    this.trackAmplitude('Button Click', {
      button_name: buttonName,
      ...metadata
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'button_click', {
      event_category: 'user_interaction',
      event_label: buttonName,
      custom_parameters: {
        button_name: buttonName,
        ...metadata
      }
    });
  }

  // Track upgrade prompts (for conversion tracking)
  trackUpgradePrompt(source: string, metadata: EventProperties = {}): void {
    // Track in Amplitude
    this.trackAmplitude('Upgrade Prompt Shown', {
      prompt_source: source,
      ...metadata
    });

    if (!this.isAvailable()) return;

    window.gtag?.('event', 'upgrade_prompt_shown', {
      event_category: 'conversion',
      event_label: source,
      custom_parameters: {
        prompt_source: source,
        ...metadata
      }
    });
  }

  // ============================================
  // Google Ads Conversion Tracking (via GA4 Events)
  // ============================================
  // These events are configured as conversions in Google Ads via GA4
  // To add/modify: Google Ads → Goals → Conversions → New conversion action → Import from GA4
  // ============================================

  static planItem(planType: PlanType): { item_id: string; item_name: string } {
    return { item_id: planType, item_name: `Sidecar ${planType}` };
  }

  /**
   * Track the start of a Stripe checkout (GA4 recommended event, marked as a key event)
   * @param {string} planType - The plan being purchased
   * @param {number} value - The plan price in USD
   */
  trackBeginCheckout(planType: PlanType, value: number): void {
    this.trackAmplitude('Begin Checkout', { plan_type: planType, value, currency: 'USD' });

    if (typeof window === 'undefined' || !window.gtag) return;

    window.gtag('event', 'begin_checkout', {
      currency: 'USD',
      value,
      items: [AnalyticsService.planItem(planType)],
    });
  }

  static readonly GOOGLE_ADS_EVENTS = {
    SIGNUP: 'New_User_Sign_Up',
    // TODO: Create these events in GA4 and import to Google Ads as conversions
    PURCHASE_MONTHLY: 'Purchase_Monthly',
    PURCHASE_YEARLY: 'Purchase_Yearly',
  } as const;

  /**
   * Track Google Ads sign-up conversion
   * Called when a new user creates an account
   */
  trackGoogleAdsSignup(method: string = 'google'): void {
    // Track in Amplitude
    this.trackAmplitude('Sign Up', { method });

    if (typeof window === 'undefined' || !window.gtag) return;

    window.gtag('event', AnalyticsService.GOOGLE_ADS_EVENTS.SIGNUP);
    // GA4 recommended event (marked as a key event in GA4)
    window.gtag('event', 'sign_up', { method });

    // Track in Clarity
    this.trackClarityTag('conversion_signup', 'true');
  }

  /**
   * Track Google Ads purchase conversion
   * @param {'monthly' | 'yearly' | 'annual'} planType - The subscription plan type
   * @param {number} value - The purchase value in USD (optional)
   */
  trackGoogleAdsPurchase(planType: PlanType, value: number | null = null): void {
    const isYearly = planType === 'yearly' || planType === 'annual';

    // Track in Amplitude
    this.trackAmplitude('Purchase', {
      plan_type: planType,
      is_yearly: isYearly,
      value: value,
      currency: 'USD'
    });

    if (typeof window === 'undefined' || !window.gtag) return;

    const eventName = isYearly
      ? AnalyticsService.GOOGLE_ADS_EVENTS.PURCHASE_YEARLY
      : AnalyticsService.GOOGLE_ADS_EVENTS.PURCHASE_MONTHLY;

    const eventData: EventProperties = {};

    // Add value if provided (for ROAS tracking)
    if (value !== null) {
      eventData.value = value;
      eventData.currency = 'USD';
    }

    window.gtag('event', eventName, eventData);
    // GA4 recommended event (marked as a key event in GA4)
    window.gtag('event', 'purchase', {
      currency: 'USD',
      value: value ?? 0,
      items: [AnalyticsService.planItem(planType)],
    });

    // Track in Clarity
    this.trackClarityTag('conversion_purchase', planType);
    if (value) {
      this.trackClarityTag('purchase_value', value.toString());
    }
  }

  // ============================================
  // Activation Funnel Events
  // ============================================

  /** Welcome page loaded */
  trackOnboardingStarted(): void {
    this.trackAmplitude('Onboarding Started');
    this.trackFunnelStep('onboarding_started', 'activation');
    this.trackClarityTag('onboarding_started', 'true');
  }

  /** User clicked a connect-channel button */
  trackAccountConnectionStarted(platform: string): void {
    this.trackAmplitude('Account Connection Started', { platform });
    this.trackFunnelStep('account_connection_started', 'activation', { platform });
    this.trackClarityTag('account_connection_started', platform);
  }

  /** Successfully connected an account (fired from useAccountConnection) */
  trackAccountConnected(platform: string): void {
    // Delegate to the canonical trackAccountConnection to avoid duplicate Amplitude events
    this.trackAccountConnection(platform);
    this.trackFunnelStep('account_connected', 'activation', { platform });
  }

  /** User completed onboarding by connecting an account */
  trackOnboardingCompleted(platform?: string): void {
    this.trackAmplitude('Onboarding Completed', { platform });
    this.trackFunnelStep('onboarding_completed', 'activation', { platform });
    this.trackClarityTag('onboarding_completed', platform || 'true');
  }

  /** User clicked "I'll do this later" on Welcome */
  trackOnboardingSkipped(): void {
    this.trackAmplitude('Onboarding Skipped');
    this.trackFunnelStep('onboarding_skipped', 'activation');
    this.trackClarityTag('onboarding_skipped', 'true');
  }

  /** User created their first post ever (activation event) */
  trackFirstPostCreated(): void {
    this.trackAmplitude('First Post Created');
    this.trackFunnelStep('first_post_created', 'activation');
    this.trackClarityTag('first_post_created', 'true');
    this.trackGtagEvent('first_post_created', {});
  }

  /** Visitor switched to the signup form or started typing in it */
  trackSignupStarted(method: string = 'email'): void {
    this.trackAmplitude('Signup Started', { method });
    this.trackGtagEvent('signup_started', { method });
  }

  /** A free user ran into a plan ceiling. `limit` names which one. */
  trackPaywallHit(limit: string): void {
    this.trackAmplitude('Paywall Hit', { limit });
    this.trackGtagEvent('paywall_hit', { limit });
  }

  trackUpgradePageView(): void {
    this.trackAmplitude('Upgrade Page View');
    this.trackGtagEvent('upgrade_page_view', {});
  }

  trackCheckoutCancelled(): void {
    this.trackAmplitude('Checkout Cancelled');
    this.trackGtagEvent('checkout_cancelled', {});
  }

  /** Fire a raw GA4 event when gtag is present */
  trackGtagEvent(eventName: string, params: EventProperties): void {
    if (typeof window === 'undefined' || !window.gtag) return;
    window.gtag('event', eventName, params);
  }

}

// Create singleton instance
const analyticsService = new AnalyticsService();

// Auto-enable analytics (user can opt out later)
if (typeof window !== 'undefined') {
  // Set consent to true by default (GDPR compliant as we're not using ads)
  analyticsService.setConsent(true);
}

export default analyticsService;