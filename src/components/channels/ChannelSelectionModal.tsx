import React from 'react';
import { Modal, SimpleGrid, Paper, Stack, Text, UnstyledButton } from '@mantine/core';
import {
  IconBrandThreads,
  IconCloud,
  IconBrandMastodon,
  IconBrandInstagram,
  IconBrandFacebook,
  IconBrandTelegram,
} from '@tabler/icons-react';
import { getChannelsList, AvailableChannel } from '../../constants/availableChannels';
import type { ChannelType } from '../../services/channelApi';
import type { ChannelLimits } from '../../hooks/useAccountConnection';

const ICONS: Record<string, typeof IconBrandThreads> = {
  IconBrandThreads,
  IconCloud,
  IconBrandMastodon,
  IconBrandInstagram,
  IconBrandFacebook,
  IconBrandTelegram,
};

/**
 * Shared Channel Selection Modal
 * Used by Settings, Dashboard and Sidebar to pick which platform to connect
 */
export interface ChannelSelectionModalProps {
  opened: boolean;
  onClose: () => void;
  onChannelSelect: (channelId: ChannelType) => void;
  /** Passed by Sidebar and Dashboard but not used by the modal. */
  limits?: ChannelLimits;
}

const ChannelSelectionModal = ({
  opened,
  onClose,
  onChannelSelect,
}: ChannelSelectionModalProps): JSX.Element => {
  const channels = getChannelsList();

  const handleChannelClick = (channel: AvailableChannel): void => {
    onClose();
    onChannelSelect(channel.id);
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={<Text fw={600}>Connect a channel</Text>}
      centered
      size="lg"
      radius="md"
    >
      <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="sm">
        {channels.map((channel) => {
          const Icon = ICONS[channel.icon] || IconBrandThreads;

          return (
            <UnstyledButton
              key={channel.id}
              onClick={() => handleChannelClick(channel)}
              aria-label={`Connect ${channel.name}`}
            >
              <Paper withBorder radius="md" p="md">
                <Stack align="center" gap={6}>
                  <Icon size={28} />
                  <Text fw={500} size="sm">{channel.name}</Text>
                  <Text size="xs" c="dimmed" ta="center">{channel.description}</Text>
                </Stack>
              </Paper>
            </UnstyledButton>
          );
        })}
      </SimpleGrid>
    </Modal>
  );
};

export default ChannelSelectionModal;
