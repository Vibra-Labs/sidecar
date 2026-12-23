import React, { useState, useEffect, useMemo } from 'react';
import {
  SimpleGrid,
  Text,
  Group,
  Stack,
  Progress,
  Loader,
  Center,
  Alert,
  NumberFormatter,
  ThemeIcon,
  Grid,
  Divider,
} from '@mantine/core';
import {
  IconUsers,
  IconTrendingUp,
  IconTrendingDown,
  IconActivity,
  IconAlertTriangle,
  IconChartBar,
  IconUserX,
  IconRocket,
  IconLink,
  IconBrandThreads,
  IconWorld,
  TablerIconsProps,
} from '@tabler/icons-react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import cachedAPIService from '../../services/cacheService';
import { CardTitle, StatTile, chartTooltipStyle, useAdminChartColors } from './adminUi';
import type { HeaderMap } from '../../services/api';
import { getAppLocale } from '../../utils/locale';

type IconComponent = (props: TablerIconsProps) => JSX.Element;

type PlatformKey = 'threads' | 'bluesky' | 'facebook' | 'instagram';

interface DateCount {
  date: string;
  count: number;
}

interface PlatformAnalyticsData {
  activeUsers: {
    dau: number;
    wau: number;
    mau: number;
    dauHistory: DateCount[];
  };
  userGrowth: {
    totalUsers: number;
    newSignupsToday: number;
    newSignupsThisWeek: number;
    newSignupsThisMonth: number;
    signupHistory: DateCount[];
  };
  retention: {
    day1: number;
    day7: number;
    day30: number;
  };
  churn: {
    rate: number;
    atRiskUsers: number;
  };
  activation?: {
    cohortSize: number;
    accountConnection: number;
    firstPost: number;
    aiUsage: number;
    fullyActivated: number;
  } | null;
  multiPlatform?: {
    usersWithAccounts?: number;
    distribution?: { single?: number; dual?: number; multi?: number };
    platforms?: Partial<Record<PlatformKey, number>>;
    avgPlatformsPerUser?: number;
  } | null;
  featureUsage?: {
    posts?: { created?: number; scheduled?: number };
    aiAnalysis?: { requested?: number };
    contentGeneration?: number;
    postSync?: number;
  };
  meta?: {
    generatedAt?: string;
    debug?: {
      activityDocsCount?: number;
      startDate?: string;
      rawFeatureUsage?: Record<string, unknown>;
    };
  };
}

interface FeatureUsageItem {
  name: string;
  value: number;
}

export interface PlatformAnalyticsTabProps {
  timeframe: string;
  baseUrl: string;
  getAuthHeaders: () => Promise<HeaderMap>;
}

interface MetricRowProps {
  label: React.ReactNode;
  value: React.ReactNode;
}

interface ProgressRowProps {
  icon?: IconComponent;
  label: React.ReactNode;
  value: number;
  color: string;
}

interface InsetStatProps {
  icon?: IconComponent;
  label: React.ReactNode;
  value: React.ReactNode;
  note?: React.ReactNode;
  accent?: boolean;
}

const TREND_STYLE: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4 };

const PLATFORMS: { key: PlatformKey; label: string; Icon: IconComponent }[] = [
  { key: 'threads', label: 'Threads', Icon: IconBrandThreads },
  { key: 'bluesky', label: 'Bluesky', Icon: IconWorld },
  { key: 'facebook', label: 'Facebook', Icon: IconUsers },
  { key: 'instagram', label: 'Instagram', Icon: IconActivity },
];

const MetricRow = ({ label, value }: MetricRowProps): JSX.Element => (
  <Group justify="space-between">
    <Text size="sm" c="dimmed">{label}</Text>
    <Text size="sm" fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</Text>
  </Group>
);

const ProgressRow = ({ icon: Icon, label, value, color }: ProgressRowProps): JSX.Element => (
  <div>
    <Group justify="space-between" mb="xs">
      <Group gap="xs">
        {Icon && <Icon size={14} color="var(--ink-muted)" aria-hidden="true" />}
        <Text size="sm">{label}</Text>
      </Group>
      <Text size="sm" fw={600}>{value}%</Text>
    </Group>
    <Progress value={value} color={color} size="md" radius="xl" />
  </div>
);

// Small inset tile inside a card; `accent` gives it the soft orange background
const InsetStat = ({ icon: Icon, label, value, note, accent = false }: InsetStatProps): JSX.Element => (
  <div
    style={{
      background: accent ? 'var(--accent-soft)' : 'var(--surface-sunken)',
      borderRadius: 'var(--radius-md)',
      padding: 12,
    }}
  >
    <Group gap="xs" wrap="nowrap">
      {Icon && <Icon size={18} color={accent ? 'var(--accent-ink)' : 'var(--ink-muted)'} aria-hidden="true" />}
      <Text size="xs" c="var(--ink-muted)">{label}</Text>
    </Group>
    <Text fz={20} fw={650} mt={4} c={accent ? 'var(--accent-ink)' : 'var(--ink)'} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {value}
    </Text>
    {note && <Text size="xs" c="var(--ink-muted)">{note}</Text>}
  </div>
);

const PlatformAnalyticsTab = ({ timeframe, baseUrl, getAuthHeaders }: PlatformAnalyticsTabProps): JSX.Element => {
  const chart = useAdminChartColors();
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PlatformAnalyticsData | null>(null);

  const fetchPlatformAnalytics = async (forceRefresh: boolean = false): Promise<PlatformAnalyticsData> => {
    return cachedAPIService.cachedApiCall<PlatformAnalyticsData>(
      'platform_analytics',
      async () => {
        const headers = await getAuthHeaders();
        const response = await fetch(`${baseUrl}/admin/platform-analytics?timeframe=${timeframe}`, {
          headers
        });

        if (!response.ok) {
          if (response.status === 403) {
            throw new Error('Admin access required');
          }
          throw new Error(`Failed to fetch platform analytics: ${response.status}`);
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
      const analytics = await fetchPlatformAnalytics();
      setData(analytics);
    } catch (err) {
      console.error('Failed to load platform analytics:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeframe]);

  // Format date for display
  const formatDate = (dateStr: string): string => {
    const date = new Date(dateStr);
    return date.toLocaleDateString(getAppLocale(), { month: 'short', day: 'numeric' });
  };

  // Prepare feature usage data for pie chart
  const featureUsageData = useMemo<FeatureUsageItem[]>(() => {
    if (!data?.featureUsage) return [];
    const { featureUsage } = data;
    return [
      { name: 'Posts Created', value: featureUsage.posts?.created || 0 },
      { name: 'Posts Scheduled', value: featureUsage.posts?.scheduled || 0 },
      { name: 'AI Analysis', value: featureUsage.aiAnalysis?.requested || 0 },
      { name: 'Content Gen', value: featureUsage.contentGeneration || 0 },
      { name: 'Post Sync', value: featureUsage.postSync || 0 },
    ].filter(item => item.value > 0);
  }, [data]);

  // Calculate trend badge (compare today to average)
  const getTrendBadge = (current: number, history: DateCount[] | undefined): JSX.Element | null => {
    if (!history || history.length < 2) return null;
    const recent = history.slice(-7);
    const avg = recent.reduce((sum, d) => sum + d.count, 0) / recent.length;
    if (current > avg * 1.1) {
      return <span className="sc-delta sc-delta-up" style={TREND_STYLE}><IconTrendingUp size={12} aria-hidden="true" /> Up vs 7-day avg</span>;
    } else if (current < avg * 0.9) {
      return <span className="sc-delta sc-delta-down" style={TREND_STYLE}><IconTrendingDown size={12} aria-hidden="true" /> Down vs 7-day avg</span>;
    }
    return <span className="sc-delta">Stable</span>;
  };

  if (loading) {
    return (
      <Center style={{ minHeight: '400px' }}>
        <Stack align="center">
          <Loader size="lg" />
          <Text c="dimmed">Loading platform analytics...</Text>
        </Stack>
      </Center>
    );
  }

  if (error) {
    return (
      <Alert icon={<IconAlertTriangle size={16} />} color="red" title="Error">
        {error}
      </Alert>
    );
  }

  if (!data) {
    return (
      <section className="sc-card" style={{ padding: 32 }}>
        <Stack align="center" gap="md">
          <ThemeIcon size={60} radius="xl" color="gray" variant="light">
            <IconUsers size={30} />
          </ThemeIcon>
          <CardTitle mb={0}>No Data Available</CardTitle>
          <Text c="dimmed" ta="center">
            Platform analytics will appear here once users start engaging with the platform.
          </Text>
        </Stack>
      </section>
    );
  }

  const { activeUsers, userGrowth, retention, churn, activation, multiPlatform } = data;

  const [primary, blue, green, amber] = chart.series;
  const featureUsageTotal = featureUsageData.reduce((sum, item) => sum + item.value, 0);

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
        <StatTile label="Daily Active Users" value={<NumberFormatter value={activeUsers.dau} thousandSeparator />}>
          {getTrendBadge(activeUsers.dau, activeUsers.dauHistory)}
        </StatTile>
        <StatTile label="Weekly Active Users" value={<NumberFormatter value={activeUsers.wau} thousandSeparator />} />
        <StatTile label="Monthly Active Users" value={<NumberFormatter value={activeUsers.mau} thousandSeparator />} />
        <StatTile label="Total Users" value={<NumberFormatter value={userGrowth.totalUsers} thousandSeparator />}>
          <span className="sc-delta">+{userGrowth.newSignupsThisMonth} this month</span>
        </StatTile>
      </SimpleGrid>

      <Grid gutter="md">
        <Grid.Col span={{ base: 12, md: 8 }}>
          <section className="sc-card" style={{ height: '100%' }}>
            <CardTitle>Daily Active Users</CardTitle>
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={activeUsers.dauHistory} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={chart.grid} vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatDate}
                  tick={{ fontSize: 12, fill: chart.text }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: chart.text }}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                  allowDecimals={false}
                />
                <Tooltip
                  {...chartTooltipStyle}
                  cursor={{ stroke: chart.grid }}
                  labelFormatter={formatDate}
                  formatter={(value) => [value, 'Active Users']}
                />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke={primary}
                  strokeWidth={2}
                  fill={primary}
                  fillOpacity={0.12}
                />
              </AreaChart>
            </ResponsiveContainer>
          </section>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 4 }}>
          <section className="sc-card" style={{ height: '100%' }}>
            <CardTitle>User Signups</CardTitle>
            <Stack gap="xs">
              <MetricRow label="Today" value={userGrowth.newSignupsToday} />
              <MetricRow label="This Week" value={userGrowth.newSignupsThisWeek} />
              <MetricRow label="This Month" value={userGrowth.newSignupsThisMonth} />
            </Stack>
            <Divider my="md" color="var(--line)" />
            <ResponsiveContainer width="100%" height={150}>
              <BarChart data={userGrowth.signupHistory.slice(-14)} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={chart.grid} vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatDate}
                  tick={{ fontSize: 10, fill: chart.text }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={16}
                />
                <YAxis hide />
                <Tooltip
                  {...chartTooltipStyle}
                  cursor={{ fill: chart.grid }}
                  labelFormatter={formatDate}
                  formatter={(value) => [value, 'Signups']}
                />
                <Bar dataKey="count" fill={primary} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </section>
        </Grid.Col>
      </Grid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <section className="sc-card">
          <CardTitle>Feature Usage</CardTitle>
          {featureUsageData.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie
                  data={featureUsageData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={90}
                  paddingAngle={2}
                  dataKey="value"
                  stroke="var(--surface)"
                  strokeWidth={2}
                >
                  {featureUsageData.map((entry, index) => (
                    <Cell key={entry.name} fill={chart.series[index % chart.series.length]} />
                  ))}
                </Pie>
                <Tooltip {...chartTooltipStyle} formatter={(value) => [value, 'Count']} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <Center h={250}>
              <Text c="dimmed">No feature usage data</Text>
            </Center>
          )}
          {featureUsageData.length > 0 && (
            <SimpleGrid cols={2} spacing="xs" mt="md">
              {featureUsageData.map((entry, index) => (
                <Group key={entry.name} gap="xs" wrap="nowrap">
                  <span
                    aria-hidden="true"
                    style={{ width: 10, height: 10, borderRadius: 2, flex: 'none', background: chart.series[index % chart.series.length] }}
                  />
                  <Text size="xs">
                    {entry.name}: <NumberFormatter value={entry.value} thousandSeparator /> ({Math.round((entry.value / featureUsageTotal) * 100)}%)
                  </Text>
                </Group>
              ))}
            </SimpleGrid>
          )}
        </section>

        <section className="sc-card">
          <CardTitle>Retention & Churn</CardTitle>
          <Stack gap="md">
            <ProgressRow label="Day 1 Retention" value={retention.day1} color={primary} />
            <ProgressRow label="Day 7 Retention" value={retention.day7} color={blue} />
            <ProgressRow label="Day 30 Retention" value={retention.day30} color={green} />

            <SimpleGrid cols={2} spacing="sm" mt="xs">
              <InsetStat icon={IconUserX} label="Churn Rate" value={`${churn.rate}%`} />
              <InsetStat icon={IconAlertTriangle} label="At Risk" value={churn.atRiskUsers} />
            </SimpleGrid>
          </Stack>
        </section>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <section className="sc-card">
          <Group justify="space-between" mb="md" wrap="nowrap">
            <CardTitle mb={0}>Activation Rate</CardTitle>
            <span className="sc-badge">Last 30 days cohort</span>
          </Group>

          {activation ? (
            <Stack gap="md">
              <Text size="xs" c="dimmed">
                Cohort size: {activation.cohortSize} users who signed up in the last 30 days
              </Text>
              <ProgressRow icon={IconLink} label="Connected Account" value={activation.accountConnection} color={blue} />
              <ProgressRow icon={IconChartBar} label="First Post Created" value={activation.firstPost} color={green} />
              <ProgressRow icon={IconActivity} label="Used AI Features" value={activation.aiUsage} color={amber} />

              <InsetStat
                icon={IconRocket}
                label="Fully Activated"
                value={`${activation.fullyActivated}%`}
                note="Connected + Posted + Used AI"
                accent
              />
            </Stack>
          ) : (
            <Center h={200}>
              <Text c="dimmed">No activation data available</Text>
            </Center>
          )}
        </section>

        <section className="sc-card">
          <Group justify="space-between" mb="md" wrap="nowrap">
            <CardTitle mb={0}>Multi-Platform Adoption</CardTitle>
            <span className="sc-badge">{multiPlatform?.usersWithAccounts || 0} users</span>
          </Group>

          {multiPlatform ? (
            <Stack gap="md">
              <Text size="xs" c="dimmed">
                How users are distributing across platforms
              </Text>

              <SimpleGrid cols={3} spacing="xs">
                <InsetStat label="Single Platform" value={multiPlatform.distribution?.single || 0} />
                <InsetStat label="Dual Platform" value={multiPlatform.distribution?.dual || 0} />
                <InsetStat label="3+ Platforms" value={multiPlatform.distribution?.multi || 0} />
              </SimpleGrid>

              <Text size="sm" fw={600} c="var(--ink-muted)">Platform Connections</Text>
              <SimpleGrid cols={2} spacing="xs">
                {PLATFORMS.map(({ key, label, Icon }) => (
                  <Group key={key} gap="xs" wrap="nowrap">
                    <ThemeIcon size="md" color="gray" variant="light">
                      <Icon size={16} />
                    </ThemeIcon>
                    <div>
                      <Text size="sm" fw={600}>{multiPlatform.platforms?.[key] || 0}</Text>
                      <Text size="xs" c="dimmed">{label}</Text>
                    </div>
                  </Group>
                ))}
              </SimpleGrid>

              <InsetStat
                icon={IconLink}
                label="Avg Platforms per User"
                value={multiPlatform.avgPlatformsPerUser || 0}
                accent
              />
            </Stack>
          ) : (
            <Center h={200}>
              <Text c="dimmed">No multi-platform data available</Text>
            </Center>
          )}
        </section>
      </SimpleGrid>

      {/* Meta info */}
      <Text size="xs" c="dimmed" ta="right">
        Last updated: {data.meta?.generatedAt ? new Date(data.meta.generatedAt).toLocaleString(getAppLocale()) : 'N/A'}
        {data.meta?.debug && (
          <> | Activity docs: {data.meta.debug.activityDocsCount} | Start: {data.meta.debug.startDate}</>
        )}
      </Text>

      {/* Debug: Show raw feature usage if no chart data */}
      {featureUsageData.length === 0 && data.meta?.debug?.rawFeatureUsage && (
        <Alert color="yellow" title="Debug: Raw Feature Usage">
          <Text size="xs" style={{ fontFamily: 'monospace' }}>
            {JSON.stringify(data.meta.debug.rawFeatureUsage, null, 2)}
          </Text>
        </Alert>
      )}
    </Stack>
  );
};

export default PlatformAnalyticsTab;
