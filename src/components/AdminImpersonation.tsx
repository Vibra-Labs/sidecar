import React, { useState, useEffect } from 'react';
import {
  Card,
  TextInput,
  Button,
  Group,
  Stack,
  Text,
  Badge,
  Alert,
  Divider,
  Textarea,
  Table,
  ActionIcon,
  Tooltip,
  Code,
  CopyButton,
} from '@mantine/core';
import {
  IconSearch,
  IconUser,
  IconLogout,
  IconAlertCircle,
  IconCheck,
  IconCopy,
  IconShield,
  IconEye,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useNavigate } from 'react-router-dom';
import { getThemeColors } from '../theme/colors';
import { useTheme } from '../contexts/ThemeContext';
import { useImpersonation, ImpersonationUserInfo } from '../contexts/ImpersonationContext';
import adminService from '../services/adminService';
import type { BrandProfile } from '../services/api';
import { getAppLocale } from '../utils/locale';

interface AdminUserAccount {
  platform?: string;
  handle?: string;
  username?: string;
}

/** User returned by the admin email lookup. */
interface AdminUserInfo extends ImpersonationUserInfo {
  accounts?: AdminUserAccount[];
  brandProfile?: (BrandProfile & { brandName?: string; tone?: string; writingStyle?: string }) | null;
  subscriptionStatus?: string;
}

interface ImpersonationSession {
  sessionId: string;
  targetEmail?: string;
  createdAt: string;
  expiresAt: string;
}

const getErrorMessage = (error: unknown): string | undefined =>
  error instanceof Error ? error.message : undefined;

const AdminImpersonation = (): JSX.Element => {
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const navigate = useNavigate();
  const { startImpersonation, isImpersonating } = useImpersonation();

  const [email, setEmail] = useState<string>('');
  const [searching, setSearching] = useState<boolean>(false);
  const [userInfo, setUserInfo] = useState<AdminUserInfo | null>(null);
  const [reason, setReason] = useState<string>('Testing AI content generation');
  const [impersonating, setImpersonating] = useState<boolean>(false);
  const [activeSessions, setActiveSessions] = useState<ImpersonationSession[]>([]);

  useEffect(() => {
    loadActiveSessions();
  }, []);

  const loadActiveSessions = async (): Promise<void> => {
    try {
      const result = await adminService.getActiveSessions();
      setActiveSessions((result.sessions as ImpersonationSession[] | undefined) || []);
    } catch (error) {
      console.error('Failed to load active sessions:', error);
    }
  };

  const handleSearch = async (): Promise<void> => {
    if (!email.trim()) {
      notifications.show({
        title: 'Email Required',
        message: 'Please enter a user email address',
        color: 'orange',
        icon: <IconAlertCircle />,
      });
      return;
    }

    setSearching(true);
    setUserInfo(null);

    try {
      const result = (await adminService.searchUserByEmail(email.trim())) as unknown as AdminUserInfo;
      setUserInfo(result);

      notifications.show({
        title: 'User Found',
        message: `Found user: ${result.email}`,
        color: 'green',
        icon: <IconCheck />,
      });
    } catch (error) {
      console.error('Search error details:', error);

      let errorMessage = getErrorMessage(error) || 'Could not find user with that email';

      // Check if it's a deployment issue
      if (errorMessage.includes('<!DOCTYPE') || errorMessage.includes('not valid JSON')) {
        errorMessage = 'API endpoint not available. The Cloud Functions may need to be deployed. Please run: cd functions && firebase deploy --only functions';
      }

      notifications.show({
        title: 'Search Failed',
        message: errorMessage,
        color: 'red',
        icon: <IconAlertCircle />,
        autoClose: 10000,
      });
    } finally {
      setSearching(false);
    }
  };

  const handleStartImpersonation = async (): Promise<void> => {
    if (!userInfo) return;

    setImpersonating(true);

    try {
      // Start impersonation using context
      await startImpersonation(userInfo, reason);

      notifications.show({
        title: 'Impersonation Started',
        message: `Switching to ${userInfo.email}'s view...`,
        color: 'blue',
        icon: <IconShield />,
        autoClose: 3000,
      });

      // Navigate to dashboard to show user's full view
      setTimeout(() => {
        navigate('/app/dashboard');
      }, 1000);
    } catch (error) {
      console.error('Failed to start impersonation:', error);
      notifications.show({
        title: 'Failed to Start Impersonation',
        message: getErrorMessage(error),
        color: 'red',
        icon: <IconAlertCircle />,
      });
      setImpersonating(false);
    }
  };

  const handleEndSession = async (sessionId: string): Promise<void> => {
    try {
      await adminService.endImpersonationSession(sessionId);

      await loadActiveSessions();

      notifications.show({
        title: 'Session Ended',
        message: 'Impersonation session has been terminated',
        color: 'green',
        icon: <IconCheck />,
      });
    } catch (error) {
      console.error('Failed to end impersonation session:', error);
      notifications.show({
        title: 'Failed to End Session',
        message: getErrorMessage(error),
        color: 'red',
        icon: <IconAlertCircle />,
      });
    }
  };

  return (
    <Stack gap="lg">
      {/* Active Sessions Warning */}
      {activeSessions.length > 0 && (
        <Alert
          icon={<IconShield />}
          title="Active Impersonation Sessions"
          color="blue"
          variant="light"
        >
          You have {activeSessions.length} active impersonation session(s). Remember to end them when done.
        </Alert>
      )}

      {/* Search User */}
      <Card
        padding="lg"
        radius="md"
        style={{
          backgroundColor: themeColors.background.card,
          borderColor: themeColors.border.primary,
          border: `1px solid ${themeColors.border.primary}`,
        }}
      >
        <Stack gap="md">
          <Group align="center">
            <IconUser size={24} />
            <Text size="lg" fw={600} c={themeColors.text.primary}>
              Search User by Email
            </Text>
          </Group>

          <Group align="flex-end">
            <TextInput
              placeholder="user@example.com"
              value={email}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
              onKeyPress={(e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && handleSearch()}
              leftSection={<IconSearch size={16} />}
              style={{ flex: 1 }}
              styles={{
                input: {
                  backgroundColor: themeColors.background.secondary,
                  borderColor: themeColors.border.primary,
                  color: themeColors.text.primary,
                },
              }}
            />
            <Button
              onClick={handleSearch}
              loading={searching}
              leftSection={<IconSearch size={16} />}
            >
              Search
            </Button>
          </Group>
        </Stack>
      </Card>

      {/* User Info & Impersonation */}
      {userInfo && (
        <Card
          padding="lg"
          radius="md"
          style={{
            backgroundColor: themeColors.background.card,
            borderColor: themeColors.border.primary,
            border: `1px solid ${themeColors.border.primary}`,
          }}
        >
          <Stack gap="md">
            <Text size="lg" fw={600} c={themeColors.text.primary}>
              User Information
            </Text>

            <Stack gap="xs">
              <Group>
                <Text c={themeColors.text.secondary} fw={500}>Email:</Text>
                <Text c={themeColors.text.primary}>{userInfo.email}</Text>
              </Group>

              <Group>
                <Text c={themeColors.text.secondary} fw={500}>User ID:</Text>
                <Code c={themeColors.text.primary}>{userInfo.userId}</Code>
                <CopyButton value={userInfo.userId}>
                  {({ copied, copy }) => (
                    <Tooltip label={copied ? 'Copied' : 'Copy'}>
                      <ActionIcon onClick={copy} variant="subtle">
                        {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                      </ActionIcon>
                    </Tooltip>
                  )}
                </CopyButton>
              </Group>

              <Group>
                <Text c={themeColors.text.secondary} fw={500}>Display Name:</Text>
                <Text c={themeColors.text.primary}>{userInfo.displayName}</Text>
              </Group>

              <Group>
                <Text c={themeColors.text.secondary} fw={500}>Subscription:</Text>
                <Badge color={userInfo.subscriptionStatus === 'active' ? 'green' : 'gray'}>
                  {userInfo.subscriptionStatus}
                </Badge>
              </Group>

              {userInfo.accounts && userInfo.accounts.length > 0 && (
                <>
                  <Text c={themeColors.text.secondary} fw={500}>Connected Accounts:</Text>
                  <Stack gap="xs" pl="md">
                    {userInfo.accounts.map((account, idx) => (
                      <Group key={idx}>
                        <Badge variant="light">{account.platform || 'Threads'}</Badge>
                        <Text size="sm" c={themeColors.text.primary}>
                          @{account.handle || account.username || 'Unknown'}
                        </Text>
                      </Group>
                    ))}
                  </Stack>
                </>
              )}

              {userInfo.brandProfile && (
                <>
                  <Divider />
                  <Text c={themeColors.text.secondary} fw={500}>Brand Profile:</Text>
                  <Stack gap="xs" pl="md">
                    {userInfo.brandProfile.brandName && (
                      <Text size="sm" c={themeColors.text.primary}>
                        Brand: {userInfo.brandProfile.brandName}
                      </Text>
                    )}
                    {userInfo.brandProfile.tone && (
                      <Text size="sm" c={themeColors.text.primary}>
                        Tone: {userInfo.brandProfile.tone}
                      </Text>
                    )}
                    {userInfo.brandProfile.writingStyle && (
                      <Text size="sm" c={themeColors.text.primary}>
                        Style: {userInfo.brandProfile.writingStyle}
                      </Text>
                    )}
                  </Stack>
                </>
              )}
            </Stack>

            <Divider />

            <Stack gap="md">
              <Textarea
                label="Reason for Impersonation"
                placeholder="e.g., Testing AI content generation"
                value={reason}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setReason(e.target.value)}
                minRows={2}
                styles={{
                  input: {
                    backgroundColor: themeColors.background.secondary,
                    borderColor: themeColors.border.primary,
                    color: themeColors.text.primary,
                  },
                  label: {
                    color: themeColors.text.primary,
                  },
                }}
              />

              <Button
                onClick={handleStartImpersonation}
                loading={impersonating}
                disabled={isImpersonating}
                color="blue"
                size="md"
                leftSection={isImpersonating ? <IconCheck size={16} /> : <IconEye size={16} />}
                fullWidth
              >
                {isImpersonating
                  ? 'Already Impersonating Another User'
                  : 'View as This User'}
              </Button>

              {isImpersonating && (
                <Alert
                  icon={<IconAlertCircle />}
                  title="Already Impersonating"
                  color="orange"
                  variant="light"
                >
                  <Text size="sm">
                    You're currently viewing as another user. Exit that session first before starting a new one.
                  </Text>
                </Alert>
              )}
            </Stack>
          </Stack>
        </Card>
      )}

      {/* Active Sessions List */}
      {activeSessions.length > 0 && (
        <Card
          padding="lg"
          radius="md"
          style={{
            backgroundColor: themeColors.background.card,
            borderColor: themeColors.border.primary,
            border: `1px solid ${themeColors.border.primary}`,
          }}
        >
          <Stack gap="md">
            <Text size="lg" fw={600} c={themeColors.text.primary}>
              Active Impersonation Sessions
            </Text>

            <Table
              styles={{
                table: {
                  backgroundColor: themeColors.background.card,
                },
                th: {
                  color: themeColors.text.primary,
                  backgroundColor: themeColors.background.secondary,
                },
                td: {
                  color: themeColors.text.primary,
                },
              }}
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Target User</Table.Th>
                  <Table.Th>Created</Table.Th>
                  <Table.Th>Expires</Table.Th>
                  <Table.Th>Actions</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {activeSessions.map((session) => (
                  <Table.Tr key={session.sessionId}>
                    <Table.Td>{session.targetEmail}</Table.Td>
                    <Table.Td>{new Date(session.createdAt).toLocaleString(getAppLocale())}</Table.Td>
                    <Table.Td>{new Date(session.expiresAt).toLocaleString(getAppLocale())}</Table.Td>
                    <Table.Td>
                      <Button
                        onClick={() => handleEndSession(session.sessionId)}
                        color="red"
                        variant="light"
                        size="xs"
                        leftSection={<IconLogout size={14} />}
                      >
                        End
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Stack>
        </Card>
      )}

      {/* Usage Instructions */}
      <Card
        padding="lg"
        radius="md"
        style={{
          backgroundColor: themeColors.background.card,
          borderColor: themeColors.border.primary,
          border: `1px solid ${themeColors.border.primary}`,
        }}
      >
        <Stack gap="md">
          <Text size="lg" fw={600} c={themeColors.text.primary}>
            How to Use Impersonation
          </Text>

          <Stack gap="xs">
            <Text size="sm" c={themeColors.text.primary}>
              1. <strong>Search</strong> for a user by their email address
            </Text>
            <Text size="sm" c={themeColors.text.primary}>
              2. <strong>Review</strong> their account info, connected accounts, and brand profile
            </Text>
            <Text size="sm" c={themeColors.text.primary}>
              3. <strong>Enter</strong> a reason for impersonation (logged for audit)
            </Text>
            <Text size="sm" c={themeColors.text.primary}>
              4. <strong>Click "View as This User"</strong> - You'll be redirected to their dashboard
            </Text>
            <Text size="sm" c={themeColors.text.primary}>
              5. <strong>Fully immerse</strong> - See their exact view: stats, content, settings, everything
            </Text>
            <Text size="sm" c={themeColors.text.primary}>
              6. <strong>Test AI generation</strong> - Goes to Queue, generate content with their Brand Profile
            </Text>
            <Text size="sm" c={themeColors.text.primary}>
              7. <strong>Exit anytime</strong> - Click the orange banner at the top to return to your admin view
            </Text>
            <Text size="sm" c={themeColors.text.primary}>
              8. <strong>Auto-expires</strong> in 1 hour for security
            </Text>
          </Stack>

          <Alert icon={<IconAlertCircle />} color="yellow" variant="light">
            <Text size="sm">
              <strong>Note:</strong> All impersonation actions are logged for security and audit purposes.
              Only use this feature for legitimate testing and support purposes.
            </Text>
          </Alert>
        </Stack>
      </Card>
    </Stack>
  );
};

export default AdminImpersonation;
