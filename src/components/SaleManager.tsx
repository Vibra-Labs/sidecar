import React, { useState, useEffect } from 'react';
import {
  Paper,
  Title,
  Text,
  TextInput,
  Button,
  Group,
  Stack,
  Badge,
  Alert,
  Card,
  Grid,
  Loader,
  Center,
} from '@mantine/core';
import {
  IconTag,
  IconCalendar,
  IconDeviceFloppy,
  IconRefresh,
  IconAlertCircle,
  IconCheck,
  IconX,
} from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { getApiBaseUrl, HeaderMap } from '../services/api';
import { getAppLocale } from '../utils/locale';

interface SaleConfigResponse {
  name?: string;
  endDate?: string;
  isActive?: boolean;
  updatedAt?: string;
  updatedByEmail?: string;
}

interface SaleSaveResponse {
  isActive: boolean;
  message?: string;
}

interface LastUpdatedInfo {
  at: string;
  email?: string;
}

const getErrorMessage = (err: unknown): string | undefined =>
  err instanceof Error ? err.message : undefined;

const SaleManager = (): JSX.Element => {
  const { user } = useAuth();
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [saleName, setSaleName] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<LastUpdatedInfo | null>(null);


  const getAuthHeaders = async (): Promise<HeaderMap> => {
    if (!user) throw new Error('User not authenticated');
    const token = await user.getIdToken();
    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  };

  const fetchSaleConfig = async (): Promise<void> => {
    try {
      setLoading(true);
      setError(null);

      const headers = await getAuthHeaders();
      const response = await fetch(`${getApiBaseUrl()}/admin/sale`, { headers });

      if (!response.ok) {
        throw new Error(`Failed to fetch sale config: ${response.statusText}`);
      }

      const data: SaleConfigResponse = await response.json();

      setSaleName(data.name || '');
      setEndDate(data.endDate ? data.endDate.slice(0, 16) : '');
      setIsActive(data.isActive || false);
      setLastUpdated(data.updatedAt ? {
        at: data.updatedAt,
        email: data.updatedByEmail,
      } : null);
    } catch (err) {
      console.error('Failed to load sale configuration:', err);
      setError(getErrorMessage(err) || 'Failed to load sale configuration');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (): Promise<void> => {
    try {
      setSaving(true);
      setError(null);
      setSuccess(null);

      const headers = await getAuthHeaders();
      const response = await fetch(`${getApiBaseUrl()}/admin/sale`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: saleName,
          endDate: endDate ? new Date(endDate).toISOString() : '',
        }),
      });

      if (!response.ok) {
        const errorData: { message?: string } = await response.json();
        throw new Error(errorData.message || 'Failed to save sale configuration');
      }

      const data: SaleSaveResponse = await response.json();

      setIsActive(data.isActive);
      setSuccess(data.message || 'Sale configuration saved successfully!');

      setTimeout(() => {
        fetchSaleConfig();
        setSuccess(null);
      }, 2000);
    } catch (err) {
      console.error('Failed to save sale configuration:', err);
      setError(getErrorMessage(err) || 'Failed to save sale configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleClearSale = (): void => {
    setSaleName('');
    setEndDate('');
  };

  useEffect(() => {
    fetchSaleConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const getTimeRemaining = (): string | null => {
    if (!endDate) return null;
    const now = new Date();
    const end = new Date(endDate);
    const diff = end.getTime() - now.getTime();

    if (diff <= 0) return 'Ended';

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    if (days > 0) return `${days}d ${hours}h ${minutes}m`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  };

  if (loading) {
    return (
      <Center style={{ minHeight: '400px' }}>
        <Stack align="center">
          <Loader size="lg" />
          <Text c="dimmed">Loading sale configuration...</Text>
        </Stack>
      </Center>
    );
  }

  return (
    <Stack gap="lg">
      <Group justify="space-between">
        <div>
          <Group mb="xs">
            <IconTag size={24} color="#7c3aed" />
            <Title order={2}>Sale Configuration</Title>
            {isActive ? (
              <Badge size="lg" color="green" leftSection={<IconCheck size={14} />}>
                Active
              </Badge>
            ) : (
              <Badge size="lg" color="gray" leftSection={<IconX size={14} />}>
                Inactive
              </Badge>
            )}
          </Group>
          <Text c="gray.6" size="sm">
            Manage promotional pricing campaigns in real-time
          </Text>
        </div>
      </Group>

      {error && (
        <Alert icon={<IconAlertCircle size={16} />} color="red" title="Error">
          {error}
        </Alert>
      )}

      {success && (
        <Alert icon={<IconCheck size={16} />} color="green" title="Success">
          {success}
        </Alert>
      )}

      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Paper p="lg" radius="md" style={{ border: '1px solid #e5e7eb' }}>
            <Stack gap="md">
              <div>
                <Text size="sm" fw={500} mb="xs">
                  Sale Name
                </Text>
                <TextInput
                  placeholder="e.g., Black Friday Sale - 47% OFF!"
                  value={saleName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSaleName(e.target.value)}
                  leftSection={<IconTag size={16} />}
                  maxLength={100}
                />
                <Text size="xs" c="dimmed" mt="xs">
                  Leave empty to deactivate the sale
                </Text>
              </div>

              <div>
                <Text size="sm" fw={500} mb="xs">
                  End Date & Time
                </Text>
                <TextInput
                  type="datetime-local"
                  value={endDate}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEndDate(e.target.value)}
                  leftSection={<IconCalendar size={16} />}
                />
                <Text size="xs" c="dimmed" mt="xs">
                  Sale automatically deactivates after this time
                </Text>
              </div>

              <Group grow>
                <Button
                  leftSection={<IconDeviceFloppy size={16} />}
                  color="green"
                  onClick={handleSave}
                  loading={saving}
                >
                  Save Configuration
                </Button>
                <Button
                  leftSection={<IconRefresh size={16} />}
                  variant="light"
                  onClick={fetchSaleConfig}
                >
                  Refresh
                </Button>
                <Button
                  variant="light"
                  color="gray"
                  onClick={handleClearSale}
                >
                  Clear Sale
                </Button>
              </Group>

              {lastUpdated && (
                <Text size="xs" c="dimmed">
                  Last updated: {new Date(lastUpdated.at).toLocaleString(getAppLocale())}
                  {lastUpdated.email && ` by ${lastUpdated.email}`}
                </Text>
              )}
            </Stack>
          </Paper>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 6 }}>
          <Stack gap="md">
            <Card padding="lg" radius="md" style={{ border: '1px solid #e5e7eb' }}>
              <Title order={4} mb="md">Preview</Title>
              {saleName && endDate && new Date(endDate) > new Date() ? (
                <Stack gap="sm">
                  <Group justify="space-between">
                    <Text size="sm" c="gray.6">Sale Name:</Text>
                    <Text size="sm" fw={600}>{saleName}</Text>
                  </Group>
                  <Group justify="space-between">
                    <Text size="sm" c="gray.6">Ends:</Text>
                    <Text size="sm" fw={600}>
                      {new Date(endDate).toLocaleString(getAppLocale())}
                    </Text>
                  </Group>
                  <Group justify="space-between">
                    <Text size="sm" c="gray.6">Time Remaining:</Text>
                    <Badge color="green">{getTimeRemaining()}</Badge>
                  </Group>
                  <Alert color="green" variant="light" mt="md">
                    ✅ This sale will be shown on your pricing page
                  </Alert>
                </Stack>
              ) : (
                <Alert color="gray" variant="light">
                  No active sale configured. Regular pricing will be shown.
                </Alert>
              )}
            </Card>

            <Card padding="lg" radius="md" style={{ border: '1px solid #e7f3ff', backgroundColor: '#f0f8ff' }}>
              <Title order={5} mb="sm">How It Works</Title>
              <Stack gap="xs">
                <Text size="xs">
                  • Sale is <strong>active</strong> when both name and end date are set
                </Text>
                <Text size="xs">
                  • Frontend calls <code>/api/billing/sale-config</code>
                </Text>
                <Text size="xs">
                  • When active, promo pricing is shown ($8/mo, $79.99/yr)
                </Text>
                <Text size="xs">
                  • Sale auto-deactivates when end date passes
                </Text>
                <Text size="xs">
                  • <strong>Changes are instant</strong> - no deployment needed!
                </Text>
              </Stack>
            </Card>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
};

export default SaleManager;
