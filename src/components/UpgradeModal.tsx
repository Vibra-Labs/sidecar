import React, { useEffect } from 'react';
import { Modal, Stack, Button } from '@mantine/core';
import { useNavigate } from 'react-router-dom';
import analyticsService from '../services/analyticsService';
import { FREE_LIMITS, PLAN_NAME, PRO_LIMITS, TRIAL_DAYS } from '../config/pricing';
import './UpgradeModal.css';

interface LimitCopy {
  title: string;
  body: string;
}

// Copy for each free-plan ceiling. Keys match analytics limit names.
const LIMIT_COPY: Record<string, LimitCopy> = {
  scheduledPosts: {
    title: 'Your queue is full',
    body: `The Free plan holds ${FREE_LIMITS.scheduledPosts} posts queued at a time. ${PLAN_NAME} removes the cap so you can plan weeks ahead.`,
  },
  aiPosts: {
    title: 'Out of AI ideas this month',
    body: `Free includes ${FREE_LIMITS.aiPostsPerMonth} AI post ideas a month. ${PLAN_NAME} gives you ${PRO_LIMITS.aiPostsPerMonth}.`,
  },
  analyses: {
    title: 'Out of AI analyses this month',
    body: `Free includes ${FREE_LIMITS.analysesPerMonth} AI analyses a month. ${PLAN_NAME} gives you ${PRO_LIMITS.analysesPerMonth}.`,
  },
  accounts: {
    title: 'Account limit reached',
    body: `Free connects one account per platform. ${PLAN_NAME} lets you connect up to three.`,
  },
  media: {
    title: 'Media library is full',
    body: `Free stores ${FREE_LIMITS.mediaItems} media items. ${PLAN_NAME} has no limit.`,
  },
};

// The handful of reasons to upgrade, shown in compact upgrade prompts
export const UPGRADE_BENEFITS: string[] = [
  'Unlimited scheduled posts',
  `${PRO_LIMITS.aiPostsPerMonth} AI post ideas a month`,
  `${PRO_LIMITS.analysesPerMonth} AI performance analyses a month`,
  'Full analytics history',
];

export const SparkIcon = (): JSX.Element => (
  <svg className="sc-spark" viewBox="0 0 16 16" aria-hidden="true">
    <path fill="currentColor" d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z" />
  </svg>
);

export const UpgradeBenefits = (): JSX.Element => (
  <ul className="up-checks">
    {UPGRADE_BENEFITS.map((benefit) => <li key={benefit}>{benefit}</li>)}
  </ul>
);

/**
 * Shown at the moment a free user hits a plan ceiling. Never disable the action that
 * leads here; open this instead so the user always sees why and what to do.
 */
export interface UpgradeModalProps {
  opened: boolean;
  onClose: () => void;
  /** Which free-plan ceiling was hit (a LIMIT_COPY key, e.g. 'scheduledPosts'). */
  limit?: string;
}

export default function UpgradeModal({ opened, onClose, limit = 'scheduledPosts' }: UpgradeModalProps): JSX.Element {
  const navigate = useNavigate();
  const copy = LIMIT_COPY[limit] || LIMIT_COPY.scheduledPosts;

  useEffect(() => {
    if (opened) {
      analyticsService.trackPaywallHit?.(limit);
    }
  }, [opened, limit]);

  const handleUpgrade = (): void => {
    onClose();
    navigate('/app/upgrade');
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      withCloseButton={false}
      radius="lg"
      aria-labelledby="upgrade-modal-title"
    >
      <Stack gap="md" p={4}>
        <div className="sc-kicker">
          <SparkIcon />
          {PLAN_NAME}
        </div>
        <Stack gap={6}>
          <h2 id="upgrade-modal-title" className="up-prompt-title">{copy.title}</h2>
          <p className="up-prompt-body">{copy.body}</p>
        </Stack>
        <UpgradeBenefits />
        <div className="up-prompt-actions">
          <Button variant="default" onClick={onClose}>
            Not now
          </Button>
          <Button onClick={handleUpgrade}>
            Start {TRIAL_DAYS}-day free trial
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}
