import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Stack } from '@mantine/core';
import { useBilling } from '../contexts/BillingContext';
import { PLAN_NAME } from '../config/pricing';
import { SparkIcon, UpgradeBenefits } from './UpgradeModal';

export interface PremiumGateProps {
  children: React.ReactNode;
  feature?: string;
}

const PremiumGate = ({ children, feature = 'this feature' }: PremiumGateProps): JSX.Element | null => {
  const { isPremium, loading } = useBilling();
  const navigate = useNavigate();

  if (loading) {
    return null; // Let parent handle loading state
  }

  if (isPremium) {
    return <>{children}</>;
  }

  return (
    <section className="sc-card" style={{ padding: 24, maxWidth: 480, margin: '0 auto' }}>
      <Stack gap="md">
        <div className="sc-kicker">
          <SparkIcon />
          {PLAN_NAME}
        </div>
        <Stack gap={6}>
          <h2 className="up-prompt-title">{PLAN_NAME} plan required</h2>
          <p className="up-prompt-body">{`Upgrade to ${PLAN_NAME} to use ${feature}.`}</p>
        </Stack>
        <UpgradeBenefits />
        <div className="up-prompt-actions" style={{ justifyContent: 'flex-start' }}>
          <Button onClick={() => navigate('/app/upgrade')}>
            See plans
          </Button>
        </div>
      </Stack>
    </section>
  );
};

export default PremiumGate;
