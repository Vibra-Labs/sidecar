import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  SimpleGrid,
  Text,
  Group,
  Badge,
  Stack,
  Loader,
  Center,
  Alert,
  NumberFormatter,
  Table,
  SegmentedControl,
  Pagination,
} from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import cachedAPIService from '../../services/cacheService';
import { CardTitle, StatTile, chartTooltipStyle, useAdminChartColors } from './adminUi';
import type { HeaderMap } from '../../services/api';
import { getAppLocale } from '../../utils/locale';

type UserStatus = 'ghost' | 'noAccount' | 'inactive' | 'active';
type FunnelFilter = 'all' | 'ghost' | 'noAccount' | 'connected' | 'inactive' | 'active';
type FunnelBarName = 'Signups' | 'Returned' | 'Connected' | 'Posted' | 'Active' | 'Ghosts';

interface FunnelCounts {
  totalSignups: number;
  returned: number;
  connectedAccount: number;
  createdPost: number;
  stillActive: number;
}

interface CohortRow extends FunnelCounts {
  cohort: string;
  ghostCount: number;
}

interface FunnelUser {
  userId: string;
  email?: string | null;
  createdAt?: string | null;
  lastLoginAt?: string | null;
  visitCount: number;
  platforms: string[];
  status: UserStatus;
}

interface UserFunnelData {
  funnel: FunnelCounts;
  funnelRates: {
    connectionRate: number;
    activeRate: number;
  };
  ghostUsers: {
    count: number;
    percentage: number;
  };
  cohortBreakdown: CohortRow[];
  userList: {
    users: FunnelUser[];
    totalPages: number;
    totalCount: number;
  };
}

interface FunnelBarClickData {
  name?: string;
}

export interface UserFunnelTabProps {
  timeframe: string;
  baseUrl: string;
  getAuthHeaders: () => Promise<HeaderMap>;
}

// Mantine palette keys (theme maps red/orange/green onto the Sidecar danger/warning/success scales)
const STATUS_COLORS: Record<UserStatus, string> = {
  ghost: 'red',
  noAccount: 'orange',
  inactive: 'gray',
  active: 'green',
};

const STATUS_LABELS: Record<UserStatus, string> = {
  ghost: 'Ghost',
  noAccount: 'No Account',
  inactive: 'Inactive',
  active: 'Active',
};

// Map funnel bar names to filters
const BAR_TO_FILTER: Record<string, FunnelFilter> = {
  Signups: 'all',
  Returned: 'all',
  Connected: 'connected',
  Posted: 'all',
  Active: 'active',
  Ghosts: 'ghost',
};


const UserFunnelTab = ({ timeframe, baseUrl, getAuthHeaders }: UserFunnelTabProps): JSX.Element | null => {
  const chart = useAdminChartColors();
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<UserFunnelData | null>(null);
  const [filter, setFilter] = useState<FunnelFilter>('all');
  const [page, setPage] = useState<number>(1);
  const [activeBar, setActiveBar] = useState<string | null>(null);
  const pageSize = 25;
  const userTableRef = useRef<HTMLElement>(null);

  const fetchFunnelData = useCallback(async (
    currentFilter: FunnelFilter,
    currentPage: number,
    forceRefresh: boolean = false
  ): Promise<UserFunnelData> => {
    return cachedAPIService.cachedApiCall<UserFunnelData>(
      'user_funnel',
      async () => {
        const headers = await getAuthHeaders();
        const params = new URLSearchParams({
          filter: currentFilter,
          page: String(currentPage),
          pageSize: String(pageSize),
          sortBy: 'createdAt',
          sortOrder: 'desc',
        });
        const response = await fetch(`${baseUrl}/admin/user-funnel?${params}`, {
          headers,
        });

        if (!response.ok) {
          if (response.status === 403) {
            throw new Error('Admin access required');
          }
          throw new Error(`Failed to fetch user funnel: ${response.status}`);
        }

        return await response.json();
      },
      { filter: currentFilter, page: currentPage, timeframe },
      forceRefresh
    );
  }, [baseUrl, getAuthHeaders, timeframe]);

  const loadData = useCallback(async (forceRefresh: boolean = false): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const result = await fetchFunnelData(filter, page, forceRefresh);
      setData(result);
    } catch (err) {
      console.error('Failed to load user funnel:', err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [fetchFunnelData, filter, page]);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  const handleBarClick = (barData: FunnelBarClickData | undefined): void => {
    if (!barData || !barData.name) return;
    const newFilter = BAR_TO_FILTER[barData.name] || 'all';
    setActiveBar(barData.name);
    setFilter(newFilter);
    setPage(1);
    // Scroll to user table
    setTimeout(() => {
      userTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  if (loading && !data) {
    return (
      <Center py="xl">
        <Stack align="center">
          <Loader size="lg" />
          <Text c="dimmed">Loading user funnel data...</Text>
        </Stack>
      </Center>
    );
  }

  if (error && !data) {
    return (
      <Alert icon={<IconAlertCircle size={16} />} color="red" title="Error">
        {error}
      </Alert>
    );
  }

  if (!data) return null;

  const { funnel, funnelRates, ghostUsers, cohortBreakdown, userList } = data;

  // Funnel chart data
  const funnelChartData: { name: FunnelBarName; value: number }[] = [
    { name: 'Signups', value: funnel.totalSignups },
    { name: 'Returned', value: funnel.returned },
    { name: 'Connected', value: funnel.connectedAccount },
    { name: 'Posted', value: funnel.createdPost },
    { name: 'Active', value: funnel.stillActive },
  ];

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 2, xl: 4 }} spacing="md">
        <StatTile label="Total Signups" value={<NumberFormatter value={funnel.totalSignups} thousandSeparator />} />
        <StatTile label="Ghost Users" value={<NumberFormatter value={ghostUsers.count} thousandSeparator />}>
          <span className="sc-delta sc-delta-down">{ghostUsers.percentage}% of signups</span>
        </StatTile>
        <StatTile label="Connected Account Rate" value={`${funnelRates.connectionRate}%`} />
        <StatTile label="Still Active (30d)" value={<NumberFormatter value={funnel.stillActive} thousandSeparator />}>
          <span className="sc-delta sc-delta-up">{funnelRates.activeRate}% of signups</span>
        </StatTile>
      </SimpleGrid>

      {/* Funnel Bar Chart - clickable bars */}
      <section className="sc-card">
        <CardTitle mb={4}>Signup-to-Active Funnel</CardTitle>
        <Text size="sm" c="var(--ink-muted)" mb="md">Click a bar to filter the user table below</Text>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={funnelChartData} style={{ cursor: 'pointer' }} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={chart.grid} vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 12, fill: chart.text }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fontSize: 12, fill: chart.text }} tickLine={false} axisLine={false} width={40} allowDecimals={false} />
            <Tooltip
              {...chartTooltipStyle}
              formatter={(value) => [value, 'Users']}
              cursor={{ fill: chart.grid }}
            />
            <Bar
              dataKey="value"
              radius={[4, 4, 0, 0]}
              onClick={(barData) => handleBarClick(barData)}
            >
              {funnelChartData.map((entry) => (
                <Cell
                  key={entry.name}
                  fill={chart.series[0]}
                  fillOpacity={!activeBar || activeBar === entry.name ? 1 : 0.45}
                  stroke={activeBar === entry.name ? 'var(--ink)' : 'none'}
                  strokeWidth={activeBar === entry.name ? 2 : 0}
                  style={{ cursor: 'pointer' }}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </section>

      {/* Section B: Cohort Breakdown Table */}
      <section className="sc-card">
        <CardTitle>Cohort Breakdown</CardTitle>
        <Table.ScrollContainer minWidth={600}>
        <Table highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Cohort</Table.Th>
              <Table.Th>Signups</Table.Th>
              <Table.Th>Returned%</Table.Th>
              <Table.Th>Connected%</Table.Th>
              <Table.Th>Posted%</Table.Th>
              <Table.Th>Active%</Table.Th>
              <Table.Th>Ghosts</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {cohortBreakdown.map((cohort) => {
              const safeTotal = cohort.totalSignups || 1;
              return (
                <Table.Tr key={cohort.cohort}>
                  <Table.Td><Text size="sm" fw={500}>{cohort.cohort}</Text></Table.Td>
                  <Table.Td>{cohort.totalSignups}</Table.Td>
                  <Table.Td>{Math.round((cohort.returned / safeTotal) * 100)}%</Table.Td>
                  <Table.Td>{Math.round((cohort.connectedAccount / safeTotal) * 100)}%</Table.Td>
                  <Table.Td>{Math.round((cohort.createdPost / safeTotal) * 100)}%</Table.Td>
                  <Table.Td>{Math.round((cohort.stillActive / safeTotal) * 100)}%</Table.Td>
                  <Table.Td>
                    {cohort.ghostCount > 0 ? (
                      <span className="sc-badge sc-badge-danger">{cohort.ghostCount}</span>
                    ) : (
                      cohort.ghostCount
                    )}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
        </Table.ScrollContainer>
      </section>

      {/* Section C: User Detail Table */}
      <section className="sc-card" ref={userTableRef} style={{ scrollMarginTop: 16 }}>
        <Group justify="space-between" mb="md">
          <CardTitle mb={0}>User Details</CardTitle>
          {loading && <Loader size="xs" />}
        </Group>

        <SegmentedControl
          value={filter}
          onChange={(value: string) => {
            setActiveBar(null);
            setFilter(value as FunnelFilter);
            setPage(1);
          }}
          data={[
            { label: 'All', value: 'all' },
            { label: 'Ghost', value: 'ghost' },
            { label: 'No Account', value: 'noAccount' },
            { label: 'Connected', value: 'connected' },
            { label: 'Inactive', value: 'inactive' },
            { label: 'Active', value: 'active' },
          ]}
          mb="lg"
        />

        <Table.ScrollContainer minWidth={640}>
        <Table highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Email</Table.Th>
              <Table.Th>Signup Date</Table.Th>
              <Table.Th>Last Login</Table.Th>
              <Table.Th>Visits</Table.Th>
              <Table.Th>Platforms</Table.Th>
              <Table.Th>Status</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {userList.users.length > 0 ? (
              userList.users.map((user) => (
                <Table.Tr key={user.userId}>
                  <Table.Td>
                    <Text size="sm" fw={500}>
                      {user.email || user.userId.substring(0, 12) + '...'}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">
                      {user.createdAt
                        ? new Date(user.createdAt).toLocaleDateString(getAppLocale())
                        : '-'}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">
                      {user.lastLoginAt
                        ? new Date(user.lastLoginAt).toLocaleDateString(getAppLocale())
                        : '-'}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{user.visitCount}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Group gap={4}>
                      {user.platforms.length > 0
                        ? user.platforms.map((p) => (
                            <Badge key={p} size="xs" variant="light" color="gray">
                              {p}
                            </Badge>
                          ))
                        : <Text size="xs" c="dimmed">None</Text>}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Badge
                      color={STATUS_COLORS[user.status]}
                      variant="light"
                      size="sm"
                    >
                      {STATUS_LABELS[user.status]}
                    </Badge>
                  </Table.Td>
                </Table.Tr>
              ))
            ) : (
              <Table.Tr>
                <Table.Td colSpan={6}>
                  <Text c="dimmed" ta="center" py="md">No users found for this filter</Text>
                </Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
        </Table.ScrollContainer>

        {userList.totalPages > 1 && (
          <Group justify="center" mt="lg">
            <Pagination
              value={page}
              onChange={setPage}
              total={userList.totalPages}
            />
            <Text size="sm" c="dimmed">
              {userList.totalCount} users total
            </Text>
          </Group>
        )}
      </section>
    </Stack>
  );
};

export default UserFunnelTab;
