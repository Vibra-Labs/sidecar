import React, { useState } from 'react';
import { Text, Group, Button, Alert } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { useBilling } from '../contexts/BillingContext';
import { useNavigate } from 'react-router-dom';
import billingService from '../services/billingService';
import { ANNUAL_MONTHLY_EQUIVALENT, ANNUAL_PRICE, MONTHLY_PRICE, PLAN_NAME } from '../config/pricing';
import { getSubscriptionTone } from '../utils/settingsHelpers';
import { getAppLocale } from '../utils/locale';

interface PlanDetails {
  period: 'Annual' | 'Monthly' | 'Free';
  cost: string;
  monthlyCost: string;
}

// Helper to determine billing period and cost from plan name
const getPlanDetails = (planName?: string | null): PlanDetails => {
  const planLc = (planName || '').toLowerCase();

  if (planLc.includes('annual') || planLc.includes('yearly')) {
    return {
      period: 'Annual',
      cost: `$${ANNUAL_PRICE}/year`,
      monthlyCost: `$${ANNUAL_MONTHLY_EQUIVALENT}/mo equivalent`,
    };
  } else if (planLc.includes('professional') || planLc.includes('monthly')) {
    return {
      period: 'Monthly',
      cost: `$${MONTHLY_PRICE}/month`,
      monthlyCost: `$${MONTHLY_PRICE}/mo`,
    };
  }

  return {
    period: 'Free',
    cost: '$0',
    monthlyCost: '$0',
  };
};

// Format status for display
const formatStatus = (status?: string | null): string => {
  const statusMap: Record<string, string> = {
    'active': 'Active',
    'trialing': 'Trial',
    'past_due': 'Past Due',
    'canceled': 'Canceled',
    'incomplete': 'Incomplete',
    'incomplete_expired': 'Expired',
    'unpaid': 'Unpaid',
  };
  return statusMap[(status || '').toLowerCase()] || status || 'Inactive';
};

export interface BillingStatusProps {
  showDetails?: boolean;
}

const BillingStatus = ({ showDetails = false }: BillingStatusProps): JSX.Element => {
  const { subscription, loading, isPremium, isBetaUser } = useBilling();
  const navigate = useNavigate();
  const [portalLoading, setPortalLoading] = useState<boolean>(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const isPastDue = (subscription?.status || '').toLowerCase() === 'past_due';

  const handleUpdatePayment = async (): Promise<void> => {
    setPortalLoading(true);
    setPortalError(null);
    try {
      const { url } = await billingService.createPortalSession();
      window.location.href = url as string;
    } catch (error) {
      console.error('Failed to open billing portal:', error);
      setPortalError('Could not open the billing portal. Please try again.');
    } finally {
      setPortalLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="sc-card" style={{ padding: 20 }}>
        <Text fz={13} c="dimmed">Loading subscription...</Text>
      </div>
    );
  }

  if (!showDetails && isPremium) {
    return <span className="sc-badge sc-badge-success">{PLAN_NAME}</span>;
  }

  const planDetails = getPlanDetails(subscription?.plan);
  const displayStatus = formatStatus(subscription?.status);
  const hasStripeSubscription = Boolean(subscription?.status) && (subscription?.status || '').toLowerCase() !== 'inactive';
  const currentPeriodEnd = subscription?.currentPeriodEnd as string | number | Date | undefined;
  const mutedText: React.CSSProperties = { margin: 0, fontSize: 13, lineHeight: '20px', color: 'var(--ink-muted)' };

  return (
    <section className="sc-card" aria-labelledby="billing-plan-name" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Group justify="space-between" align="flex-start" wrap="wrap" gap={12}>
        <div style={{ minWidth: 0 }}>
          <p className="sc-label" style={{ margin: 0, color: 'var(--ink-muted)' }}>Current plan</p>
          <h2 id="billing-plan-name" style={{ margin: '2px 0 0', fontSize: 20, lineHeight: '28px', fontWeight: 650, color: 'var(--ink)' }}>
            {isPremium ? PLAN_NAME : 'Free'}
          </h2>
          {showDetails && isPremium && (
            <p style={mutedText}>
              {planDetails.cost} · {planDetails.period} billing
              {planDetails.period === 'Annual' ? ` (${planDetails.monthlyCost})` : ''}
            </p>
          )}
        </div>
        {showDetails && subscription?.status && (
          <span className={`sc-badge sc-badge-${getSubscriptionTone(subscription.status)}`}>{displayStatus}</span>
        )}
      </Group>

      {showDetails && Boolean(currentPeriodEnd) && isPremium && (
        <p style={mutedText}>
          Next billing date: {new Date(currentPeriodEnd as string | number | Date).toLocaleDateString(getAppLocale(), {
            month: 'long',
            day: 'numeric',
            year: 'numeric'
          })}
        </p>
      )}
      {showDetails && isBetaUser && <p style={mutedText}>You have beta access.</p>}

      {isPastDue && (
        <Alert color="orange" icon={<IconAlertCircle size={16} />} title="Payment failed">
          <Text fz={13} mb={8}>
            Your last payment did not go through. Update your payment method to keep your plan.
          </Text>
          <Button color="orange" onClick={handleUpdatePayment} loading={portalLoading}>
            Update payment method
          </Button>
        </Alert>
      )}

      {portalError && (
        <p role="alert" style={{ margin: 0, fontSize: 13, lineHeight: '20px', color: 'var(--danger)' }}>{portalError}</p>
      )}

      {!isPremium && (
        <Group>
          <Button onClick={() => navigate('/app/upgrade')}>
            See {PLAN_NAME} plan
          </Button>
        </Group>
      )}

      {showDetails && isPremium && hasStripeSubscription && !isPastDue && (
        <Group>
          <Button variant="default" onClick={handleUpdatePayment} loading={portalLoading}>
            Manage billing
          </Button>
        </Group>
      )}
    </section>
  );
};

export default BillingStatus;
