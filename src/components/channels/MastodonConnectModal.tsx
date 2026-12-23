import React, { useState } from 'react';
import { Modal, Stack, Box, Text, TextInput, Button, Group } from '@mantine/core';
import { IconBrandMastodon } from '@tabler/icons-react';
import { useThemeAwareColors } from '../../utils/themeHelpers';
import { validateMastodonInstance, cleanMastodonInstance } from '../../utils/validation/channelValidation';

/**
 * Shared Mastodon Connection Modal
 * Used by both Settings and Sidebar for consistent UX
 */
export interface MastodonConnectModalProps {
  opened: boolean;
  onClose: () => void;
  onConnect: (instance: string) => Promise<void>;
  loading?: boolean;
}

const MastodonConnectModal = ({
  opened,
  onClose,
  onConnect,
  loading = false,
}: MastodonConnectModalProps): JSX.Element => {
  const { platform, bg, text } = useThemeAwareColors();
  const [instance, setInstance] = useState<string>('');
  const [instanceError, setInstanceError] = useState<string>('');

  const popularInstances: string[] = ['mastodon.social', 'mas.to', 'fosstodon.org', 'hachyderm.io'];

  const handleConnect = async (): Promise<void> => {
    // Validate input
    const error = validateMastodonInstance(instance);
    if (error) {
      setInstanceError(error);
      return;
    }

    // Clean and call parent's connect handler
    const cleanedInstance = cleanMastodonInstance(instance);
    await onConnect(cleanedInstance);

    // Reset form on success
    setInstance('');
    setInstanceError('');
  };

  const handleClose = (): void => {
    // Reset form on close
    setInstance('');
    setInstanceError('');
    onClose();
  };

  const handleInstanceSelect = (selectedInstance: string): void => {
    setInstance(selectedInstance);
    setInstanceError('');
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
              background: platform.mastodon,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <IconBrandMastodon size={32} color="#fff" />
          </Box>
          <Text fw={600} size="lg">Connect Mastodon</Text>
          <Text size="xs" c="dimmed" ta="center">
            Enter just the server name, not your full username
          </Text>
        </Stack>

        {/* Form */}
        <Stack gap="sm">
          <TextInput
            placeholder="mastodon.social"
            value={instance}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              let value = e.target.value;
              // Auto-clean common mistakes
              value = value.replace(/^https?:\/\//, '').replace(/\/$/, '');
              setInstance(value);

              // Validate
              if (value.includes('@')) {
                setInstanceError('Enter only the server (e.g., mastodon.social)');
              } else {
                setInstanceError('');
              }
            }}
            error={instanceError}
            size="md"
            radius="md"
            disabled={loading}
            styles={{
              input: { textAlign: 'center' }
            }}
          />

          {/* Popular instances */}
          <Group gap={6} justify="center">
            {popularInstances.map((inst) => (
              <Box
                key={inst}
                onClick={() => !loading && handleInstanceSelect(inst)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  background: instance === inst ? platform.mastodon : bg.hover,
                  color: instance === inst ? '#fff' : text.secondary,
                  fontSize: 12,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  transition: 'all 0.15s ease',
                  opacity: loading ? 0.6 : 1,
                }}
              >
                {inst}
              </Box>
            ))}
          </Group>
        </Stack>

        {/* Actions */}
        <Stack gap="xs">
          <Button
            onClick={handleConnect}
            loading={loading}
            disabled={!instance.trim() || !!instanceError}
            fullWidth
            size="md"
            radius="md"
            color="violet"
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

export default MastodonConnectModal;
