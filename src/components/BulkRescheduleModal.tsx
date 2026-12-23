import React, { useState, useMemo, useEffect } from 'react';
import {
  Modal,
  Stack,
  Group,
  Text,
  Badge,
  Button,
  Paper,
  ScrollArea,
  Divider,
  Alert,
} from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import {
  IconCalendarTime,
  IconBrandThreads,
  IconCloud,
  IconAlertCircle,
  IconArrowRight,
} from '@tabler/icons-react';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeColors } from '../theme/colors';
import { CHANNEL_TYPES } from '../services/channelApi';
import { getAppLocale } from '../utils/locale';

/** A scheduled post as the reschedule preview reads it. */
export interface ReschedulePost {
  id: string;
  accountId?: string;
  accountHandle?: string;
  channelType?: string;
  content?: string;
  scheduledFor: string | number | Date;
}

export interface BulkRescheduleModalProps {
  opened: boolean;
  onClose: () => void;
  selectedPosts?: ReschedulePost[];
  onConfirm?: (postIds: string[], newScheduledFor: string) => Promise<void>;
  loading?: boolean;
}

interface ChannelIconProps {
  channelType?: string;
  size?: number;
}

// Channel icon component
const ChannelIcon = ({ channelType, size = 14 }: ChannelIconProps): JSX.Element => {
  switch (channelType) {
    case CHANNEL_TYPES.BLUESKY:
      return <IconCloud size={size} color="#0085ff" />;
    case CHANNEL_TYPES.THREADS:
    default:
      return <IconBrandThreads size={size} />;
  }
};

// Get channel color
const getChannelColor = (channelType?: string): string => {
  switch (channelType) {
    case CHANNEL_TYPES.BLUESKY:
      return 'blue';
    case CHANNEL_TYPES.THREADS:
    default:
      return 'dark';
  }
};

// Earliest scheduled time among selected posts, or tomorrow at 9 AM
const getInitialDateTime = (selectedPosts: ReschedulePost[]): Date => {
  if (selectedPosts.length > 0) {
    return selectedPosts.reduce((min, post) => {
      const postDate = new Date(post.scheduledFor);
      return postDate < min ? postDate : min;
    }, new Date(selectedPosts[0].scheduledFor));
  }
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow;
};

const BulkRescheduleModal = ({
  opened,
  onClose,
  selectedPosts = [],
  onConfirm,
  loading = false,
}: BulkRescheduleModalProps): JSX.Element => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);

  const [newDateTime, setNewDateTime] = useState<Date>(() => getInitialDateTime(selectedPosts));

  // The modal stays mounted between opens, so re-seed the picker each time it opens
  useEffect(() => {
    if (opened) {
      setNewDateTime(getInitialDateTime(selectedPosts));
    }
  }, [opened, selectedPosts]);

  // Preview of changes
  const changes = useMemo(() => {
    return selectedPosts.map(post => ({
      id: post.id,
      accountHandle: post.accountHandle,
      channelType: post.channelType,
      oldTime: new Date(post.scheduledFor),
      newTime: newDateTime,
      content: post.content?.substring(0, 50) + ((post.content?.length ?? 0) > 50 ? '...' : ''),
    }));
  }, [selectedPosts, newDateTime]);

  // Check if new time is in the past
  const isInPast = newDateTime < new Date();

  // Count unique accounts
  const uniqueAccounts = new Set(selectedPosts.map(p => p.accountId)).size;

  const handleConfirm = async (): Promise<void> => {
    if (onConfirm) {
      const postIds = selectedPosts.map(p => p.id);
      await onConfirm(postIds, newDateTime.toISOString());
    }
  };

  const formatTime = (date: Date): string => {
    return date.toLocaleString(getAppLocale(), {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      closeOnClickOutside={!loading}
      closeOnEscape={!loading}
      withCloseButton={!loading}
      title={
        <Group gap="sm">
          <IconCalendarTime size={20} />
          <Text fw={600}>Reschedule {selectedPosts.length} Post{selectedPosts.length !== 1 ? 's' : ''}</Text>
        </Group>
      }
      size="lg"
      centered
    >
      <Stack gap="md">
        {/* Summary */}
        <Paper
          p="md"
          radius="md"
          style={{
            backgroundColor: colorScheme === 'dark' ? 'rgba(139, 92, 246, 0.1)' : 'rgba(139, 92, 246, 0.05)',
            border: '1px solid var(--mantine-color-violet-3)',
          }}
        >
          <Group gap="lg">
            <Stack gap={4}>
              <Text size="xs" c="dimmed" tt="uppercase">Posts</Text>
              <Text size="xl" fw={700}>{selectedPosts.length}</Text>
            </Stack>
            <Divider orientation="vertical" />
            <Stack gap={4}>
              <Text size="xs" c="dimmed" tt="uppercase">Accounts</Text>
              <Text size="xl" fw={700}>{uniqueAccounts}</Text>
            </Stack>
          </Group>
        </Paper>

        {/* New date/time picker */}
        <Stack gap="xs">
          <Text size="sm" fw={500}>New Date & Time</Text>
          <DateTimePicker
            value={newDateTime}
            // Not clearable, so the picker always reports a date
            onChange={(value: Date | null) => setNewDateTime(value as Date)}
            placeholder="Select new date and time"
            minDate={new Date(new Date().setHours(0, 0, 0, 0))}
            size="md"
            clearable={false}
            valueFormat="MMM D, YYYY h:mm A"
          />
          {isInPast && (
            <Alert color="yellow" icon={<IconAlertCircle size={16} />}>
              <Text size="sm">Selected time is in the past. Please choose a future time.</Text>
            </Alert>
          )}
        </Stack>

        <Divider label="Preview Changes" labelPosition="center" />

        {/* Changes preview */}
        <ScrollArea h={250}>
          <Stack gap="sm">
            {changes.map((change, idx) => (
              <Paper
                key={change.id}
                p="sm"
                radius="md"
                style={{
                  backgroundColor: themeColors.background.card,
                  border: `1px solid ${themeColors.border.primary}`,
                }}
              >
                <Group justify="space-between" wrap="nowrap">
                  <Group gap="sm" wrap="nowrap" style={{ flex: 1, minWidth: 0 }}>
                    <Badge
                      color={getChannelColor(change.channelType)}
                      variant="filled"
                      size="sm"
                      leftSection={<ChannelIcon channelType={change.channelType} size={10} />}
                    >
                      @{change.accountHandle || 'Unknown'}
                    </Badge>
                    <Text size="xs" c="dimmed" truncate style={{ flex: 1 }}>
                      {change.content}
                    </Text>
                  </Group>
                </Group>
                <Group gap="xs" mt="xs" wrap="nowrap">
                  <Badge variant="light" color="gray" size="sm">
                    {formatTime(change.oldTime)}
                  </Badge>
                  <IconArrowRight size={14} color="var(--mantine-color-violet-5)" />
                  <Badge variant="filled" color="violet" size="sm">
                    {formatTime(change.newTime)}
                  </Badge>
                </Group>
              </Paper>
            ))}
          </Stack>
        </ScrollArea>

        {/* Actions */}
        <Group justify="flex-end" mt="md">
          <Button variant="subtle" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            color="violet"
            onClick={handleConfirm}
            loading={loading}
            disabled={isInPast}
            leftSection={<IconCalendarTime size={16} />}
          >
            Reschedule {selectedPosts.length} Post{selectedPosts.length !== 1 ? 's' : ''}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};

export default BulkRescheduleModal;
