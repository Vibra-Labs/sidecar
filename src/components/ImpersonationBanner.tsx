import React from 'react';
import { Alert, Group, Button, Text, Badge, Stack } from '@mantine/core';
import { IconShield, IconLogout, IconClock } from '@tabler/icons-react';
import { useImpersonation } from '../contexts/ImpersonationContext';
import { notifications } from '@mantine/notifications';

const ImpersonationBanner = (): JSX.Element | null => {
  const { isImpersonating, impersonationState, endImpersonation } = useImpersonation();

  if (!isImpersonating || !impersonationState) return null;

  const handleExit = async (): Promise<void> => {
    const confirmed = window.confirm(
      'Are you sure you want to exit impersonation mode? This will reload the page and return you to your admin account.'
    );

    if (!confirmed) return;

    notifications.show({
      title: 'Exiting Impersonation',
      message: 'Returning to admin view...',
      color: 'blue',
      icon: <IconLogout />,
    });

    await endImpersonation();
  };

  const expiresAt = new Date(impersonationState.expiresAt);
  const now = new Date();
  const minutesRemaining = Math.floor((expiresAt.getTime() - now.getTime()) / 1000 / 60);
  const subscriptionStatus = impersonationState.subscriptionStatus;

  return (
    <Alert
      icon={<IconShield size={20} />}
      title="Admin Impersonation Mode Active"
      color="orange"
      variant="filled"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 1000,
        borderRadius: 0,
        padding: '12px 20px',
      }}
    >
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Stack gap={4}>
          <Group gap="sm">
            <Text size="sm" fw={600} c="white">
              Viewing as: {impersonationState.targetEmail}
            </Text>
            <Badge color="yellow" variant="light" size="sm">
              {impersonationState.targetDisplayName || 'User'}
            </Badge>
            {Boolean(subscriptionStatus) && (
              <Badge
                color={subscriptionStatus === 'active' ? 'green' : 'gray'}
                variant="light"
                size="sm"
              >
                {String(subscriptionStatus)}
              </Badge>
            )}
          </Group>
          <Group gap="xs">
            <IconClock size={14} color="white" />
            <Text size="xs" c="white" opacity={0.9}>
              Session expires in {minutesRemaining} minutes
            </Text>
          </Group>
        </Stack>

        <Button
          onClick={handleExit}
          color="yellow"
          variant="white"
          size="sm"
          leftSection={<IconLogout size={16} />}
          styles={{
            root: {
              fontWeight: 600,
            },
          }}
        >
          Exit Impersonation
        </Button>
      </Group>
    </Alert>
  );
};

export default ImpersonationBanner;
