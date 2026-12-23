import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ANNUAL_MONTHLY_EQUIVALENT,
  ANNUAL_PRICE,
  ANNUAL_SAVINGS_PERCENT,
  FREE_LIMITS,
  MONTHLY_PRICE,
  PLAN_NAME,
  PRO_LIMITS,
  TRIAL_DAYS,
} from '../config/pricing';
import analyticsService from '../services/analyticsService';
import { captureReferralCode } from '../utils/referral';
import SEO from '../components/SEO';
import PublicHeader from '../components/landing/PublicHeader';
import PublicFooter from '../components/landing/PublicFooter';
import './Landing.css';

declare global {
  interface Window {
    gtag_report_conversion?: () => void;
  }
}

interface Network {
  id: string;
  name: string;
  initial: string;
}

interface ExampleQueueItem {
  time: string;
  text: string;
  networks: string[];
  meta: string[];
  hasThumb?: boolean;
}

interface ExampleDraft {
  time: string;
  text: string;
  networks?: string[];
  isEditing?: boolean;
  isOff?: boolean;
}

interface CalendarPill {
  network: string;
  time: string;
  label: string;
}

interface CalendarColumn {
  day: string;
  date: number;
  isToday?: boolean;
  pills: CalendarPill[];
}

type BillingPeriod = 'monthly' | 'annual';

const NETWORKS: Network[] = [
  { id: 'threads', name: 'Threads', initial: 'T' },
  { id: 'instagram', name: 'Instagram', initial: 'I' },
  { id: 'facebook', name: 'Facebook', initial: 'F' },
  { id: 'bluesky', name: 'Bluesky', initial: 'B' },
  { id: 'mastodon', name: 'Mastodon', initial: 'M' },
  { id: 'telegram', name: 'Telegram', initial: 'Tg' },
];
const INITIALS: Record<string, string> = Object.fromEntries(NETWORKS.map((n) => [n.id, n.initial]));

// Example content for the decorative product illustrations (all aria-hidden).
const EXAMPLE_QUEUE: ExampleQueueItem[] = [
  { time: '12:00 PM', text: 'The drop is live. Six handwoven totes, nine hours each on the loom.', networks: ['threads', 'instagram', 'bluesky'], meta: ['Today', 'Best time'], hasThumb: true },
  { time: '4:00 PM', text: 'Weekend hours: studio open Saturday 10 to 2. Come see the loom.', networks: ['instagram', 'facebook'], meta: ['Today'] },
  { time: '9:30 AM', text: 'Quick poll: which color should the next batch be? Sunset, ocean or palm?', networks: ['threads', 'mastodon'], meta: ['Tomorrow'] },
];

const EXAMPLE_WEEK: ExampleDraft[] = [
  { time: 'Mon 9:00', text: 'Four days until the drop. Here is the first tote coming off the loom.', networks: ['threads', 'instagram'] },
  { time: 'Tue 9:30', text: 'Sunset, ocean or palm? Help pick the color for the next batch.', networks: ['threads', 'bluesky'] },
  { time: 'Wed 12:15', text: 'Nine hours for one tote. Here is what that looks like at 60x speed.', isEditing: true },
  { time: 'Thu 5:00', text: 'Did you know every strap is hand braided?', networks: ['instagram'], isOff: true },
  { time: 'Fri 12:00', text: 'The drop is live. Six totes, nine hours each. First come, first served.', networks: ['threads', 'instagram', 'bluesky'] },
];

const EXAMPLE_CALENDAR: CalendarColumn[] = [
  { day: 'MON', date: 26, pills: [{ network: 'threads', time: '9:00', label: 'Menu' }] },
  { day: 'TUE', date: 27, isToday: true, pills: [{ network: 'instagram', time: '9:30', label: 'Totes' }, { network: 'mastodon', time: '1:00', label: 'Poll' }] },
  { day: 'WED', date: 28, pills: [{ network: 'bluesky', time: '12:15', label: 'Loom' }] },
  { day: 'THU', date: 29, pills: [] },
  { day: 'FRI', date: 30, pills: [{ network: 'facebook', time: '4:00', label: 'Hours' }] },
];

const FREE_FEATURES: string[] = [
  '1 account per network',
  `${FREE_LIMITS.scheduledPosts} queued posts`,
  `${FREE_LIMITS.aiPostsPerMonth} AI drafts and ${FREE_LIMITS.analysesPerMonth} AI analyses a month`,
  'Post analytics',
  `${FREE_LIMITS.linkInBioPages} link in bio page`,
];

const PRO_FEATURES: string[] = [
  'Up to 3 accounts per network',
  'Unlimited scheduled posts',
  `${PRO_LIMITS.aiPostsPerMonth} AI drafts and ${PRO_LIMITS.analysesPerMonth} AI analyses a month`,
  'Brand voice',
  `${PRO_LIMITS.linkInBioPages} link in bio pages`,
  'Priority support',
];

export interface SparkProps {
  className?: string;
}

const Spark = ({ className = 'sc-spark' }: SparkProps): JSX.Element => (
  <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
    <path fill="currentColor" d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z" />
  </svg>
);

export interface MarkProps {
  network: string;
  small?: boolean;
}

const Mark = ({ network, small = true }: MarkProps): JSX.Element => (
  <span className={`sc-pmark ${small ? 'sc-pmark-sm ' : ''}sc-p-${network}`} aria-hidden="true">
    {INITIALS[network]}
  </span>
);

export interface MarkStackProps {
  networks: string[];
}

const MarkStack = ({ networks }: MarkStackProps): JSX.Element => (
  <span className="sc-pstack">
    {networks.map((network) => <Mark key={network} network={network} />)}
  </span>
);

const Landing = (): JSX.Element => {
  const { t } = useTranslation();
  const location = useLocation();
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>('monthly');
  const isAnnual = billingPeriod === 'annual';

  // Track landing page view
  useEffect(() => {
    analyticsService.trackPageView('Landing Page', '/');
    analyticsService.trackLandingEvent('page_view', { referrer: document.referrer || 'direct' });
    analyticsService.trackFunnelSignup('1_landing_viewed', {
      source: document.referrer || 'direct',
      timestamp: new Date().toISOString(),
    });
    analyticsService.trackClarityTag('funnel_entry', 'landing_page');
    analyticsService.trackClarityTag('traffic_source', document.referrer ? 'referral' : 'direct');

    // Google Ads conversion tracking - landing page load
    if (window.gtag) {
      window.gtag('event', 'conversion', { send_to: 'AW-0000000000/your-conversion-label' });
    }
    if (window.amplitude) {
      window.amplitude.track('Landing Page View');
    }
  }, []);

  // Referral share links point at the landing page (`/?ref=CODE`)
  useEffect(() => {
    captureReferralCode(location.search);
  }, [location.search]);

  // Support links like /#pricing
  useEffect(() => {
    if (location.hash) {
      const element = document.getElementById(location.hash.substring(1));
      element?.scrollIntoView?.({ behavior: 'smooth' });
    }
  }, [location]);

  const handleCTAClick = (ctaLocation: string): void => {
    analyticsService.trackFunnelSignup('2_cta_clicked', {
      cta_location: ctaLocation,
      timestamp: new Date().toISOString(),
    });
    analyticsService.trackClarityTag('cta_clicked', ctaLocation);
    analyticsService.trackLandingEvent('cta_click', { location: ctaLocation });

    // Google Ads conversion tracking - CTA click
    if (window.gtag_report_conversion) {
      window.gtag_report_conversion();
    }
  };

  const startFree = t('landing.hero.startFree', 'Start free');

  return (
    <>
      <SEO
        title={t('landing.seo.title')}
        description={t('landing.seo.description')}
        keywords={t('landing.seo.keywords')}
        url="/"
      />
      <div className="lp">
        <PublicHeader onSignupClick={() => handleCTAClick('nav_signup')} />

        <main>
          {/* Hero */}
          <section aria-labelledby="lp-hero-title" className="lp-wrap lp-hero lp-row">
            <div className="lp-col lp-hero-copy">
              <span className="lp-pill">
                <Spark />
                {t('landing.hero.badge', 'AI that writes in your voice')}
              </span>
              <h1 id="lp-hero-title" className="lp-h1">
                {t('landing.hero.title', 'A whole week of posts, written and scheduled at once.')}
              </h1>
              <p className="lp-hero-sub">{t('landing.hero.subtitle')}</p>
              <div className="lp-actions">
                <Link to="/signup" className="sc-btn sc-btn-primary sc-btn-lg" onClick={() => handleCTAClick('hero_cta')}>
                  {startFree}
                </Link>
                <a href="#batch" className="sc-btn sc-btn-lg">
                  {t('landing.hero.seeHow', 'See how it works')}
                </a>
              </div>
              <p className="lp-note">
                {t('landing.hero.pricingNote', {
                  defaultValue: 'Free plan, no card needed. {{plan}} is {{price}} a month.',
                  plan: PLAN_NAME,
                  price: `$${MONTHLY_PRICE}`,
                })}
              </p>
              <div className="lp-networks">
                <span className="lp-note">{t('landing.hero.postsTo', 'Posts to')}</span>
                <ul className="lp-networks" aria-label={t('landing.hero.platformsLabel', 'Supported networks')}>
                  {NETWORKS.map((network) => (
                    <li key={network.id}>
                      <Mark network={network.id} small={false} />
                      <span>{network.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="lp-hero-art" aria-hidden="true">
              <div className="lp-hero-block" />
              <div className="lp-queue">
                <div className="lp-queue-head">
                  <span>Up next</span>
                  <span className="sc-badge sc-badge-accent">6 queued this week</span>
                </div>
                {EXAMPLE_QUEUE.map((item) => (
                  <div key={item.time} className="sc-qitem">
                    <span className="sc-qtime">{item.time}</span>
                    <div>
                      <div className="sc-qtext">{item.text}</div>
                      <div className="sc-qmeta">
                        <MarkStack networks={item.networks} />
                        {item.meta.map((m) => <span key={m}>{m}</span>)}
                      </div>
                    </div>
                    {item.hasThumb ? <div className="sc-qthumb" /> : <span />}
                  </div>
                ))}
              </div>
              <div className="lp-insight">
                <div className="sc-kicker"><Spark />Drafted in your voice</div>
                <div className="lp-insight-title">7 posts ready for next week</div>
                <div><span className="sc-btn sc-btn-primary sc-btn-sm">Approve all</span></div>
              </div>
            </div>
          </section>

          {/* Batch generation */}
          <section id="batch" aria-labelledby="lp-batch-title" className="lp-wrap lp-section">
            <div className="lp-row">
              <div className="lp-col">
                <h2 id="lp-batch-title" className="lp-h2">
                  {t('landing.batch.title', 'Stop scheduling posts one by one')}
                </h2>
                <p className="lp-lede">{t('landing.batch.subtitle', 'Sidecar drafts the whole week. You make the final call.')}</p>
                <ol className="lp-steps">
                  <li><span className="lp-num" aria-hidden="true">1</span><span>{t('landing.batch.step1', 'Pick a theme, or let it use your best posts.')}</span></li>
                  <li><span className="lp-num" aria-hidden="true">2</span><span>{t('landing.batch.step2', 'Get a week of drafts, fitted to every network.')}</span></li>
                  <li><span className="lp-num" aria-hidden="true">3</span><span>{t('landing.batch.step3', 'Approve them all at once. Done.')}</span></li>
                </ol>
              </div>

              <div className="lp-col-wide sc-card lp-mock" aria-hidden="true">
                <div className="lp-mock-head">
                  <Spark />
                  <span>Generate a week</span>
                  <span className="lp-spacer" />
                  <span className="sc-badge sc-badge-plain">7 posts</span>
                  <MarkStack networks={['threads', 'instagram', 'bluesky']} />
                </div>
                <div className="lp-theme">
                  <span className="lp-muted">Theme:</span> Friday drop, behind the scenes at the loom, ask followers to pick the next color
                </div>
                {EXAMPLE_WEEK.map((draft) => (
                  <div key={draft.time} className={`lp-draft${draft.isEditing ? ' is-editing' : ''}${draft.isOff ? ' is-off' : ''}`}>
                    <span className={`lp-check${draft.isOff ? ' is-off' : ''}`}>{draft.isOff ? '' : '✓'}</span>
                    <span className="lp-draft-time">{draft.time}</span>
                    <span className="lp-draft-text">{draft.text}</span>
                    {draft.isEditing ? <span className="lp-editing">Editing</span> : <MarkStack networks={draft.networks ?? []} />}
                  </div>
                ))}
                <div className="lp-mock-foot">
                  <span className="lp-muted">6 of 7 selected, placed in your best times</span>
                  <span className="lp-spacer" />
                  <span className="sc-btn sc-btn-sm">Regenerate</span>
                  <span className="sc-btn sc-btn-primary sc-btn-sm">Schedule all 6</span>
                </div>
              </div>
            </div>
          </section>

          {/* Account review */}
          <section aria-labelledby="lp-review-title" className="lp-wrap lp-section">
            <div className="lp-row lp-row-reverse">
              <div className="lp-col-wide sc-card lp-mock" aria-hidden="true">
                <div className="lp-mock-head">
                  <Spark />
                  <span>Account review</span>
                  <span className="lp-spacer" />
                  <span className="lp-note">Last 30 days, 48 posts</span>
                </div>
                <div className="lp-review-body">
                  <p className="lp-review-lead">Replies are up 22% since you started asking questions.</p>
                  <div className="lp-review-rows">
                    <div className="lp-review-row"><b style={{ color: 'var(--success)' }}>▲ Working</b><span>Loom videos get 3x the replies.</span></div>
                    <div className="lp-review-row"><b style={{ color: 'var(--danger)' }}>▼ Not working</b><span>Posts after 8 PM reach half as many people.</span></div>
                    <div className="lp-review-row"><b style={{ color: 'var(--accent-ink)' }}>→ Try next</b><span>Post twice on Tuesdays.</span></div>
                  </div>
                  <div className="lp-actions" style={{ gap: 8 }}>
                    <span className="sc-btn sc-btn-primary sc-btn-sm">Generate next week from this</span>
                    <span className="sc-btn sc-btn-sm">See past reviews</span>
                  </div>
                </div>
              </div>

              <div className="lp-col">
                <h2 id="lp-review-title" className="lp-h2">
                  {t('landing.review.title', 'Your account, reviewed in plain words')}
                </h2>
                <p className="lp-lede">{t('landing.review.subtitle', "What's working, what isn't, and what to try next.")}</p>
                <ul className="lp-checks">
                  <li>{t('landing.review.point1', 'Based on your own numbers')}</li>
                  <li>{t('landing.review.point2', 'Clear next steps, every time')}</li>
                  <li>{t('landing.review.point3', "Turns straight into next week's posts")}</li>
                </ul>
              </div>
            </div>
          </section>

          {/* How it works */}
          <section aria-labelledby="lp-how-title" className="lp-band">
            <div className="lp-wrap lp-band-inner">
              <div style={{ maxWidth: 640 }}>
                <h2 id="lp-how-title" className="lp-h2">{t('landing.howItWorks.sectionTitle')}</h2>
                <p className="lp-lede" style={{ marginTop: 12 }}>
                  {t('landing.howItWorks.subtitle', 'No social media team needed.')}
                </p>
              </div>
              <ol className="lp-grid3">
                {['step1', 'step2', 'step3'].map((step, index) => (
                  <li key={step} className="lp-stack">
                    <span className="lp-bignum" aria-hidden="true">{index + 1}</span>
                    <h3 className="lp-h3">{t(`landing.howItWorks.${step}.title`)}</h3>
                    <p className="lp-small">{t(`landing.howItWorks.${step}.description`)}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* Features */}
          <section id="features" aria-labelledby="lp-features-title" className="lp-wrap lp-features">
            <h2 id="lp-features-title" className="lp-h2" style={{ maxWidth: 640, marginBottom: 24 }}>
              {t('landing.features.sectionTitle')}
            </h2>

            <div className="sc-card lp-feature">
              <div className="lp-feature-copy">
                <h3 className="lp-feature-title">{t('landing.features.crossPost.title', 'Write once, post everywhere')}</h3>
                <p className="lp-lede">{t('landing.features.crossPost.description', 'One draft for every network, tweaked where it needs to be.')}</p>
              </div>
              <div className="lp-feature-art" aria-hidden="true">
                <div className="sc-tabs" style={{ padding: '0 12px' }}>
                  <span className="sc-tab" aria-selected="true">All networks</span>
                  <span className="sc-tab"><Mark network="threads" />Threads</span>
                  <span className="sc-tab"><Mark network="instagram" />Instagram<span className="sc-edited" /></span>
                  <span className="sc-tab"><Mark network="bluesky" />Bluesky</span>
                </div>
                <p style={{ margin: 0, padding: 16, fontSize: 15, lineHeight: '22px' }}>
                  The drop is live. Six handwoven totes, nine hours each on the loom. Which color are you grabbing first?
                </p>
                <div className="lp-mock-foot" style={{ gap: 16, padding: '10px 16px', borderTop: '1px solid var(--line)' }}>
                  <span className="sc-count">Threads 142 / 500</span>
                  <span className="sc-count">Bluesky 142 / 300</span>
                </div>
              </div>
            </div>

            <div className="sc-card lp-feature lp-row-reverse">
              <div className="lp-feature-art lp-cal" aria-hidden="true">
                {EXAMPLE_CALENDAR.map((col) => (
                  <div key={col.day} className={`sc-cal-h${col.isToday ? ' is-today' : ''}`}>{col.day}<b>{col.date}</b></div>
                ))}
                {EXAMPLE_CALENDAR.map((col) => (
                  <div key={col.day} className="sc-cal-d">
                    {col.pills.length === 0 && <div className="lp-open-slot">Best time open</div>}
                    {col.pills.map((pill) => (
                      <div key={pill.time} className={`sc-pill sc-p-${pill.network}`}>
                        <time>{pill.time}</time><span>{pill.label}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <div className="lp-feature-copy">
                <h3 className="lp-feature-title">{t('landing.features.calendar.title', 'One queue, one calendar')}</h3>
                <p className="lp-lede">{t('landing.features.calendar.description', 'Every post on one calendar. Drag to reschedule.')}</p>
              </div>
            </div>

            <div className="lp-grid3" style={{ gap: 24 }}>
              <div className="sc-card lp-small-card">
                <Spark className="sc-spark lp-icon" />
                <h3 className="lp-h3">{t('landing.features.brandVoice.title', 'Ideas in your brand voice')}</h3>
                <p className="lp-small">{t('landing.features.brandVoice.description', 'Ideas that sound like you, built from your best posts.')}</p>
              </div>
              <div className="sc-card lp-small-card">
                <svg className="lp-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                  <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
                </svg>
                <h3 className="lp-h3">{t('landing.features.analytics.title', 'Analytics for every account')}</h3>
                <p className="lp-small">{t('landing.features.analytics.description', 'Views, replies, reposts and growth across every network.')}</p>
              </div>
              <div className="sc-card lp-small-card">
                <svg className="lp-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
                  <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
                </svg>
                <h3 className="lp-h3">{t('landing.features.linkInBio.title', 'A link in bio page')}</h3>
                <p className="lp-small">{t('landing.features.linkInBio.description', 'One page for all your links.')}</p>
              </div>
            </div>
          </section>

          {/* Pricing */}
          <section id="pricing" aria-labelledby="lp-pricing-title" className="lp-band">
            <div className="lp-wrap lp-pricing">
              <div style={{ textAlign: 'center', maxWidth: 560 }}>
                <h2 id="lp-pricing-title" className="lp-h2">{t('landing.pricing.sectionTitle')}</h2>
                <p className="lp-lede" style={{ marginTop: 12 }}>{t('landing.pricing.sectionSubtitle')}</p>
              </div>
              <div className="sc-seg" role="group" aria-label={t('landing.pricing.billingLabel', 'Billing period')}>
                <button type="button" aria-pressed={!isAnnual} onClick={() => setBillingPeriod('monthly')}>
                  {t('landing.pricing.billingPeriod.monthly')}
                </button>
                <button type="button" aria-pressed={isAnnual} onClick={() => setBillingPeriod('annual')}>
                  {t('landing.pricing.yearlyLabel', {
                    defaultValue: 'Yearly, save {{percent}}%',
                    percent: ANNUAL_SAVINGS_PERCENT,
                  })}
                </button>
              </div>

              <div className="lp-plans">
                <div className="sc-plan">
                  <div className="sc-label">{t('landing.pricing.free.title')}</div>
                  <div className="sc-plan-price">
                    <span>$0</span> <small>{t('landing.pricing.perMonth', '/ month')}</small>
                  </div>
                  <PlanFeatures items={FREE_FEATURES} />
                  <Link to="/signup" className="sc-btn sc-btn-lg" onClick={() => handleCTAClick('pricing_free')}>
                    {startFree}
                  </Link>
                </div>

                <div className="sc-plan is-featured">
                  <div className="lp-plan-head">
                    <span className="sc-label">{PLAN_NAME}</span>
                    <span className="sc-badge sc-badge-plain sc-badge-accent">
                      {t('landing.pricing.pro.trialBadge', { defaultValue: '{{days}}-day free trial', days: TRIAL_DAYS })}
                    </span>
                  </div>
                  <div className="sc-plan-price">
                    <span>${isAnnual ? ANNUAL_PRICE : MONTHLY_PRICE}</span>{' '}
                    <small>{isAnnual ? t('landing.pricing.perYear', '/ year') : t('landing.pricing.perMonth', '/ month')}</small>
                  </div>
                  {isAnnual && (
                    <p className="lp-note">
                      {t('landing.pricing.pro.annualNote', {
                        defaultValue: '{{monthly}} a month, billed yearly',
                        monthly: `$${ANNUAL_MONTHLY_EQUIVALENT}`,
                      })}
                    </p>
                  )}
                  <PlanFeatures items={PRO_FEATURES} />
                  <Link to="/signup" className="sc-btn sc-btn-primary sc-btn-lg" onClick={() => handleCTAClick('pricing_premium')}>
                    {t('landing.pricing.pro.cta', { defaultValue: 'Start {{days}}-day trial', days: TRIAL_DAYS })}
                  </Link>
                </div>
              </div>
            </div>
          </section>

          {/* Closing CTA */}
          <section aria-labelledby="lp-cta-title" className="lp-wrap lp-cta-wrap">
            <div className="lp-cta">
              <div className="lp-cta-block" aria-hidden="true" />
              <div className="lp-cta-copy">
                <h2 id="lp-cta-title" className="lp-cta-title">{t('landing.cta.title')}</h2>
                <p className="lp-cta-sub">{t('landing.cta.subtitle')}</p>
              </div>
              <Link to="/signup" className="sc-btn sc-btn-primary sc-btn-lg" onClick={() => handleCTAClick('bottom_cta')}>
                {startFree}
              </Link>
            </div>
          </section>
        </main>

        <PublicFooter />
      </div>
    </>
  );
};

export interface PlanFeaturesProps {
  items: string[];
}

const PlanFeatures = ({ items }: PlanFeaturesProps): JSX.Element => (
  <ul>
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

export default Landing;
