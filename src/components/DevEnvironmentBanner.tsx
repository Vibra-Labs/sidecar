import React, { useState, useEffect } from 'react';
import { Alert, Text, Group, CloseButton } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { isDevelopmentEnvironment } from '../utils/environment';

const DevEnvironmentBanner = (): JSX.Element | null => {
  const [dismissed, setDismissed] = useState<boolean>(false);

  useEffect(() => {
    // Check if banner was dismissed this session
    const wasDismissed = sessionStorage.getItem('devBannerDismissed');
    if (wasDismissed === 'true') {
      setDismissed(true);
    }
  }, []);

  if (!isDevelopmentEnvironment() || dismissed) {
    return null;
  }

  const handleDismiss = (): void => {
    sessionStorage.setItem('devBannerDismissed', 'true');
    setDismissed(true);
  };

  return (
    <Alert
      icon={<IconAlertTriangle size={16} />}
      color="orange"
      variant="filled"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 1000,
        borderRadius: 0,
        textAlign: 'center',
      }}
    >
      <Group justify="center" gap="xs" style={{ position: 'relative' }}>
        <Text size="sm" fw={700} c="white">
          DEV
        </Text>
        <Text size="sm" c="white">
          Testing site - Admin only
        </Text>
        <CloseButton
          size="sm"
          color="white"
          variant="transparent"
          onClick={handleDismiss}
          style={{ position: 'absolute', right: -8 }}
          aria-label="Dismiss banner"
        />
      </Group>
    </Alert>
  );
};

export default DevEnvironmentBanner;
