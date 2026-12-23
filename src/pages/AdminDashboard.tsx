import React, { useState, useEffect } from 'react';
import {
  Container,
  Text,
  Paper,
  Group,
  Badge,
  Stack,
  SegmentedControl,
  Table,
  Select,
  Button,
  Loader,
  Center,
  Alert,
  NumberFormatter,
  Progress,
  SimpleGrid,
  Modal,
  Accordion,
  ThemeIcon,
} from '@mantine/core';
import {
  IconShieldCheck,
  IconCoin,
  IconActivity,
  IconUsers,
  IconChartBar,
  IconChartLine,
  IconRefresh,
  IconAlertCircle,
  IconUserCheck,
  IconSettings,
  IconUpload,
  IconFileTypePdf,
} from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import cachedAPIService from '../services/cacheService';
import AdminImpersonation from '../components/AdminImpersonation';
import SaleManager from '../components/SaleManager';
import adminService from '../services/adminService';
import PlatformAnalyticsTab from '../components/admin/PlatformAnalyticsTab';
import UserFunnelTab from '../components/admin/UserFunnelTab';
import { CardTitle, StatTile } from '../components/admin/adminUi';
import { notifications } from '@mantine/notifications';
import { getApiBaseUrl } from '../services/api';
import type { HeaderMap } from '../services/api';
import { getAppLocale } from '../utils/locale';

type AdminTab = 'dashboard' | 'users' | 'config' | 'analytics' | 'funnel';
type UsersSubTab = 'activity' | 'tokens' | 'topUsers';
type AIProvider = 'gemini' | 'openai';

interface ModelOption {
  value: string;
  label: string;
}

interface AIModelOptions {
  gemini: ModelOption[];
  openai: ModelOption[];
}

/** AI model config from GET /admin/ai-model, plus local edits. */
interface AIModelState {
  provider?: string | null;
  geminiModel?: string | null;
  openaiModel?: string | null;
  options?: AIModelOptions;
  updatedAt?: string | number;
  updatedByEmail?: string;
  updatedBy?: string;
}

interface OperationStats {
  count: number;
  tokens: number;
  cost: number;
}

interface TokenUser {
  userId: string;
  userEmail?: string;
  tokens: number;
  cost: number;
}

interface TokenAnalytics {
  summary: { totalTokens: number; totalCost: number };
  operationStats?: Record<string, OperationStats>;
  topUsers?: TokenUser[];
}

interface DailyActivity {
  users: number;
  activities: number;
  breakdown?: Record<string, number>;
}

interface ActivityUser {
  userId: string;
  userEmail?: string;
  totalActivities: number;
}

interface ActivityAnalytics {
  summary: { totalUsers: number; totalActivities: number };
  activityBreakdown?: Record<string, number>;
  dailyBreakdown?: Record<string, DailyActivity>;
  topUsers?: ActivityUser[];
}

interface AdminTabInfo {
  value: AdminTab;
  label: string;
  Icon: TablerIcon;
}

interface UsersSubTabInfo {
  value: UsersSubTab;
  label: string;
}

// Shown until the server sends its own list (GET /admin/ai-model returns `options`). Defaults first.
const DEFAULT_AI_MODEL_OPTIONS: AIModelOptions = {
  gemini: [
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (default) - $1.50 in / $7.50 out' },
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (cheapest) - $0.30 in / $2.50 out' },
  ],
  openai: [
    { value: 'gpt-6.1-sol', label: 'GPT-6.1 Sol - $2 in / $10 out' },
    { value: 'gpt-6-luna', label: 'GPT-6 Luna (cheapest) - $0.10 in / $0.50 out' },
  ],
};

const ADMIN_TABS: AdminTabInfo[] = [
  { value: 'dashboard', label: 'Dashboard', Icon: IconChartBar },
  { value: 'users', label: 'Users & Usage', Icon: IconUsers },
  { value: 'config', label: 'Configuration', Icon: IconSettings },
  { value: 'analytics', label: 'Analytics', Icon: IconChartLine },
  { value: 'funnel', label: 'User Funnel', Icon: IconActivity },
];

const USERS_SUB_TABS: UsersSubTabInfo[] = [
  { value: 'activity', label: 'Daily Activity' },
  { value: 'tokens', label: 'Token Details' },
  { value: 'topUsers', label: 'Top Users' },
];

const AdminDashboard = (): JSX.Element => {
  const { user } = useAuth();
  const [loading, setLoading] = useState<boolean>(true);
  const [tokenData, setTokenData] = useState<TokenAnalytics | null>(null);
  const [activityData, setActivityData] = useState<ActivityAnalytics | null>(null);
  const [timeframe, setTimeframe] = useState<string>('7d');
  const [error, setError] = useState<string | null>(null);
  const [aiModelConfig, setAiModelConfig] = useState<AIModelState | null>(null);
  const [aiModelLoading, setAiModelLoading] = useState<boolean>(true);
  const [aiModelSaving, setAiModelSaving] = useState<boolean>(false);
  const [aiModelError, setAiModelError] = useState<string | null>(null);
  const aiModelOptions: AIModelOptions = aiModelConfig?.options || DEFAULT_AI_MODEL_OPTIONS;
  const aiProvider: AIProvider = aiModelConfig?.provider === 'openai' ? 'openai' : 'gemini';
  const [impersonateModalOpen, setImpersonateModalOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [usersSubTab, setUsersSubTab] = useState<UsersSubTab>('activity');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfUploading, setPdfUploading] = useState<boolean>(false);
  const [currentPdfUrl, setCurrentPdfUrl] = useState<string | null | undefined>(null);


  const getAuthHeaders = async (): Promise<HeaderMap> => {
    if (!user) throw new Error('User not authenticated');
    const token = await user.getIdToken();
    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  };

  const fetchTokenAnalytics = async (forceRefresh: boolean = false): Promise<TokenAnalytics> => {
    return cachedAPIService.cachedApiCall<TokenAnalytics>(
      'admin_token_analytics',
      async (): Promise<TokenAnalytics> => {
        const headers = await getAuthHeaders();
        const response = await fetch(`${getApiBaseUrl()}/admin/token-analytics?timeframe=${timeframe}`, {
          headers
        });

        if (!response.ok) {
          if (response.status === 403) {
            throw new Error('Admin access required');
          }
          if (response.status === 429) {
            throw new Error('Rate limit exceeded. Please wait a moment and try again.');
          }
          throw new Error(`Failed to fetch token analytics: ${response.status}`);
        }

        return await response.json();
      },
      { timeframe },
      forceRefresh
    );
  };

  const fetchActivityAnalytics = async (forceRefresh: boolean = false): Promise<ActivityAnalytics> => {
    return cachedAPIService.cachedApiCall<ActivityAnalytics>(
      'admin_activity_analytics',
      async (): Promise<ActivityAnalytics> => {
        const headers = await getAuthHeaders();
        const response = await fetch(`${getApiBaseUrl()}/admin/activity-analytics?timeframe=${timeframe}`, {
          headers
        });

        if (!response.ok) {
          if (response.status === 403) {
            throw new Error('Admin access required');
          }
          if (response.status === 429) {
            throw new Error('Rate limit exceeded. Please wait a moment and try again.');
          }
          throw new Error(`Failed to fetch activity analytics: ${response.status}`);
        }

        return await response.json();
      },
      { timeframe },
      forceRefresh
    );
  };

  const loadData = async (): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const [tokenAnalytics, activityAnalytics] = await Promise.all([
        fetchTokenAnalytics(),
        fetchActivityAnalytics()
      ]);

      setTokenData(tokenAnalytics);
      setActivityData(activityAnalytics);
    } catch (error) {
      console.error('Failed to load admin analytics:', error);
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeframe]);

  useEffect(() => {
    const loadModelConfig = async (): Promise<void> => {
      try {
        setAiModelLoading(true);
        const result = await adminService.getAIModelConfig();
        setAiModelConfig(result as AIModelState);
        setAiModelError(null);
      } catch (err) {
        console.error('Failed to load AI model config:', err);
        setAiModelError((err as Error).message || 'Failed to load AI model config');
      } finally {
        setAiModelLoading(false);
      }
    };
    loadModelConfig();
  }, []);

  const formatCurrency = (amount: number): string => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 4,
    }).format(amount);
  };

  const timeframeOptions = [
    { value: '1d', label: '24 Hours' },
    { value: '7d', label: '7 Days' },
    { value: '30d', label: '30 Days' },
    { value: '90d', label: '90 Days' },
  ];

  if (loading) {
    return (
      <Container size="xl">
        <Center style={{ minHeight: '60vh' }}>
          <Stack align="center">
            <Loader size="lg" />
            <Text c="dimmed">Loading admin analytics...</Text>
          </Stack>
        </Center>
      </Container>
    );
  }

  if (error) {
    const isRateLimitError = error.toLowerCase().includes('rate limit');
    return (
      <Container size="xl">
        <Alert
          icon={<IconAlertCircle size={16} />}
          color={isRateLimitError ? 'yellow' : 'red'}
          title={isRateLimitError ? 'Rate Limited' : 'Access Error'}
        >
          {error}
        </Alert>
      </Container>
    );
  }

  const activeTabInfo = ADMIN_TABS.find((tab) => tab.value === activeTab) || ADMIN_TABS[0];

  return (
    <Container size="xl" py="md">
      <Group justify="space-between" align="flex-end" mb="lg" wrap="wrap" gap="md">
        <div>
          <Text component="h1" m={0} fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em' }}>
            Admin
          </Text>
          <Text c="var(--ink-muted)" mt={4}>System analytics and user activity monitoring</Text>
        </div>
        <Group gap="sm">
          <Select
            value={timeframe}
            onChange={(value: string | null) => setTimeframe(value as string)}
            data={timeframeOptions}
            allowDeselect={false}
            aria-label="Timeframe"
            style={{ minWidth: 120 }}
          />
          <Button
            leftSection={<IconRefresh size={16} />}
            variant="default"
            onClick={() => {
              cachedAPIService.invalidateAdminData();
              loadData();
            }}
            loading={loading}
          >
            Refresh
          </Button>
        </Group>
      </Group>

      <div className="sc-tabs" role="tablist" aria-label="Admin sections" style={{ marginBottom: 24 }}>
        {ADMIN_TABS.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`admin-tab-${value}`}
            aria-selected={activeTab === value}
            aria-controls="admin-tab-panel"
            className="sc-tab"
            onClick={() => setActiveTab(value)}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="admin-tab-panel" aria-labelledby={`admin-tab-${activeTabInfo.value}`}>
        {/* TAB 1: Dashboard (Overview + Key Metrics) */}
        {activeTab === 'dashboard' && (
          <>
          <SimpleGrid cols={{ base: 1, sm: 2, xl: 4 }} spacing="md" mb="md">
            <StatTile
              label="Total Tokens Used"
              value={<NumberFormatter value={tokenData?.summary?.totalTokens || 0} thousandSeparator />}
            />
            <StatTile label="Total Cost" value={formatCurrency(tokenData?.summary?.totalCost || 0)} />
            <StatTile label="Active Users" value={activityData?.summary?.totalUsers || 0} />
            <StatTile
              label="Total Activities"
              value={<NumberFormatter value={activityData?.summary?.totalActivities || 0} thousandSeparator />}
            />
          </SimpleGrid>

          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
              <section className="sc-card">
                <CardTitle>Token Usage by Operation</CardTitle>
                {tokenData?.operationStats && Object.keys(tokenData.operationStats).length > 0 ? (
                  <Stack gap="md">
                    {Object.entries(tokenData.operationStats).map(([operation, stats]) => (
                      <div key={operation}>
                        <Group justify="space-between" mb="xs">
                          <Text size="sm" fw={500} tt="capitalize">
                            {operation.replace(/_/g, ' ')}
                          </Text>
                          <Group gap="xs">
                            <Badge size="sm" variant="light" color="gray">
                              <NumberFormatter value={stats.tokens} thousandSeparator /> tokens
                            </Badge>
                            <Text size="sm" c="dimmed">
                              {formatCurrency(stats.cost)}
                            </Text>
                          </Group>
                        </Group>
                        <Progress
                          value={(stats.tokens / tokenData.summary.totalTokens) * 100}
                          size="sm"
                          radius="xl"
                          color="var(--accent)"
                        />
                      </div>
                    ))}
                  </Stack>
                ) : (
                  <Text c="dimmed" ta="center" py="xl">No token usage data available</Text>
                )}
              </section>

              <section className="sc-card">
                <CardTitle>Activity Breakdown</CardTitle>
                {activityData?.activityBreakdown && Object.keys(activityData.activityBreakdown).length > 0 ? (
                  <Stack gap="md">
                    {Object.entries(activityData.activityBreakdown).map(([activity, count]) => (
                      <div key={activity}>
                        <Group justify="space-between" mb="xs">
                          <Text size="sm" fw={500} tt="capitalize">
                            {activity.replace(/_/g, ' ')}
                          </Text>
                          <Badge size="sm" variant="light" color="gray">
                            <NumberFormatter value={count} thousandSeparator />
                          </Badge>
                        </Group>
                        <Progress
                          value={(count / activityData.summary.totalActivities) * 100}
                          size="sm"
                          radius="xl"
                          color="var(--success)"
                        />
                      </div>
                    ))}
                  </Stack>
                ) : (
                  <Text c="dimmed" ta="center" py="xl">No activity data available</Text>
                )}
              </section>
          </SimpleGrid>
          </>
        )}

        {/* TAB 2: Users & Usage (Token Usage + Activity + Top Users + Impersonation) */}
        {activeTab === 'users' && (
          <>
          <Group justify="space-between" mb="md" wrap="wrap" gap="sm">
            <div className="sc-seg" role="group" aria-label="Users view">
              {USERS_SUB_TABS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={usersSubTab === value}
                  onClick={() => setUsersSubTab(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              leftSection={<IconUserCheck size={16} />}
              variant="light"
              onClick={() => setImpersonateModalOpen(true)}
            >
              Impersonate User
            </Button>
          </Group>

          {/* Daily Activity Sub-tab */}
          {usersSubTab === 'activity' && (
            <section className="sc-card">
              <CardTitle>Daily Activity Breakdown</CardTitle>
              {activityData?.dailyBreakdown && Object.keys(activityData.dailyBreakdown).length > 0 ? (
                <Table.ScrollContainer minWidth={560}>
                <Table highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Date</Table.Th>
                      <Table.Th>Users</Table.Th>
                      <Table.Th>Activities</Table.Th>
                      <Table.Th>Generated</Table.Th>
                      <Table.Th>Scheduled</Table.Th>
                      <Table.Th>Analysis</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {Object.entries(activityData.dailyBreakdown)
                      .sort(([a]: [string, DailyActivity], [b]: [string, DailyActivity]) => b.localeCompare(a))
                      .map(([date, data]) => (
                        <Table.Tr key={date}>
                          <Table.Td>
                            <Text fw={500}>{date}</Text>
                          </Table.Td>
                          <Table.Td>{data.users}</Table.Td>
                          <Table.Td>
                            <NumberFormatter value={data.activities} thousandSeparator />
                          </Table.Td>
                          <Table.Td>
                            {data.breakdown?.posts_generated || data.breakdown?.content_generation || 0}
                          </Table.Td>
                          <Table.Td>
                            {data.breakdown?.posts_scheduled || data.breakdown?.post_scheduled || 0}
                          </Table.Td>
                          <Table.Td>
                            {data.breakdown?.analysis || data.breakdown?.analysis_requested || data.breakdown?.ai_analysis || 0}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                  </Table.Tbody>
                </Table>
                </Table.ScrollContainer>
              ) : (
                <Text c="dimmed" ta="center" py="xl">No daily activity data available</Text>
              )}
            </section>
          )}

          {/* Token Details Sub-tab */}
          {usersSubTab === 'tokens' && (
            <section className="sc-card">
              <CardTitle>Token Usage Details</CardTitle>
              {tokenData?.operationStats && Object.keys(tokenData.operationStats).length > 0 ? (
                <Table.ScrollContainer minWidth={560}>
                <Table highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Operation</Table.Th>
                      <Table.Th>Count</Table.Th>
                      <Table.Th>Tokens</Table.Th>
                      <Table.Th>Cost</Table.Th>
                      <Table.Th>Avg per Operation</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {Object.entries(tokenData.operationStats).map(([operation, stats]) => (
                      <Table.Tr key={operation}>
                        <Table.Td>
                          <Text fw={500} tt="capitalize">
                            {operation.replace(/_/g, ' ')}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <NumberFormatter value={stats.count} thousandSeparator />
                        </Table.Td>
                        <Table.Td>
                          <NumberFormatter value={stats.tokens} thousandSeparator />
                        </Table.Td>
                        <Table.Td>{formatCurrency(stats.cost)}</Table.Td>
                        <Table.Td>
                          <NumberFormatter value={Math.round(stats.tokens / stats.count)} thousandSeparator />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
                </Table.ScrollContainer>
              ) : (
                <Text c="dimmed" ta="center" py="xl">No token usage data available</Text>
              )}
            </section>
          )}

          {/* Top Users Sub-tab */}
          {usersSubTab === 'topUsers' && (
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                <section className="sc-card">
                  <CardTitle>Top Users by Token Usage</CardTitle>
                  {tokenData?.topUsers && tokenData.topUsers.length > 0 ? (
                    <Stack gap="sm">
                      {tokenData.topUsers.slice(0, 10).map((user, index) => (
                        <Group key={user.userId} justify="space-between" wrap="nowrap">
                          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                            <Text size="sm" c="dimmed" w={28} style={{ fontVariantNumeric: 'tabular-nums' }}>
                              #{index + 1}
                            </Text>
                            <Text size="sm" fw={500} truncate>
                              {user.userEmail || `${user.userId.substring(0, 12)}...`}
                            </Text>
                          </Group>
                          <Group gap="xs" wrap="nowrap">
                            <Text size="sm">
                              <NumberFormatter value={user.tokens} thousandSeparator /> tokens
                            </Text>
                            <Text size="sm" c="dimmed">
                              {formatCurrency(user.cost)}
                            </Text>
                          </Group>
                        </Group>
                      ))}
                    </Stack>
                  ) : (
                    <Text c="dimmed" ta="center" py="xl">No user data available</Text>
                  )}
                </section>

                <section className="sc-card">
                  <CardTitle>Top Users by Activity</CardTitle>
                  {activityData?.topUsers && activityData.topUsers.length > 0 ? (
                    <Stack gap="sm">
                      {activityData.topUsers.slice(0, 10).map((user, index) => (
                        <Group key={user.userId} justify="space-between" wrap="nowrap">
                          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                            <Text size="sm" c="dimmed" w={28} style={{ fontVariantNumeric: 'tabular-nums' }}>
                              #{index + 1}
                            </Text>
                            <Text size="sm" fw={500} truncate>
                              {user.userEmail || `${user.userId.substring(0, 12)}...`}
                            </Text>
                          </Group>
                          <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
                            <NumberFormatter value={user.totalActivities} thousandSeparator /> activities
                          </Text>
                        </Group>
                      ))}
                    </Stack>
                  ) : (
                    <Text c="dimmed" ta="center" py="xl">No user data available</Text>
                  )}
                </section>
            </SimpleGrid>
          )}

          {/* Impersonation Modal */}
          <Modal
            opened={impersonateModalOpen}
            onClose={() => setImpersonateModalOpen(false)}
            title={
              <Group gap="xs">
                <ThemeIcon variant="light" size="lg">
                  <IconUserCheck size={18} />
                </ThemeIcon>
                <Text fw={600}>User Impersonation</Text>
              </Group>
            }
            size="lg"
          >
            <AdminImpersonation />
          </Modal>
          </>
        )}

        {/* TAB 3: Configuration (AI Model + Sales) */}
        {activeTab === 'config' && (
          <Accordion defaultValue="ai-model" variant="separated">
            {/* AI Model Section */}
            <Accordion.Item value="ai-model">
              <Accordion.Control icon={<IconShieldCheck size={20} />}>
                <Text fw={600}>AI Model Provider</Text>
              </Accordion.Control>
              <Accordion.Panel>
                {aiModelLoading ? (
                  <Group justify="center" py="md">
                    <Loader size="sm" />
                    <Text c="dimmed">Loading AI model config...</Text>
                  </Group>
                ) : aiModelError ? (
                  <Alert icon={<IconAlertCircle size={16} />} color="red" title="AI Model Error" mb="md">
                    {aiModelError}
                  </Alert>
                ) : (
                  <Stack gap="md">
                    <Group justify="space-between" align="center">
                      <div>
                        <Text fw={600}>
                          Current Provider: {aiProvider === 'openai' ? 'OpenAI' : 'Gemini'}
                        </Text>
                        <Text size="sm" c="dimmed">
                          Gemini model: {aiModelConfig?.geminiModel || aiModelOptions.gemini[0].value} | OpenAI model: {aiModelConfig?.openaiModel || aiModelOptions.openai[0].value}
                        </Text>
                        {aiModelConfig?.updatedAt && (
                          <Text size="xs" c="dimmed">
                            Updated: {new Date(aiModelConfig.updatedAt).toLocaleString(getAppLocale())} by {aiModelConfig.updatedByEmail || aiModelConfig.updatedBy || 'unknown'}
                          </Text>
                        )}
                      </div>
                      <Badge variant="light">
                        {aiProvider === 'openai' ? 'OpenAI' : 'Gemini'}
                      </Badge>
                    </Group>

                    <SegmentedControl
                      fullWidth
                      value={aiProvider}
                      onChange={(value: string) => setAiModelConfig((prev: AIModelState | null) => ({ ...prev, provider: value }))}
                      data={[
                        { label: 'Gemini (default)', value: 'gemini' },
                        { label: 'OpenAI (fallback)', value: 'openai' },
                      ]}
                    />

                    <SimpleGrid cols={{ base: 1, md: 2 }}>
                      <Select
                        label="Gemini model"
                        description="Used when the provider is Gemini"
                        data={aiModelOptions.gemini}
                        value={aiModelConfig?.geminiModel || aiModelOptions.gemini[0].value}
                        onChange={(value: string | null) => setAiModelConfig((prev: AIModelState | null) => ({ ...prev, geminiModel: value }))}
                        allowDeselect={false}
                      />
                      <Select
                        label="OpenAI model"
                        description="Used when the provider is OpenAI, or Gemini is unavailable"
                        data={aiModelOptions.openai}
                        value={aiModelConfig?.openaiModel || aiModelOptions.openai[0].value}
                        onChange={(value: string | null) => setAiModelConfig((prev: AIModelState | null) => ({ ...prev, openaiModel: value }))}
                        allowDeselect={false}
                      />
                    </SimpleGrid>
                    <Text size="xs" c="dimmed">
                      Prices are per 1 million tokens. The free public tools always use the cheapest model.
                    </Text>

                    <Group justify="flex-end">
                      <Button
                        loading={aiModelSaving}
                        onClick={async (): Promise<void> => {
                          try {
                            setAiModelSaving(true);
                            const payload = {
                              provider: aiProvider,
                              openaiModel: aiModelConfig?.openaiModel || aiModelOptions.openai[0].value,
                              geminiModel: aiModelConfig?.geminiModel || aiModelOptions.gemini[0].value,
                            };
                            const result = await adminService.updateAIModelConfig(payload);
                            setAiModelConfig((prev: AIModelState | null) => ({ ...prev, ...(result as AIModelState) }));
                            notifications.show({
                              title: 'AI model updated',
                              message: `Provider set to ${payload.provider}`,
                              color: 'green',
                            });
                          } catch (err) {
                            console.error('Failed to update AI model config:', err);
                            notifications.show({
                              title: 'Update failed',
                              message: (err as Error).message || 'Could not update AI model',
                              color: 'red',
                            });
                          } finally {
                            setAiModelSaving(false);
                          }
                        }}
                      >
                        Save Model Settings
                      </Button>
                    </Group>
                  </Stack>
                )}
              </Accordion.Panel>
            </Accordion.Item>

            {/* Sales Section */}
            <Accordion.Item value="sales">
              <Accordion.Control icon={<IconCoin size={20} />}>
                <Text fw={600}>Sales & Promotions</Text>
              </Accordion.Control>
              <Accordion.Panel>
                <SaleManager />
              </Accordion.Panel>
            </Accordion.Item>

            {/* Lead Magnet PDF Section */}
            <Accordion.Item value="lead-magnet">
              <Accordion.Control icon={<IconFileTypePdf size={20} />}>
                <Text fw={600}>Lead Magnet PDF Upload</Text>
              </Accordion.Control>
              <Accordion.Panel>
                <Stack gap="md">
                  <Text size="sm" c="dimmed">
                    Upload the Social Media Success Kit PDF that gets sent to new email captures.
                  </Text>

                  {currentPdfUrl && (
                    <Alert color="green" title="Current PDF">
                      <Text size="sm" mb="xs">A PDF is currently uploaded and active.</Text>
                      <Button
                        size="xs"
                        variant="light"
                        component="a"
                        href={currentPdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        View Current PDF
                      </Button>
                    </Alert>
                  )}

                  <Paper withBorder p="md" radius="md" bg="var(--surface-sunken)">
                    <Stack gap="sm">
                      <Group gap="xs">
                        <IconFileTypePdf size={20} color="var(--accent)" />
                        <Text fw={500}>Upload New PDF</Text>
                      </Group>
                      <input
                        type="file"
                        accept=".pdf"
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                          const file = e.target.files?.[0];
                          if (file && file.type === 'application/pdf') {
                            setPdfFile(file);
                          } else {
                            notifications.show({
                              title: 'Invalid file',
                              message: 'Please select a PDF file',
                              color: 'red',
                            });
                          }
                        }}
                        style={{ marginBottom: '8px' }}
                      />
                      {pdfFile && (
                        <Text size="sm" c="dimmed">
                          Selected: {pdfFile.name} ({(pdfFile.size / 1024 / 1024).toFixed(2)} MB)
                        </Text>
                      )}
                    </Stack>
                  </Paper>

                  <Button
                    leftSection={<IconUpload size={16} />}
                    disabled={!pdfFile || pdfUploading}
                    loading={pdfUploading}
                    onClick={async (): Promise<void> => {
                      if (!pdfFile) return;

                      try {
                        setPdfUploading(true);
                        notifications.show({
                          id: 'pdf-upload',
                          loading: true,
                          title: 'Uploading PDF',
                          message: 'Uploading your Social Media Success Kit PDF...',
                          autoClose: false,
                        });

                        // Create form data
                        const formData = new FormData();
                        formData.append('pdf', pdfFile);

                        const headers = await getAuthHeaders();
                        // Remove Content-Type to let browser set it with boundary for multipart
                        delete headers['Content-Type'];

                        const response = await fetch(`${getApiBaseUrl()}/admin/upload-lead-magnet-pdf`, {
                          method: 'POST',
                          headers: {
                            'Authorization': headers['Authorization']
                          },
                          body: formData
                        });

                        if (!response.ok) {
                          const errorData: { message?: string } = await response.json().catch(() => ({}));
                          throw new Error(errorData.message || `Upload failed: ${response.status}`);
                        }

                        const result: { url?: string } = await response.json();
                        setCurrentPdfUrl(result.url);
                        setPdfFile(null);

                        notifications.update({
                          id: 'pdf-upload',
                          color: 'green',
                          title: 'PDF Uploaded!',
                          message: `PDF uploaded successfully and is now live.`,
                          autoClose: 5000,
                          loading: false,
                        });

                        // Reset file input
                        const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
                        if (fileInput) fileInput.value = '';
                      } catch (err) {
                        console.error('PDF upload failed:', err);
                        notifications.update({
                          id: 'pdf-upload',
                          color: 'red',
                          title: 'Upload Failed',
                          message: (err as Error).message || 'Could not upload PDF',
                          autoClose: 5000,
                          loading: false,
                        });
                      } finally {
                        setPdfUploading(false);
                      }
                    }}
                  >
                    Upload PDF
                  </Button>
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        )}

        {/* TAB 4: Analytics (Deep Dive Platform Analytics) */}
        {activeTab === 'analytics' && (
          <PlatformAnalyticsTab
            timeframe={timeframe}
            baseUrl={getApiBaseUrl()}
            getAuthHeaders={getAuthHeaders}
          />
        )}

        {/* TAB 5: User Funnel (Ghost Users & Activation) */}
        {activeTab === 'funnel' && (
          <UserFunnelTab
            timeframe={timeframe}
            baseUrl={getApiBaseUrl()}
            getAuthHeaders={getAuthHeaders}
          />
        )}
      </div>
    </Container>
  );
};

export default AdminDashboard;
