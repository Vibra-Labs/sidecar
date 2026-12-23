import React, { useState } from 'react';
import { Modal, Stack, Box, Paper, Text, TextInput, Button, SegmentedControl, List, ThemeIcon, Anchor } from '@mantine/core';
import { IconBrandTelegram, IconCheck } from '@tabler/icons-react';
import { validateTelegramBotToken, validateTelegramChannelId, parseTelegramChannelInput } from '../../utils/validation/channelValidation';
import { useThemeAwareColors } from '../../utils/themeHelpers';

/**
 * Shared Telegram Connection Modal
 * Used by both Settings and Sidebar for consistent UX
 * Supports both new bot setup and existing bot connection
 */
export interface TelegramConnectModalProps {
  opened: boolean;
  onClose: () => void;
  onConnect: (botToken: string, channelId: string) => Promise<void>;
  loading?: boolean;
}

const TelegramConnectModal = ({
  opened,
  onClose,
  onConnect,
  loading = false,
}: TelegramConnectModalProps): JSX.Element => {
  const { platform } = useThemeAwareColors();
  const [setupType, setSetupType] = useState<string>('existing');
  const [botToken, setBotToken] = useState<string>('');
  const [channelId, setChannelId] = useState<string>('');
  const [botTokenError, setBotTokenError] = useState<string>('');
  const [channelIdError, setChannelIdError] = useState<string>('');

  const handleConnect = async (): Promise<void> => {
    // Validate inputs
    const tokenError = validateTelegramBotToken(botToken);

    // Parse and validate channel ID
    const parsedChannelId = parseTelegramChannelInput(channelId);
    const idError = validateTelegramChannelId(parsedChannelId);

    if (tokenError) {
      setBotTokenError(tokenError);
      return;
    }
    if (idError) {
      setChannelIdError(idError);
      return;
    }

    // Call parent's connect handler with parsed channel ID
    await onConnect(botToken, parsedChannelId);

    // Reset form on success
    setBotToken('');
    setChannelId('');
    setBotTokenError('');
    setChannelIdError('');
  };

  const handleClose = (): void => {
    // Reset form on close
    setBotToken('');
    setChannelId('');
    setBotTokenError('');
    setChannelIdError('');
    setSetupType('existing');
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      centered
      size="md"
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
              background: platform.telegram,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <IconBrandTelegram size={32} color="#fff" />
          </Box>
          <Text fw={600} size="lg">Connect Telegram</Text>
          <Text size="xs" c="dimmed" ta="center">
            Choose to create a new bot or connect an existing one
          </Text>
        </Stack>

        {/* Setup Type Selector */}
        <SegmentedControl
          fullWidth
          value={setupType}
          onChange={setSetupType}
          data={[
            { label: 'Existing Bot', value: 'existing' },
            { label: 'New Bot Setup', value: 'new' },
          ]}
          color="cyan"
          radius="md"
        />

        {/* New Bot Setup Instructions */}
        {setupType === 'new' && (
          <Box>
            <List
              spacing="md"
              size="sm"
              center
              icon={
                <ThemeIcon color="cyan" size={24} radius="xl">
                  <IconCheck size={14} />
                </ThemeIcon>
              }
            >
              <List.Item>
                <Text size="sm">
                  Message{' '}
                  <Anchor href="https://t.me/BotFather" target="_blank" size="sm" fw={500}>
                    @BotFather
                  </Anchor>
                  {' '}on Telegram
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm">
                  Send <Text span c="cyan" fw={500}>/newbot</Text> and follow the prompts
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm">
                  Copy your bot token and add bot as admin to your channel
                </Text>
              </List.Item>
              <List.Item>
                <Text size="sm">
                  Switch to "Existing Bot" tab and paste your token
                </Text>
              </List.Item>
            </List>
          </Box>
        )}

        {/* Existing Bot Connection Form */}
        {setupType === 'existing' && (
          <Stack gap="md">
            <Paper withBorder radius="md" p="sm">
              <Text size="xs" fw={500} mb={4}>
                Quick Setup:
              </Text>
              <Text size="xs" c="dimmed" style={{ lineHeight: 1.6 }}>
                1. Get token from{' '}
                <Anchor href="https://t.me/BotFather" target="_blank" size="xs">
                  @BotFather
                </Anchor>
                {' '}→ <Text span fw={500}>/mybots</Text> → select bot → <Text span fw={500}>API Token</Text><br />
                2. Paste your channel <Text span fw={500}>@username</Text> or <Text span fw={500}>t.me/</Text> link<br />
                3. Add bot as admin to your channel
              </Text>
            </Paper>

            <Stack gap="sm">
              <TextInput
                placeholder="123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
                value={botToken}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setBotToken(e.target.value);
                  setBotTokenError('');
                }}
                error={botTokenError}
                size="md"
                radius="md"
                label="Bot Token"
                disabled={loading}
                styles={{
                  label: { fontSize: 12, fontWeight: 500, marginBottom: 4 }
                }}
              />

              <TextInput
                placeholder="@my_channel or https://t.me/my_channel"
                value={channelId}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setChannelId(e.target.value);
                  setChannelIdError('');
                }}
                error={channelIdError}
                size="md"
                radius="md"
                label="Channel @username or Link"
                disabled={loading}
                styles={{
                  label: { fontSize: 12, fontWeight: 500, marginBottom: 4 }
                }}
              />
            </Stack>

            <Button
              onClick={handleConnect}
              loading={loading}
              fullWidth
              size="md"
              radius="md"
              color="cyan"
            >
              Connect
            </Button>
          </Stack>
        )}

        {/* Cancel Button */}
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
    </Modal>
  );
};

export default TelegramConnectModal;
