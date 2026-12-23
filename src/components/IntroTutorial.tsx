import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal, Stack, Text, Group, Button, Box, ThemeIcon, Title } from '@mantine/core';
import { IconStack2, IconCalendarTime, IconChartLine } from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';

interface TutorialStep {
  id: string;
  icon: TablerIcon;
  title: string;
  description: string;
}

export interface IntroTutorialProps {
  opened: boolean;
  onClose: () => void;
  onComplete?: () => void;
  onCreatePost?: () => void;
}

const IntroTutorial = ({ opened, onClose, onComplete, onCreatePost }: IntroTutorialProps): JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { updateTutorialStatus } = useAuth();
  const [currentStep, setCurrentStep] = useState<number>(0);

  const steps: TutorialStep[] = [
    {
      id: 'welcome',
      icon: IconStack2,
      title: t('introTutorial.welcome.title', 'Welcome to Sidecar'),
      description: t(
        'introTutorial.welcome.description',
        'Sidecar schedules your posts to Threads, Instagram, Facebook, Bluesky, and Mastodon, then shows how they perform.'
      ),
    },
    {
      id: 'create',
      icon: IconCalendarTime,
      title: t('introTutorial.create.title', 'Write once, schedule anywhere'),
      description: t(
        'introTutorial.create.description',
        'Create a post, pick your accounts and a time, and Sidecar publishes it. Posts lives in the sidebar: your queue, calendar, and drafts.'
      ),
    },
    {
      id: 'ready',
      icon: IconChartLine,
      title: t('introTutorial.ready.title', 'Track what works'),
      description: t(
        'introTutorial.ready.description',
        'Analytics shows views and engagement for every post, so you can see what to do more of.'
      ),
    },
  ];

  const totalSteps = steps.length;
  const isLastStep = currentStep === totalSteps - 1;
  const step = steps[currentStep];

  const saveStatus = async (status: 'skipped' | 'complete'): Promise<void> => {
    try {
      await updateTutorialStatus(status);
    } catch (error) {
      console.error(`Failed to save tutorial status (${status}):`, error);
    }
  };

  const handleSkip = async (): Promise<void> => {
    await saveStatus('skipped');
    onClose();
  };

  const handleComplete = async (): Promise<void> => {
    await saveStatus('complete');
    onComplete?.();
    onClose();
  };

  const handleCreatePost = async (): Promise<void> => {
    await saveStatus('complete');
    onClose();
    if (onCreatePost) {
      onCreatePost();
    } else {
      navigate('/app/queue');
    }
  };

  return (
    <Modal opened={opened} onClose={handleSkip} size="md" centered withCloseButton={false} radius="md">
      <Stack gap="md" p="xs">
        <ThemeIcon size={44} radius="xl" variant="light">
          <step.icon size={22} />
        </ThemeIcon>

        <Box>
          <Title order={4} mb={6}>
            {step.title}
          </Title>
          <Text size="sm" c="dimmed">
            {step.description}
          </Text>
        </Box>

        <Group justify="space-between" mt="sm" wrap="wrap" gap="sm">
          <Group gap="sm">
            <Text size="xs" c="dimmed">
              {t('introTutorial.stepOf', 'Step {{current}} of {{total}}', {
                current: currentStep + 1,
                total: totalSteps,
              })}
            </Text>
            <Button variant="subtle" color="gray" size="compact-xs" onClick={handleSkip}>
              {t('introTutorial.skipTour', 'Skip tour')}
            </Button>
          </Group>

          <Group gap="xs">
            {currentStep > 0 && (
              <Button variant="default" size="sm" onClick={() => setCurrentStep(currentStep - 1)}>
                {t('introTutorial.back', 'Back')}
              </Button>
            )}
            {isLastStep ? (
              <>
                <Button variant="default" size="sm" onClick={handleComplete}>
                  {t('introTutorial.getStarted', 'Get started')}
                </Button>
                <Button size="sm" onClick={handleCreatePost}>
                  {t('introTutorial.ready.createPost', 'Create a post')}
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => setCurrentStep(currentStep + 1)}>
                {t('introTutorial.next', 'Next')}
              </Button>
            )}
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
};

export default IntroTutorial;
