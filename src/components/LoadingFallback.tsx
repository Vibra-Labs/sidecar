import React from 'react';
import { Center, Stack, Loader, Text } from '@mantine/core';

export interface LoadingFallbackProps {
  message?: string;
}

const LoadingFallback = ({ message = 'Loading...' }: LoadingFallbackProps): JSX.Element => (
  <Center style={{ minHeight: '60vh' }}>
    <Stack align="center" gap="sm">
      <Loader size="md" />
      <Text size="sm" c="dimmed">
        {message}
      </Text>
    </Stack>
  </Center>
);

export default LoadingFallback;
