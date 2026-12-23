import React, { useState } from 'react';
import { Modal, Stack, Box, Text, TextInput, PasswordInput, Button } from '@mantine/core';
import { IconCloud } from '@tabler/icons-react';
import { validateBlueskyHandle, validateBlueskyAppPassword } from '../../utils/validation/channelValidation';
import { useThemeAwareColors } from '../../utils/themeHelpers';

/**
 * Shared Bluesky Connection Modal
 * Used by both Settings and Sidebar for consistent UX
 */
export interface BlueskyConnectModalProps {
  opened: boolean;
  onClose: () => void;
  onConnect: (identifier: string, appPassword: string) => Promise<void>;
  loading?: boolean;
}

const BlueskyConnectModal = ({
  opened,
  onClose,
  onConnect,
  loading = false,
}: BlueskyConnectModalProps): JSX.Element => {
  const { platform } = useThemeAwareColors();
  const [identifier, setIdentifier] = useState<string>('');
  const [appPassword, setAppPassword] = useState<string>('');
  const [identifierError, setIdentifierError] = useState<string>('');
  const [passwordError, setPasswordError] = useState<string>('');

  const handleConnect = async (): Promise<void> => {
    // Validate inputs
    const handleError = validateBlueskyHandle(identifier);
    const passError = validateBlueskyAppPassword(appPassword);

    if (handleError) {
      setIdentifierError(handleError);
      return;
    }
    if (passError) {
      setPasswordError(passError);
      return;
    }

    // Call parent's connect handler
    await onConnect(identifier, appPassword);

    // Reset form on success
    setIdentifier('');
    setAppPassword('');
    setIdentifierError('');
    setPasswordError('');
  };

  const handleClose = (): void => {
    // Reset form on close
    setIdentifier('');
    setAppPassword('');
    setIdentifierError('');
    setPasswordError('');
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      centered
      size="sm"
      withCloseButton={false}
      padding="xl"
      radius="md"
    >
      <Stack gap="lg">
        {/* Header */}
        <Stack align="center" gap="xs">
          <Box
            style={{
              width: 56,
              height: 56,
              borderRadius: 12,
              background: platform.bluesky,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <IconCloud size={32} color="#fff" />
          </Box>
          <Text fw={600} size="lg">Connect Bluesky</Text>
          <Text size="xs" c="dimmed" ta="center">
            Use an App Password from Settings → Privacy → App Passwords
          </Text>
        </Stack>

        {/* Form */}
        <Stack gap="sm">
          <TextInput
            placeholder="username.bsky.social"
            value={identifier}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setIdentifier(e.target.value);
              setIdentifierError('');
            }}
            error={identifierError}
            size="md"
            radius="md"
            disabled={loading}
            styles={{
              input: { textAlign: 'center' }
            }}
          />

          <PasswordInput
            placeholder="App Password"
            value={appPassword}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setAppPassword(e.target.value);
              setPasswordError('');
            }}
            error={passwordError}
            size="md"
            radius="md"
            disabled={loading}
            styles={{
              input: { textAlign: 'center' }
            }}
          />
        </Stack>

        {/* Actions */}
        <Stack gap="xs">
          <Button
            onClick={handleConnect}
            loading={loading}
            fullWidth
            size="md"
            radius="md"
            color="blue"
          >
            Connect
          </Button>
          <Button
            variant="subtle"
            color="gray"
            onClick={handleClose}
            disabled={loading}
            fullWidth
            size="sm"
          >
            Cancel
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
};

export default BlueskyConnectModal;
