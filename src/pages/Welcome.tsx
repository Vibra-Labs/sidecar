import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Text,
  Button,
  Stack,
  Paper,
  Box,
  Modal,
  Group,
  Badge,
} from '@mantine/core';
import { IconLogout, IconCheck, IconSparkles } from '@tabler/icons-react';
import { useFirstTimeUser } from '../hooks/useFirstTimeUser';
import { useAccountConnection } from '../hooks/useAccountConnection';
import { getChannelsList } from '../constants/availableChannels';
import { celebrateFirstAccount } from '../utils/celebrations';
import analyticsService from '../services/analyticsService';
import {
  BlueskyConnectModal,
  MastodonConnectModal,
  TelegramConnectModal,
} from '../components/channels';
import BrandSetupWizard from '../components/BrandSetupWizard';
import { AuthShell } from '../components/AuthShell';
import { PlatformMark } from '../components/PlatformMark';

const Welcome = (): JSX.Element => {
  const { t } = useTranslation();
  const steps: string[] = [
    t('welcome.steps.connect', { defaultValue: 'Connect' }),
    t('welcome.steps.brandVoice', { defaultValue: 'Brand voice' }),
    t('welcome.steps.done', { defaultValue: 'Done' }),
  ];
  const navigate = useNavigate();
  const { markAsReturningUser } = useFirstTimeUser();
  const channels = getChannelsList();
  const [activeStep, setActiveStep] = useState<number>(0);
  const [brandWizardOpen, setBrandWizardOpen] = useState<boolean>(false);

  const handleConnected = useCallback((platform: string): void => {
    celebrateFirstAccount();
    markAsReturningUser();
    analyticsService.trackOnboardingCompleted(platform);
    setActiveStep(1);
  }, [markAsReturningUser]);

  const connection = useAccountConnection({ onConnected: handleConnected });

  // Track onboarding started on mount (deduplicated per session)
  useEffect(() => {
    const key = 'onboarding_started_tracked';
    if (!sessionStorage.getItem(key)) {
      analyticsService.trackOnboardingStarted();
      sessionStorage.setItem(key, '1');
    }
  }, []);

  const handleSkip = (): void => {
    analyticsService.trackOnboardingSkipped();
    markAsReturningUser();
    navigate('/app/dashboard');
  };

  const handleChannelClick = (channelId: string): void => {
    analyticsService.trackAccountConnectionStarted(channelId);
    connection.connectChannel(channelId);
  };

  return (
    <AuthShell width={560}>
      <ol className="auth-steps" aria-label={t('welcome.steps.label', { defaultValue: 'Setup progress' })}>
        {steps.map((label, index) => (
          <li
            key={label}
            className={`auth-step${index < activeStep ? ' is-done' : ''}`}
            aria-current={index === activeStep ? 'step' : undefined}
          >
            <span>
              <span className="sc-sr-only">
                {t('welcome.steps.position', {
                  defaultValue: 'Step {{current}} of {{total}}:',
                  current: index + 1,
                  total: steps.length,
                })}{' '}
              </span>
              {label}
            </span>
          </li>
        ))}
      </ol>

      <div className="sc-card auth-card auth-stack">
        {/* Step 1: Connect */}
        {activeStep === 0 && (
          <>
            <div>
              <h1 className="auth-title">{t('welcome.connect.title', { defaultValue: 'Connect your first account' })}</h1>
              <p className="auth-sub">
                {t('welcome.connect.subtitle', {
                  defaultValue: 'Pick the platform you post to most. You can add more later in Settings.',
                })}
              </p>
            </div>

            <div className="auth-tiles">
              {channels.map((channel) => (
                <button
                  key={channel.id}
                  type="button"
                  className="auth-tile"
                  onClick={() => handleChannelClick(channel.id)}
                  aria-label={t('welcome.connect.channel', { defaultValue: 'Connect {{name}}', name: channel.name })}
                >
                  <PlatformMark channelType={channel.id} />
                  <span className="auth-tile-name">{channel.name}</span>
                  <span className="auth-tile-desc">{channel.description}</span>
                </button>
              ))}
            </div>

            <Button variant="subtle" color="gray" size="sm" onClick={handleSkip} style={{ alignSelf: 'center' }}>
              {t('welcome.connect.skip', { defaultValue: 'Skip for now' })}
            </Button>
          </>
        )}

        {/* Step 2: Brand voice */}
        {activeStep === 1 && (
          <>
            <span className="auth-icon is-success" aria-hidden="true">
              <IconCheck size={24} />
            </span>
            <div>
              <h1 className="auth-title">{t('welcome.brand.title', { defaultValue: 'Account connected' })}</h1>
              <p className="auth-sub">
                {t('welcome.brand.subtitle', {
                  defaultValue: 'Tell Sidecar how your brand sounds so AI-written posts match your voice. It takes about two minutes.',
                })}
              </p>
            </div>
            <div className="auth-actions">
              <Button size="md" fullWidth leftSection={<IconSparkles size={18} />} onClick={() => setBrandWizardOpen(true)}>
                {t('welcome.brand.setUp', { defaultValue: 'Set up brand voice' })}
              </Button>
              <Button size="md" fullWidth variant="subtle" color="gray" onClick={() => setActiveStep(2)}>
                {t('welcome.brand.skip', { defaultValue: 'Skip this step' })}
              </Button>
            </div>
          </>
        )}

        {/* Step 3: Done */}
        {activeStep === 2 && (
          <>
            <div>
              <h1 className="auth-title">{t('welcome.done.title', { defaultValue: "You're all set" })}</h1>
              <p className="auth-sub">
                {t('welcome.done.subtitle', {
                  defaultValue: 'Next, write your first post. You can publish it now or schedule it for later.',
                })}
              </p>
            </div>
            <div className="auth-actions-row" style={{ justifyContent: 'flex-start' }}>
              <Button onClick={() => navigate('/app/create-post')}>
                {t('welcome.done.writePost', { defaultValue: 'Write your first post' })}
              </Button>
              <Button variant="default" onClick={() => navigate('/app/dashboard')}>
                {t('welcome.done.goToDashboard', { defaultValue: 'Go to dashboard' })}
              </Button>
            </div>
          </>
        )}
      </div>

      <BrandSetupWizard
        opened={brandWizardOpen}
        onClose={() => setBrandWizardOpen(false)}
        onComplete={() => setActiveStep(2)}
      />

      {/* Threads logout confirmation modal */}
      <Modal
        opened={connection.logoutModalOpen}
        onClose={() => connection.setLogoutModalOpen(false)}
        title={t('welcome.threadsModal.title', { defaultValue: 'Connect New Account' })}
        centered
        size="lg"
      >
        <Stack gap="lg">
          <Text size="sm" c="dimmed">
            {t('welcome.threadsModal.intro', {
              defaultValue: 'To connect a different Threads account, first log out of Instagram in your browser, then continue.',
            })}
          </Text>

          <Paper withBorder radius="md" p="md">
            <Group align="flex-start" wrap="nowrap" mb="xs">
              <Badge circle size="md" color="gray">1</Badge>
              <Box>
                <Text fw={600} size="sm" mb={4}>
                  {t('welcome.threadsModal.step1Title', { defaultValue: 'Log out of Instagram' })}
                </Text>
                <Text size="xs" c="dimmed" mb="sm">
                  {t('welcome.threadsModal.step1Desc', {
                    defaultValue: "Open Instagram's logout page to sign out of your current account.",
                  })}
                </Text>
                <Button
                  variant="default"
                  size="xs"
                  component="a"
                  href="https://www.instagram.com/accounts/logout/"
                  target="_blank"
                  rel="noopener noreferrer"
                  leftSection={<IconLogout size={14} />}
                >
                  {t('welcome.threadsModal.openLogout', { defaultValue: 'Open Logout Page' })}
                </Button>
              </Box>
            </Group>
          </Paper>

          <Paper withBorder radius="md" p="md">
            <Group align="flex-start" wrap="nowrap">
              <Badge circle size="md">2</Badge>
              <Box>
                <Text fw={600} size="sm" mb={4}>
                  {t('welcome.threadsModal.step2Title', { defaultValue: 'Continue with Threads' })}
                </Text>
                <Text size="xs" c="dimmed" mb="sm">
                  {t('welcome.threadsModal.step2Desc', {
                    defaultValue: 'Now log in with the Threads account you want to connect.',
                  })}
                </Text>
                <Button onClick={connection.handleContinueAuth} size="sm">
                  {t('welcome.threadsModal.continue', { defaultValue: 'Continue' })}
                </Button>
              </Box>
            </Group>
          </Paper>

          <Group justify="center" mt="xs">
            <Button variant="subtle" color="gray" size="xs" onClick={() => connection.setLogoutModalOpen(false)}>
              {t('welcome.threadsModal.cancel', { defaultValue: 'Cancel' })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Credential modals for Bluesky, Mastodon, Telegram */}
      <BlueskyConnectModal
        opened={connection.blueskyModalOpen}
        onClose={() => connection.setBlueskyModalOpen(false)}
        onConnect={connection.handleConnectBlueskyAccount}
        loading={connection.blueskyConnecting}
      />
      <MastodonConnectModal
        opened={connection.mastodonModalOpen}
        onClose={() => connection.setMastodonModalOpen(false)}
        onConnect={connection.handleConnectMastodonAccount}
        loading={connection.mastodonConnecting}
      />
      <TelegramConnectModal
        opened={connection.telegramModalOpen}
        onClose={() => connection.setTelegramModalOpen(false)}
        onConnect={connection.handleConnectTelegramAccount}
        loading={connection.telegramConnecting}
      />
    </AuthShell>
  );
};

export default Welcome;
