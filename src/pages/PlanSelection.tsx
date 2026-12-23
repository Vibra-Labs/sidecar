import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Center, Loader } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import billingService from '../services/billingService';
import analyticsService from '../services/analyticsService';
import { AuthShell, AuthAlert } from '../components/AuthShell';
import { getUpgradePrice, BillingPeriod, UpgradeSaleConfig } from '../utils/upgradePricing';
import {
  ANNUAL_SAVINGS_PERCENT,
  FREE_LIMITS,
  GUARANTEE_DAYS,
  PLAN_NAME,
  PRO_LIMITS,
  TRIAL_DAYS,
  getPlanValue,
} from '../config/pricing';

type SelectedPlan = 'free' | 'pro';
type CheckoutStatus = 'success' | 'cancelled';

interface PlanSaleConfig extends UpgradeSaleConfig {
  name?: string;
}

export default function PlanSelection(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { currentUser, updatePlanSelection } = useAuth();
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedPlan, setSelectedPlan] = useState<SelectedPlan | null>(null);
  const [checkoutStatus, setCheckoutStatus] = useState<CheckoutStatus | null>(null);
  const [saleConfig, setSaleConfig] = useState<PlanSaleConfig | null>(null);
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>('monthly');
  const [checkoutError, setCheckoutError] = useState<string>('');
  const isAnnual = billingPeriod === 'annual';

  // Fetch sale config on mount
  useEffect(() => {
    const fetchSaleConfig = async (): Promise<void> => {
      try {
        const config = await billingService.getSaleConfig();
        setSaleConfig(config as PlanSaleConfig);
      } catch (error) {
        console.error('Error fetching sale config:', error);
      }
    };
    fetchSaleConfig();
  }, []);

  // Handle return from Stripe checkout
  useEffect(() => {
    const status = searchParams.get('status');
    if (status === 'success') {
      setCheckoutStatus('success');
      const pendingPlan = sessionStorage.getItem('pending_purchase_plan');
      if (pendingPlan) {
        analyticsService.trackGoogleAdsPurchase(pendingPlan, getPlanValue(pendingPlan));
        sessionStorage.removeItem('pending_purchase_plan');
      }
      // Mark plan selection as complete for pro users
      const completePlanSelection = async (): Promise<void> => {
        if (updatePlanSelection) {
          await updatePlanSelection('pro');
        }
        // Redirect to dashboard after a brief delay
        setTimeout(() => {
          navigate('/app/dashboard');
        }, 2000);
      };
      completePlanSelection();
    } else if (status === 'cancelled') {
      setCheckoutStatus('cancelled');
    }
  }, [searchParams, updatePlanSelection, navigate]);

  // Only list limits the backend actually enforces (see config/pricing.js)
  const freeFeatures: string[] = [
    t('planSelection.free.accounts', { defaultValue: '1 account per platform' }),
    t('planSelection.free.scheduledPosts', { defaultValue: '{{count}} posts queued at a time', count: FREE_LIMITS.scheduledPosts }),
    t('planSelection.features.aiPosts', { defaultValue: '{{count}} AI-generated posts per month', count: FREE_LIMITS.aiPostsPerMonth }),
    t('planSelection.features.analyses', { defaultValue: '{{count}} AI analyses per month', count: FREE_LIMITS.analysesPerMonth }),
    t('planSelection.free.history', { defaultValue: '30 days of analytics history' }),
    t('planSelection.free.linkInBio', {
      defaultValue: '{{pages}} Link in Bio page ({{links}} links)',
      pages: FREE_LIMITS.linkInBioPages,
      links: FREE_LIMITS.linksPerPage,
    }),
  ];

  const proFeatures: string[] = [
    t('planSelection.pro.accounts', { defaultValue: '3 accounts per platform' }),
    t('planSelection.pro.scheduledPosts', { defaultValue: 'Unlimited scheduled posts' }),
    t('planSelection.features.aiPosts', { defaultValue: '{{count}} AI-generated posts per month', count: PRO_LIMITS.aiPostsPerMonth }),
    t('planSelection.features.analyses', { defaultValue: '{{count}} AI analyses per month', count: PRO_LIMITS.analysesPerMonth }),
    t('planSelection.pro.history', { defaultValue: 'Unlimited analytics history' }),
    t('planSelection.pro.linkInBio', {
      defaultValue: '{{pages}} Link in Bio pages, {{links}} links each',
      pages: PRO_LIMITS.linkInBioPages,
      links: PRO_LIMITS.linksPerPage,
    }),
  ];

  // Same pricing rules as the Upgrade page: during a sale the promo product is charged, with no trial
  const { price: proPrice, listPrice, monthlyEquivalent, product, hasTrial } = getUpgradePrice(billingPeriod, saleConfig);

  const handleSelectFree = async (): Promise<void> => {
    setSelectedPlan('free');
    setLoading(true);
    setCheckoutError('');

    try {
      // Mark plan selection complete and proceed to tutorial
      if (updatePlanSelection) {
        await updatePlanSelection('free');
      }
      navigate('/app/dashboard');
    } catch (error) {
      console.error('Error selecting free plan:', error);
      setCheckoutError(t('planSelection.errors.saveFailed', { defaultValue: 'Could not save your plan. Please try again.' }));
      setLoading(false);
    }
  };

  const handleSelectPro = async (): Promise<void> => {
    setSelectedPlan('pro');
    setLoading(true);
    setCheckoutError('');

    try {
      // Start checkout for the chosen billing period, returning to the plan-selection page
      sessionStorage.setItem('pending_purchase_plan', product);
      analyticsService.trackBeginCheckout(product, hasTrial ? getPlanValue(billingPeriod) : proPrice);
      const { url } = await billingService.createCheckoutSession(product, '/app/plan-selection');
      // The backend always returns a url for hosted sessions
      window.location.href = url as string;
    } catch (error) {
      console.error('Error starting checkout:', error);
      setCheckoutError(t('planSelection.errors.checkoutFailed', { defaultValue: 'Could not start checkout. Please try again.' }));
      setLoading(false);
      setSelectedPlan(null);
    }
  };

  if (!currentUser) {
    return (
      <Center h="100vh">
        <Loader size="lg" />
      </Center>
    );
  }

  // Show success screen after checkout
  if (checkoutStatus === 'success') {
    return (
      <AuthShell>
        <div className="sc-card auth-card auth-stack auth-center">
          <div>
            <h1 className="auth-title">
              {t('planSelection.success.title', { defaultValue: "You're on {{plan}}", plan: PLAN_NAME })}
            </h1>
            <p className="auth-sub">
              {t('planSelection.success.redirecting', { defaultValue: 'Taking you to your dashboard...' })}
            </p>
          </div>
          <Loader size="sm" />
        </div>
      </AuthShell>
    );
  }

  const renderFeatures = (features: string[]): JSX.Element => (
    <ul>
      {features.map((feature) => (
        <li key={feature}>{feature}</li>
      ))}
    </ul>
  );


  return (
    <AuthShell width={820}>
      <div className="auth-plans-head">
        <div>
          <h1 className="auth-title">{t('planSelection.title', { defaultValue: 'Choose a plan' })}</h1>
          <p className="auth-sub">
            {t('planSelection.subtitle', {
              defaultValue: 'Start free, or try {{plan}} free for {{days}} days. You can change plans anytime in Settings.',
              plan: PLAN_NAME,
              days: TRIAL_DAYS,
            })}
          </p>
        </div>
        {checkoutStatus === 'cancelled' && (
          <AuthAlert tone="warning">
            {t('planSelection.cancelled', {
              defaultValue: "Checkout was cancelled and you weren't charged. You can try again or continue on Free.",
            })}
          </AuthAlert>
        )}
        {checkoutError && <AuthAlert>{checkoutError}</AuthAlert>}
        <div className="sc-seg" role="group" aria-label={t('planSelection.billingPeriod', { defaultValue: 'Billing period' })}>
          <button type="button" aria-pressed={!isAnnual} onClick={() => setBillingPeriod('monthly')}>
            {t('planSelection.monthly', { defaultValue: 'Monthly' })}
          </button>
          <button type="button" aria-pressed={isAnnual} onClick={() => setBillingPeriod('annual')}>
            {t('planSelection.yearlySave', { defaultValue: 'Yearly, save {{percent}}%', percent: ANNUAL_SAVINGS_PERCENT })}
          </button>
        </div>
      </div>

      <div className="auth-plans">
        <section className="sc-plan" aria-labelledby="plan-free">
          <div id="plan-free" className="sc-label">{t('planSelection.free.name', { defaultValue: 'Free' })}</div>
          <div className="sc-plan-price">
            <span>$0</span> <small>{t('planSelection.free.forever', { defaultValue: 'forever' })}</small>
          </div>
          {renderFeatures(freeFeatures)}
          <Button
            className="auth-plan-cta"
            variant="default"
            size="md"
            fullWidth
            onClick={handleSelectFree}
            loading={loading && selectedPlan === 'free'}
            disabled={loading && selectedPlan !== 'free'}
          >
            {t('planSelection.free.cta', { defaultValue: 'Continue with Free' })}
          </Button>
        </section>

        <section className="sc-plan is-featured" aria-labelledby="plan-pro">
          <div className="auth-plan-head">
            <span id="plan-pro" className="sc-label">{PLAN_NAME}</span>
            <span className="sc-badge sc-badge-plain sc-badge-accent">
              {!hasTrial
                ? (saleConfig?.name || t('planSelection.pro.saleBadge', { defaultValue: 'Sale' }))
                : t('planSelection.pro.trialBadge', { defaultValue: '{{days}}-day free trial', days: TRIAL_DAYS })}
            </span>
          </div>
          <div className="sc-plan-price">
            {listPrice && <span className="auth-plan-was">${listPrice}</span>}
            <span>${proPrice}</span> <small>
              {isAnnual
                ? t('planSelection.pro.perYear', { defaultValue: '/ year' })
                : t('planSelection.pro.perMonth', { defaultValue: '/ month' })}
            </small>
          </div>
          {isAnnual && (
            <p className="auth-note">
              {t('planSelection.pro.billedYearly', {
                defaultValue: '{{price}} a month, billed yearly',
                price: `$${monthlyEquivalent}`,
              })}
            </p>
          )}
          {renderFeatures(proFeatures)}
          <Button
            className="auth-plan-cta"
            size="md"
            fullWidth
            onClick={handleSelectPro}
            loading={loading && selectedPlan === 'pro'}
            disabled={loading && selectedPlan !== 'pro'}
          >
            {hasTrial
              ? t('planSelection.pro.startTrial', { defaultValue: 'Start {{days}}-day free trial', days: TRIAL_DAYS })
              : t('planSelection.pro.getPlan', { defaultValue: 'Get {{plan}} for {{price}}', plan: PLAN_NAME, price: `$${proPrice}` })}
          </Button>
          <p className="auth-note" style={{ textAlign: 'center' }}>
            {hasTrial
              ? t('planSelection.pro.trialNote', {
                defaultValue: 'Card required, not charged for {{days}} days. {{guaranteeDays}}-day money-back guarantee.',
                days: TRIAL_DAYS,
                guaranteeDays: GUARANTEE_DAYS,
              })
              : t('planSelection.pro.saleNote', {
                defaultValue: 'Sale price, charged today. No free trial on sale pricing. {{guaranteeDays}}-day money-back guarantee.',
                guaranteeDays: GUARANTEE_DAYS,
              })}
          </p>
        </section>
      </div>

      <p className="auth-foot">
        {t('planSelection.legal.agree', { defaultValue: 'By continuing, you agree to our' })}{' '}
        <a href="/terms" target="_blank" rel="noopener noreferrer" className="sc-link">
          {t('planSelection.legal.terms', { defaultValue: 'Terms of Service' })}
        </a>{' '}
        {t('planSelection.legal.and', { defaultValue: 'and' })}{' '}
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="sc-link">
          {t('planSelection.legal.privacy', { defaultValue: 'Privacy Policy' })}
        </a>.
      </p>
    </AuthShell>
  );
}
