/**
 * Evergreen Library View Component
 *
 * Displays user's evergreen post library for automatic recycling.
 * Can be embedded in Queue page or used standalone.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Text,
  Stack,
  Card,
  Group,
  Button,
  Badge,
  SimpleGrid,
  Box,
  Loader,
  Alert,
  ThemeIcon,
  Paper,
  ActionIcon,
  Menu,
  Modal,
  NumberInput,
  Switch,
  Select,
  Divider,
  Collapse,
  Center,
  Tooltip,
  Checkbox,
  Progress,
  Skeleton,
  Textarea,
  ComboboxItem,
  ComboboxLikeRenderOptionInput,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconRefresh,
  IconPlus,
  IconTrash,
  IconEdit,
  IconPlayerPlay,
  IconAlertCircle,
  IconDotsVertical,
  IconEye,
  IconHistory,
  IconBulb,
  IconLeaf,
  IconChevronDown,
  IconChevronUp,
  IconRepeat,
  IconCalendar,
  IconChartBar,
  IconInfoCircle,
  IconCheck,
  IconClock,
  IconPlayerPause,
  IconSparkles,
  IconBrandThreads,
  IconBrandMeta,
  IconBrandMastodon,
  IconCloud,
  IconSettings,
} from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useAccount } from '../contexts/AccountContext';
import { useBilling } from '../contexts/BillingContext';
import evergreenService from '../services/evergreenService';
import { CHANNEL_CONFIG, ChannelConfig, ChannelType } from '../services/channelApi';
import EmptyState from './EmptyState';
import { getAppLocale } from '../utils/locale';

/** NumberInput hands back a string ('') while the field is empty. */
type NumberInputValue = number | string;

/** Firestore Timestamp, its {seconds} JSON form, or a Date-compatible value. */
type TimestampLike = string | number | Date | { toDate?: () => Date; seconds?: number } | null;

// Type aliases (not interfaces) so they can be passed where the service expects a JSON object
export type RecyclingConfig = {
  enabled?: boolean;
  minIntervalDays?: NumberInputValue;
  maxCycles?: NumberInputValue;
  cyclesCompleted?: number;
  useAIVariations?: boolean;
};

export type EvergreenGlobalSettings = {
  defaultMinIntervalDays: NumberInputValue;
  defaultMaxCycles: NumberInputValue;
  defaultUseAIVariations: boolean;
};

interface RecyclingHistoryEntry {
  recycledAt?: TimestampLike;
  channelType?: string;
}

export interface EvergreenPost {
  id: string;
  channelType?: string;
  originalContent?: string;
  createdAt?: TimestampLike;
  lastRecycledAt?: TimestampLike;
  recyclingConfig?: RecyclingConfig;
  recyclingHistory?: RecyclingHistoryEntry[];
}

export interface EvergreenSuggestion {
  postId: string;
  content?: string;
  channelType?: string;
  accountId?: string;
  engagementScore?: number;
  score?: number;
  metrics?: { likes?: number; [metric: string]: unknown };
}

interface EvergreenStats {
  totalPosts?: number;
  activePosts?: number;
  totalRecycles?: number;
  recyclesThisMonth?: number;
}

interface SavedEvergreenSettings {
  defaultMinIntervalDays?: number;
  defaultMaxCycles?: number;
  defaultUseAIVariations?: boolean;
}

interface PostStatus {
  label: string;
  color: string;
  icon: TablerIcon;
}

interface AccountOption extends ComboboxItem {
  channelType?: string;
  icon?: TablerIcon;
}

export interface EvergreenLibraryViewProps {
  /** Reports the number of library posts after each load */
  onPostCountChange?: (count: number) => void;
  /** Data loads only while the tab is active */
  isActive?: boolean;
}

const EvergreenLibraryView = ({ onPostCountChange, isActive = true }: EvergreenLibraryViewProps): JSX.Element => {
  const isMobile = useMediaQuery('(max-width: 768px)');
  const { accounts, selectedAccountId } = useAccount();
  const { isPremium } = useBilling();

  const [loading, setLoading] = useState<boolean>(true);
  const [hasLoaded, setHasLoaded] = useState<boolean>(false); // Track if we've loaded data at least once
  const [error, setError] = useState<string | null>(null);
  const [posts, setPosts] = useState<EvergreenPost[]>([]);
  const [stats, setStats] = useState<EvergreenStats | null>(null);
  const [suggestions, setSuggestions] = useState<EvergreenSuggestion[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(selectedAccountId || null);
  const [showAllSuggestions, setShowAllSuggestions] = useState<boolean>(false);

  // Modal states
  const [editingPost, setEditingPost] = useState<EvergreenPost | null>(null);
  const [previewPost, setPreviewPost] = useState<EvergreenPost | null>(null);
  const [variations, setVariations] = useState<string[]>([]);
  const [editedVariations, setEditedVariations] = useState<Record<number, string>>({});
  const [loadingVariations, setLoadingVariations] = useState<boolean>(false);
  const [applyingVariation, setApplyingVariation] = useState<boolean>(false);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [addingPost, setAddingPost] = useState<EvergreenSuggestion | null>(null);
  const [addingConfig, setAddingConfig] = useState<RecyclingConfig>({
    enabled: false,
    minIntervalDays: 28,
    maxCycles: 3,
    useAIVariations: true,
  });
  const [showGlobalSettings, setShowGlobalSettings] = useState<boolean>(false);
  const [globalSettings, setGlobalSettings] = useState<EvergreenGlobalSettings>({
    defaultMinIntervalDays: 28,
    defaultMaxCycles: 3,
    defaultUseAIVariations: true,
  });
  const [loadingGlobalSettings, setLoadingGlobalSettings] = useState<boolean>(false);
  const [deletingPost, setDeletingPost] = useState<EvergreenPost | null>(null);

  const loadData = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      // Find the selected account's channel type
      const selectedAccountData = accounts.find(acc => (acc.accountId || acc.id) === selectedAccount);
      const channelType = selectedAccountData?.channelType;

      const results = await Promise.allSettled([
        evergreenService.getEvergreenPosts({ accountId: selectedAccount || undefined }),
        evergreenService.getStats(),
        selectedAccount ? evergreenService.getSuggestions(selectedAccount, channelType) : Promise.resolve({ suggestions: [] }),
        evergreenService.getSettings(),
      ]);

      const [postsRes, statsRes, suggestionsRes, settingsRes] = results;

      if (postsRes.status === 'fulfilled') {
        const loadedPosts = (postsRes.value?.posts as EvergreenPost[] | undefined) || [];
        setPosts(loadedPosts);
        // Report post count to parent
        if (onPostCountChange) {
          onPostCountChange(loadedPosts.length);
        }
      }
      if (statsRes.status === 'fulfilled') {
        setStats((statsRes.value?.stats as EvergreenStats | undefined) || null);
      }
      if (suggestionsRes.status === 'fulfilled') {
        setSuggestions((suggestionsRes.value?.suggestions as EvergreenSuggestion[] | undefined) || []);
      }
      if (settingsRes.status === 'fulfilled') {
        const settings = (settingsRes.value?.settings || {}) as SavedEvergreenSettings;
        setGlobalSettings({
          defaultMinIntervalDays: settings.defaultMinIntervalDays || 28,
          defaultMaxCycles: settings.defaultMaxCycles || 3,
          defaultUseAIVariations: settings.defaultUseAIVariations !== false,
        });
        // Update adding config with loaded defaults
        setAddingConfig({
          enabled: false,
          minIntervalDays: settings.defaultMinIntervalDays || 28,
          maxCycles: settings.defaultMaxCycles || 3,
          useAIVariations: settings.defaultUseAIVariations !== false,
        });
      }

      // Only show error if ALL requests failed AND we got actual error responses
      // Don't show error for empty data or if backend isn't deployed yet
      const allFailed = results.every(r => r.status === 'rejected');
      if (allFailed) {
        console.warn('[Evergreen] All requests failed:', results.map(r => (r.status === 'rejected' ? (r.reason as Error | undefined)?.message : undefined)));
        // Don't show error to user - just show empty state instead
      }
    } catch (err) {
      console.warn('[Evergreen] Load error:', (err as Error).message);
      // Don't show error to user - gracefully degrade to empty state
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [selectedAccount, onPostCountChange, accounts]); // Added accounts for channelType lookup

  // Only load data when tab becomes active (and hasn't loaded yet, or account changed)
  useEffect(() => {
    if (isActive && !hasLoaded) {
      loadData();
    }
  }, [isActive, hasLoaded, loadData]);

  // Reload when account changes while active
  useEffect(() => {
    if (isActive && hasLoaded) {
      loadData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccount]);

  // Sync with account context
  useEffect(() => {
    if (selectedAccountId && selectedAccountId !== selectedAccount) {
      setSelectedAccount(selectedAccountId);
    }
  }, [selectedAccountId, selectedAccount]);

  const handleDeletePost = (post: EvergreenPost): void => {
    setDeletingPost(post);
  };

  const confirmDelete = async (): Promise<void> => {
    // The modal only renders its button while a post is being deleted
    const post = deletingPost as EvergreenPost;
    try {
      await evergreenService.deleteEvergreenPost(post.id);
      setPosts(posts.filter(p => p.id !== post.id));
      setDeletingPost(null);
      notifications.show({
        title: 'Post removed',
        message: 'Removed from evergreen library',
        color: 'green',
      });
    } catch (err) {
      setError((err as Error).message);
      notifications.show({
        title: 'Failed to remove post',
        message: (err as Error).message,
        color: 'red',
      });
    }
  };

  const handleUpdateConfig = async (postId: string, updates: RecyclingConfig | undefined): Promise<void> => {
    try {
      await evergreenService.updateEvergreenPost(postId, { recyclingConfig: updates });
      await loadData();
      setEditingPost(null);
      notifications.show({
        title: 'Settings updated',
        message: 'Recycling settings saved',
        color: 'green',
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handlePreviewVariations = async (post: EvergreenPost): Promise<void> => {
    setPreviewPost(post);
    setLoadingVariations(true);
    setVariations([]);
    setEditedVariations({});
    try {
      console.log('[Evergreen] Requesting variations for post:', post.id);
      const result = await evergreenService.previewVariations(post.id, { count: 3 });
      console.log('[Evergreen] Received variations:', result);
      const resultVariations = result.variations as string[] | undefined;

      if (!resultVariations || resultVariations.length === 0) {
        notifications.show({
          title: 'No variations generated',
          message: 'The AI service did not return any variations. Please try again.',
          color: 'yellow',
        });
      } else {
        setVariations(resultVariations);
        // Initialize edited variations with original text
        const initialEdited: Record<number, string> = {};
        resultVariations.forEach((v, idx) => {
          initialEdited[idx] = v;
        });
        setEditedVariations(initialEdited);
        notifications.show({
          title: 'Variations generated!',
          message: `Created ${resultVariations.length} variations`,
          color: 'green',
        });
      }
    } catch (err) {
      console.error('[Evergreen] Variation error:', err);
      notifications.show({
        title: 'Could not generate variations',
        message: (err as Error).message || 'Unknown error occurred',
        color: 'red',
      });
    } finally {
      setLoadingVariations(false);
    }
  };

  const handleSelectVariation = async (index: number): Promise<void> => {
    if (!previewPost) {
      console.error('[Evergreen] No post selected for variation');
      return;
    }

    // Use edited version if available, otherwise use original
    const variationText = editedVariations[index] || variations[index];

    if (!variationText || variationText.trim().length === 0) {
      notifications.show({
        title: 'Empty variation',
        message: 'Please enter some text for the variation',
        color: 'yellow',
      });
      return;
    }

    setApplyingVariation(true);
    try {
      // Update the post content with the selected (possibly edited) variation
      await evergreenService.updateEvergreenPost(previewPost.id, {
        originalContent: variationText,
      });

      // Reload data from backend to ensure we have the latest state
      await loadData();

      // Close modal and reset
      setPreviewPost(null);
      setVariations([]);
      setEditedVariations({});

      notifications.show({
        title: 'Variation applied!',
        message: `Selected variation ${index + 1} as the new content`,
        color: 'green',
      });
    } catch (err) {
      console.error('[Evergreen] Failed to apply variation:', err);
      notifications.show({
        title: 'Failed to apply variation',
        message: (err as Error).message || 'Could not update post content',
        color: 'red',
      });
      // Keep modal open on error so user can try again
    } finally {
      setApplyingVariation(false);
    }
  };

  const handleRecycleNow = async (post: EvergreenPost): Promise<void> => {
    try {
      await evergreenService.recycleNow(post.id, { scheduledFor: new Date() });
      await loadData();
      notifications.show({
        title: 'Post recycled!',
        message: 'A fresh variation has been added to your queue',
        color: 'green',
      });
    } catch (err) {
      console.error('[Evergreen] Failed to recycle post:', err);
      notifications.show({
        title: 'Failed to recycle post',
        message: (err as Error).message || 'Could not schedule recycle',
        color: 'red',
      });
    }
  };

  const handleAddSuggestion = (suggestion: EvergreenSuggestion): void => {
    // Show configuration modal first
    setAddingPost(suggestion);
    setAddingConfig({
      enabled: true, // Auto-recycle ON by default
      minIntervalDays: 28,
      maxCycles: 3,
      useAIVariations: true,
    });
  };

  const confirmAddPost = async (): Promise<void> => {
    // The modal only renders its button while a suggestion is being added
    const addingPostData = addingPost as EvergreenSuggestion;
    try {
      await evergreenService.createEvergreenPost({
        sourcePostId: addingPostData.postId,
        content: addingPostData.content,
        channelType: addingPostData.channelType,
        accountId: addingPostData.accountId,
        qualificationMethod: 'auto_engagement',
        engagementScore: addingPostData.engagementScore || addingPostData.score,
        engagementMetrics: addingPostData.metrics,
        recyclingConfig: addingConfig,
      });
      setSuggestions(suggestions.filter(s => s.postId !== addingPostData.postId));
      setAddingPost(null);
      await loadData();
      notifications.show({
        title: 'Added to library!',
        message: addingConfig.enabled
          ? 'Post is active and will be automatically recycled based on your settings'
          : 'Post added. Enable auto-recycle in settings to start recycling.',
        color: 'green',
      });
    } catch (err) {
      setError((err as Error).message);
      notifications.show({
        title: 'Failed to add post',
        message: (err as Error).message,
        color: 'red',
      });
    }
  };

  const saveGlobalSettings = async (): Promise<void> => {
    setLoadingGlobalSettings(true);
    try {
      await evergreenService.updateSettings(globalSettings);
      setShowGlobalSettings(false);
      notifications.show({
        title: 'Settings saved!',
        message: 'New posts will use these defaults',
        color: 'green',
      });
    } catch (err) {
      notifications.show({
        title: 'Failed to save settings',
        message: (err as Error).message,
        color: 'red',
      });
    } finally {
      setLoadingGlobalSettings(false);
    }
  };

  const toggleHistoryExpand = (postId: string): void => {
    setExpandedHistory(prev => ({ ...prev, [postId]: !prev[postId] }));
  };

  const getChannelBadge = (channelType: string | undefined): JSX.Element | null => {
    const config = CHANNEL_CONFIG[channelType as ChannelType] as ChannelConfig | undefined;
    return config ? (
      <Badge size="xs" color={config.color} variant="dot">
        {config.name}
      </Badge>
    ) : null;
  };

  const formatDate = (date: TimestampLike | undefined): string => {
    if (!date) return 'N/A';
    return new Date(date as string | number | Date).toLocaleDateString(getAppLocale(), {
      month: 'short',
      day: 'numeric',
    });
  };

  // Helper to safely convert Firestore Timestamp or date string to Date
  const toDate = (value: TimestampLike | undefined): Date | null => {
    if (!value) return null;
    const stamp = value as { toDate?: () => Date; seconds?: number };
    // Handle Firestore Timestamp object
    if (typeof stamp.toDate === 'function') {
      return stamp.toDate();
    }
    // Handle seconds/nanoseconds format from Firestore
    if (stamp.seconds) {
      return new Date(stamp.seconds * 1000);
    }
    // Handle ISO string or other Date-compatible value
    const date = new Date(value as string | number | Date);
    return isNaN(date.getTime()) ? null : date;
  };

  // Get post status for visual indicators
  const getPostStatus = (post: EvergreenPost): PostStatus => {
    if (!post.recyclingConfig?.enabled) {
      return { label: 'Paused', color: 'gray', icon: IconPlayerPause };
    }
    const maxCycles = Number(post.recyclingConfig?.maxCycles || 0);
    const completed = post.recyclingConfig?.cyclesCompleted || 0;
    if (maxCycles > 0 && completed >= maxCycles) {
      return { label: 'Completed', color: 'blue', icon: IconCheck };
    }
    // Check if ready to recycle - safely handle Firestore Timestamp
    const lastRecycled = toDate(post.lastRecycledAt);
    const minInterval = Number(post.recyclingConfig?.minIntervalDays || 28);
    const daysSinceRecycle = lastRecycled
      ? Math.floor((Date.now() - lastRecycled.getTime()) / (1000 * 60 * 60 * 24))
      : minInterval + 1; // If never recycled, it's ready

    if (daysSinceRecycle >= minInterval) {
      return { label: 'Ready', color: 'green', icon: IconPlayerPlay };
    }
    return { label: 'Scheduled', color: 'violet', icon: IconClock };
  };

  // Helper to get channel icon component
  const getChannelIcon = (channelType: string): TablerIcon => {
    switch (channelType) {
      case 'threads': return IconBrandThreads;
      case 'bluesky': return IconCloud;
      case 'mastodon': return IconBrandMastodon;
      case 'instagram': return IconBrandMeta;
      case 'facebook': return IconBrandMeta;
      default: return IconCloud;
    }
  };

  const accountOptions: AccountOption[] = (accounts || [])
    .filter(acc => acc && (acc.accountId || acc.id))
    .map((acc): AccountOption => {
      const Icon = getChannelIcon(acc.channelType);
      return {
        value: (acc.accountId || acc.id) as string,
        label: (acc.username || acc.handle || acc.displayName || 'Unknown') as string,
        channelType: acc.channelType,
        icon: Icon,
      };
    });

  const displayedSuggestions = showAllSuggestions ? suggestions : suggestions.slice(0, 3);
  const readyPosts = posts.filter(p => getPostStatus(p).label === 'Ready');

  // Loading skeleton
  if (loading) {
    return (
      <Stack gap="lg">
        <Group justify="space-between">
          <Skeleton height={40} width={200} />
          <Skeleton height={32} width={150} />
        </Group>
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
          {[1, 2, 3, 4].map(i => (
            <Skeleton key={i} height={70} radius="md" />
          ))}
        </SimpleGrid>
        <Stack gap="sm">
          {[1, 2, 3].map(i => (
            <Skeleton key={i} height={100} radius="md" />
          ))}
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      {/* Header */}
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <Group gap="sm">
          <ThemeIcon size={32} radius="xl" color="green" variant="light">
            <IconLeaf size={18} />
          </ThemeIcon>
          <Box>
            <Group gap="xs">
              <Text fw={600} size="lg">Evergreen Library</Text>
              {posts.length > 0 && (
                <Badge size="sm" variant="light" color="green">{posts.length}</Badge>
              )}
            </Group>
            <Text c="dimmed" size="xs">
              Auto-recycle your best content
            </Text>
          </Box>
        </Group>
        <Group gap="xs">
          <Select
            placeholder="All accounts"
            data={[{ value: '', label: 'All accounts' }, ...accountOptions]}
            value={selectedAccount || ''}
            onChange={(val: string | null) => setSelectedAccount(val || null)}
            clearable
            size="xs"
            w={isMobile ? 140 : 180}
            renderOption={({ option }: ComboboxLikeRenderOptionInput<ComboboxItem>) => {
              const Icon = (option as AccountOption).icon;
              return (
                <Group gap="xs" wrap="nowrap">
                  {Icon && <Icon size={14} />}
                  <Text size="xs" truncate>{option.label}</Text>
                </Group>
              );
            }}
          />
          <Tooltip label="Refresh">
            <ActionIcon variant="subtle" onClick={loadData}>
              <IconRefresh size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>

      {error && (
        <Alert icon={<IconAlertCircle size={16} />} color="red" onClose={() => setError(null)} withCloseButton>
          {error}
        </Alert>
      )}

      {/* Stats - Collapsible on mobile */}
      {stats && (
        <SimpleGrid cols={{ base: 2, xs: 2, sm: 4 }} spacing="sm">
          <Paper p="sm" radius="md" withBorder>
            <Text size="xs" c="dimmed">Total Posts</Text>
            <Text size="lg" fw={700}>{stats.totalPosts || 0}</Text>
          </Paper>
          <Paper p="sm" radius="md" withBorder>
            <Group gap={4}>
              <Text size="xs" c="dimmed">Active</Text>
              <Tooltip label="Posts currently being recycled">
                <IconInfoCircle size={12} style={{ opacity: 0.5 }} />
              </Tooltip>
            </Group>
            <Text size="lg" fw={700} c="green">{stats.activePosts || 0}</Text>
          </Paper>
          <Paper p="sm" radius="md" withBorder>
            <Group gap={4}>
              <Text size="xs" c="dimmed">Recycled</Text>
              <Tooltip label="Total times posts have been recycled">
                <IconInfoCircle size={12} style={{ opacity: 0.5 }} />
              </Tooltip>
            </Group>
            <Text size="lg" fw={700} c="blue">{stats.totalRecycles || 0}</Text>
          </Paper>
          <Paper p="sm" radius="md" withBorder>
            <Text size="xs" c="dimmed">This Month</Text>
            <Group gap="xs" align="baseline">
              <Text size="lg" fw={700}>{stats.recyclesThisMonth || 0}</Text>
              {!isPremium && (
                <Text size="xs" c="dimmed">/ 5</Text>
              )}
            </Group>
          </Paper>
        </SimpleGrid>
      )}

      {/* Global Settings Section */}
      <Card p="md" radius="md" withBorder>
        <Group justify="space-between" mb={showGlobalSettings ? "md" : 0}>
          <Group gap="xs">
            <IconSettings size={18} />
            <Text fw={600} size="sm">Default Recycling Settings</Text>
          </Group>
          <Button
            variant="subtle"
            size="xs"
            onClick={() => setShowGlobalSettings(!showGlobalSettings)}
            rightSection={showGlobalSettings ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          >
            {showGlobalSettings ? 'Hide' : 'Configure'}
          </Button>
        </Group>

        <Collapse in={showGlobalSettings}>
          <Stack gap="md" mt="md">
            <Text size="xs" c="dimmed">
              These settings will be used as defaults when adding new posts to your evergreen library.
            </Text>

            <NumberInput
              label="Default days between recycles"
              description="How many days to wait before recycling again"
              value={globalSettings.defaultMinIntervalDays}
              min={7}
              max={365}
              suffix=" days"
              onChange={(val: NumberInputValue) => setGlobalSettings({ ...globalSettings, defaultMinIntervalDays: val })}
            />

            <NumberInput
              label="Default maximum recycles"
              description="How many times to recycle each post (0 = unlimited)"
              value={globalSettings.defaultMaxCycles}
              min={0}
              max={100}
              onChange={(val: NumberInputValue) => setGlobalSettings({ ...globalSettings, defaultMaxCycles: val })}
            />

            <Switch
              label="Use AI variations by default"
              description="Generate fresh variations each time (recommended)"
              checked={globalSettings.defaultUseAIVariations}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGlobalSettings({ ...globalSettings, defaultUseAIVariations: e.target.checked })}
            />

            <Group justify="flex-end">
              <Button
                variant="subtle"
                size="xs"
                onClick={() => setShowGlobalSettings(false)}
              >
                Cancel
              </Button>
              <Button
                size="xs"
                color="green"
                onClick={saveGlobalSettings}
                loading={loadingGlobalSettings}
              >
                Save Defaults
              </Button>
            </Group>
          </Stack>
        </Collapse>
      </Card>

      {/* Suggestions Section - Primary focus when library is empty or has suggestions */}
      {suggestions.length > 0 && (
        <Card
          p="md"
          radius="md"
          withBorder
        >
          <Group gap="xs" mb="sm" justify="space-between">
            <Group gap="xs">
              <IconBulb size={18} />
              <Text fw={600} size="sm">AI Suggestions</Text>
              <Badge size="xs" color="green" variant="light">{suggestions.length} found</Badge>
            </Group>
            {suggestions.length > 3 && (
              <Button
                variant="subtle"
                size="xs"
                onClick={() => setShowAllSuggestions(!showAllSuggestions)}
              >
                {showAllSuggestions ? 'Show less' : `View all ${suggestions.length}`}
              </Button>
            )}
          </Group>
          <Text size="xs" c="dimmed" mb="md">
            We found high-performing posts that would be great for recycling. Click "Add" to include them!
          </Text>
          <Stack gap="xs">
            {displayedSuggestions.map((suggestion) => (
              <Paper
                key={suggestion.postId}
                p="sm"
                radius="sm"
                withBorder
              >
                <Group justify="space-between" wrap={isMobile ? "wrap" : "nowrap"} gap="sm">
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" lineClamp={2}>{suggestion.content}</Text>
                    <Group gap="xs" mt={6}>
                      {getChannelBadge(suggestion.channelType)}
                      <Badge size="xs" variant="outline" color="green">
                        <IconChartBar size={10} style={{ marginRight: 4 }} />
                        Score: {Math.round(suggestion.engagementScore || suggestion.score || 0)}
                      </Badge>
                      {suggestion.metrics && (
                        <Text size="xs" c="dimmed">
                          {suggestion.metrics.likes || 0} likes
                        </Text>
                      )}
                    </Group>
                  </Box>
                  <Button
                    size="xs"
                    color="green"
                    leftSection={<IconPlus size={14} />}
                    onClick={() => handleAddSuggestion(suggestion)}
                  >
                    Add
                  </Button>
                </Group>
              </Paper>
            ))}
          </Stack>
        </Card>
      )}

      {/* Empty State */}
      {posts.length === 0 && suggestions.length === 0 && (
        <EmptyState
          icon={IconLeaf}
          emoji="🌲"
          title="No evergreen posts yet"
          description="Your best posts will appear here as suggestions. Once added, they'll be automatically recycled to keep your content fresh!"
          color="green"
        />
      )}

      {/* Posts with suggestions but no library posts */}
      {posts.length === 0 && suggestions.length > 0 && (
        <Paper p="lg" radius="md" withBorder>
          <Stack align="center" gap="md">
            <ThemeIcon size={50} radius="xl" color="green" variant="light">
              <IconLeaf size={28} />
            </ThemeIcon>
            <Text fw={500} ta="center">Add suggestions above to start your library</Text>
            <Text size="sm" c="dimmed" ta="center" maw={400}>
              We found {suggestions.length} posts that would be perfect for recycling.
              Add them to start automating your best content!
            </Text>
          </Stack>
        </Paper>
      )}

      {/* Posts List */}
      {posts.length > 0 && (
        <Stack gap="sm">
          {/* Ready to recycle banner */}
          {readyPosts.length > 0 && (
            <Alert
              icon={<IconPlayerPlay size={16} />}
              color="green"
              variant="light"
              title={`${readyPosts.length} post${readyPosts.length > 1 ? 's' : ''} ready to recycle`}
            >
              <Text size="xs">These posts are due for recycling based on your settings.</Text>
            </Alert>
          )}

          {posts.map((post) => {
            const status = getPostStatus(post);
            const StatusIcon = status.icon;

            return (
              <Card key={post.id} p="md" radius="md" withBorder>
                <Stack gap="sm">
                  {/* Header row */}
                  <Group justify="space-between" align="flex-start" wrap="nowrap">
                    <Group gap="xs" wrap="wrap">
                      {getChannelBadge(post.channelType)}
                      <Badge
                        size="xs"
                        color={status.color}
                        variant="light"
                        leftSection={<StatusIcon size={10} />}
                      >
                        {status.label}
                      </Badge>
                      {(post.recyclingConfig?.cyclesCompleted ?? 0) > 0 && (
                        <Badge size="xs" variant="outline" color="gray">
                          <IconRepeat size={10} style={{ marginRight: 4 }} />
                          {post.recyclingConfig?.cyclesCompleted}x
                        </Badge>
                      )}
                    </Group>
                    <Menu shadow="md" width={160} position="bottom-end">
                      <Menu.Target>
                        <ActionIcon variant="subtle" size="sm">
                          <IconDotsVertical size={14} />
                        </ActionIcon>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          leftSection={<IconEye size={14} />}
                          onClick={() => handlePreviewVariations(post)}
                        >
                          Preview Variations
                        </Menu.Item>
                        <Menu.Item
                          leftSection={<IconEdit size={14} />}
                          onClick={() => setEditingPost(post)}
                        >
                          Edit Settings
                        </Menu.Item>
                        <Menu.Divider />
                        <Menu.Item
                          leftSection={<IconTrash size={14} />}
                          color="red"
                          onClick={() => handleDeletePost(post)}
                        >
                          Remove
                        </Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  </Group>

                  {/* Content */}
                  <Text size="sm" lineClamp={2}>{post.originalContent}</Text>

                  {/* Footer row */}
                  <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                    <Group gap="md">
                      <Text size="xs" c="dimmed">
                        <IconCalendar size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                        Added {formatDate(post.createdAt)}
                      </Text>
                      {post.lastRecycledAt && (
                        <Text size="xs" c="dimmed">
                          Last: {formatDate(post.lastRecycledAt)}
                        </Text>
                      )}
                    </Group>

                    {/* Show Recycle Now button for ready posts */}
                    {status.label === 'Ready' && (
                      <Button
                        size="xs"
                        variant="light"
                        color="green"
                        leftSection={<IconPlayerPlay size={14} />}
                        onClick={() => handleRecycleNow(post)}
                      >
                        Recycle Now
                      </Button>
                    )}
                  </Group>

                  {/* Recycling History (expandable) */}
                  {(post.recyclingHistory?.length ?? 0) > 0 && (
                    <>
                      <Divider />
                      <Box>
                        <Button
                          variant="subtle"
                          size="xs"
                          onClick={() => toggleHistoryExpand(post.id)}
                          rightSection={expandedHistory[post.id] ? <IconChevronUp size={12} /> : <IconChevronDown size={12} />}
                          px={0}
                        >
                          <IconHistory size={12} style={{ marginRight: 4 }} />
                          History ({post.recyclingHistory?.length})
                        </Button>
                        <Collapse in={Boolean(expandedHistory[post.id])}>
                          <Stack gap="xs" mt="xs" pl="md">
                            {post.recyclingHistory?.slice(0, 5).map((entry, idx) => (
                              <Group key={idx} gap="xs">
                                <Text size="xs" c="dimmed">
                                  {formatDate(entry.recycledAt)}
                                </Text>
                                {getChannelBadge(entry.channelType)}
                              </Group>
                            ))}
                            {(post.recyclingHistory?.length ?? 0) > 5 && (
                              <Text size="xs" c="dimmed">
                                +{(post.recyclingHistory?.length ?? 0) - 5} more
                              </Text>
                            )}
                          </Stack>
                        </Collapse>
                      </Box>
                    </>
                  )}
                </Stack>
              </Card>
            );
          })}
        </Stack>
      )}

      {/* Edit Settings Modal */}
      <Modal
        opened={!!editingPost}
        onClose={() => setEditingPost(null)}
        title={
          <Group gap="xs">
            <IconEdit size={18} />
            <Text fw={600}>Recycling Settings</Text>
          </Group>
        }
        size={isMobile ? "full" : "md"}
      >
        {editingPost && (
          <Stack gap="md">
            <Switch
              label="Enable automatic recycling"
              description="When enabled, this post will be recycled based on your settings"
              checked={editingPost.recyclingConfig?.enabled}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditingPost({
                ...editingPost,
                recyclingConfig: { ...editingPost.recyclingConfig, enabled: e.target.checked }
              })}
            />

            <Divider />

            <NumberInput
              label="Days between recycles"
              description="Minimum time before this post can be recycled again"
              value={editingPost.recyclingConfig?.minIntervalDays || 28}
              min={7}
              max={365}
              suffix=" days"
              onChange={(val: NumberInputValue) => setEditingPost({
                ...editingPost,
                recyclingConfig: { ...editingPost.recyclingConfig, minIntervalDays: val }
              })}
            />

            <Box>
              <Checkbox
                label="Unlimited recycles"
                description="Keep recycling forever, or set a max"
                checked={(editingPost.recyclingConfig?.maxCycles || 0) === 0}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditingPost({
                  ...editingPost,
                  recyclingConfig: {
                    ...editingPost.recyclingConfig,
                    maxCycles: e.target.checked ? 0 : 10
                  }
                })}
                mb="xs"
              />
              {Number(editingPost.recyclingConfig?.maxCycles || 0) > 0 && (
                <NumberInput
                  label="Maximum recycles"
                  value={editingPost.recyclingConfig?.maxCycles || 10}
                  min={1}
                  max={100}
                  onChange={(val: NumberInputValue) => setEditingPost({
                    ...editingPost,
                    recyclingConfig: { ...editingPost.recyclingConfig, maxCycles: val }
                  })}
                />
              )}
            </Box>

            <Divider />

            <Switch
              label={
                <Group gap="xs">
                  <Text size="sm">Use AI variations</Text>
                  <Tooltip
                    label="AI rewrites your post to keep it fresh while maintaining your message and tone"
                    multiline
                    w={250}
                  >
                    <IconInfoCircle size={14} style={{ opacity: 0.5 }} />
                  </Tooltip>
                </Group>
              }
              description="Generate fresh variations each time (recommended)"
              checked={editingPost.recyclingConfig?.useAIVariations}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditingPost({
                ...editingPost,
                recyclingConfig: { ...editingPost.recyclingConfig, useAIVariations: e.target.checked }
              })}
            />

            <Group justify="flex-end" mt="md">
              <Button variant="subtle" onClick={() => setEditingPost(null)}>Cancel</Button>
              <Button
                color="green"
                onClick={() => handleUpdateConfig(editingPost.id, editingPost.recyclingConfig)}
              >
                Save Settings
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* Preview Variations Modal */}
      <Modal
        opened={!!previewPost}
        onClose={() => {
          if (!applyingVariation) {
            setPreviewPost(null);
            setVariations([]);
            setEditedVariations({});
          }
        }}
        closeOnClickOutside={!applyingVariation}
        closeOnEscape={!applyingVariation}
        title={
          <Group gap="xs">
            <IconSparkles size={18} />
            <Text fw={600}>AI Variations Preview</Text>
          </Group>
        }
        size={isMobile ? "full" : "lg"}
      >
        {previewPost && (
          <Stack gap="md">
            <Paper p="sm" radius="sm" withBorder>
              <Text size="xs" c="dimmed" mb={4}>Original post</Text>
              <Text size="sm">{previewPost.originalContent}</Text>
            </Paper>

            <Divider label="Generated Variations" labelPosition="center" />

            {loadingVariations ? (
              <Stack gap="sm" py="lg">
                <Center>
                  <Loader size="sm" />
                </Center>
                <Text size="sm" c="dimmed" ta="center">
                  Generating fresh variations...
                </Text>
                <Progress value={50} animated color="green" size="xs" />
              </Stack>
            ) : variations.length > 0 ? (
              <Stack gap="sm">
                {variations.map((v, idx) => (
                  <Paper key={idx} p="sm" radius="sm" withBorder>
                    <Group justify="space-between" mb="xs">
                      <Badge size="xs" variant="light">Variation {idx + 1}</Badge>
                      <Button
                        size="xs"
                        variant="light"
                        color="green"
                        onClick={() => handleSelectVariation(idx)}
                        leftSection={<IconCheck size={14} />}
                        disabled={applyingVariation}
                        loading={applyingVariation}
                      >
                        Use This
                      </Button>
                    </Group>
                    <Textarea
                      value={editedVariations[idx] || v}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setEditedVariations({
                        ...editedVariations,
                        [idx]: e.target.value
                      })}
                      autosize
                      minRows={2}
                      maxRows={8}
                      placeholder="Edit variation text..."
                      disabled={applyingVariation}
                    />
                  </Paper>
                ))}
              </Stack>
            ) : (
              <Paper p="lg" radius="sm" withBorder>
                <Text size="sm" c="dimmed" ta="center">
                  Click below to generate variations
                </Text>
                <Center mt="md">
                  <Button
                    variant="light"
                    color="green"
                    onClick={() => handlePreviewVariations(previewPost)}
                    leftSection={<IconSparkles size={16} />}
                    disabled={loadingVariations}
                    loading={loadingVariations}
                  >
                    Generate Variations
                  </Button>
                </Center>
              </Paper>
            )}
          </Stack>
        )}
      </Modal>

      {/* Add Post Configuration Modal */}
      <Modal
        opened={!!addingPost}
        onClose={() => setAddingPost(null)}
        title={
          <Group gap="xs">
            <IconLeaf size={18} />
            <Text fw={600}>Configure Recycling</Text>
          </Group>
        }
        size="md"
      >
        {addingPost && (
          <Stack gap="md">
            <Paper p="sm" radius="sm" withBorder>
              <Text size="xs" c="dimmed" mb={4}>Post to add</Text>
              <Text size="sm" lineClamp={3}>{addingPost.content}</Text>
              <Group gap="xs" mt={6}>
                {getChannelBadge(addingPost.channelType)}
                <Badge size="xs" variant="outline" color="green">
                  Score: {Math.round(addingPost.engagementScore || addingPost.score || 0)}
                </Badge>
              </Group>
            </Paper>

            <Divider label="Recycling Settings" labelPosition="center" />

            <Switch
              label={
                <Group gap="xs">
                  <Text size="sm">Enable automatic recycling</Text>
                  <Tooltip
                    label="When enabled, this post will be automatically recycled based on your settings below"
                    multiline
                    w={250}
                  >
                    <IconInfoCircle size={14} style={{ opacity: 0.5 }} />
                  </Tooltip>
                </Group>
              }
              description="Turn this on to start recycling this post automatically"
              checked={addingConfig.enabled}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAddingConfig({ ...addingConfig, enabled: e.target.checked })}
            />

            <NumberInput
              label="Days between recycles"
              description="How many days to wait before recycling again"
              value={addingConfig.minIntervalDays}
              min={7}
              max={365}
              suffix=" days"
              onChange={(val: NumberInputValue) => setAddingConfig({ ...addingConfig, minIntervalDays: val })}
            />

            <Box>
              <Checkbox
                label="Unlimited recycles"
                description="Keep recycling forever, or set a maximum"
                checked={addingConfig.maxCycles === 0}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAddingConfig({
                  ...addingConfig,
                  maxCycles: e.target.checked ? 0 : 3
                })}
                mb="xs"
              />
              {Number(addingConfig.maxCycles) > 0 && (
                <NumberInput
                  label="Maximum recycles"
                  value={addingConfig.maxCycles}
                  min={1}
                  max={100}
                  onChange={(val: NumberInputValue) => setAddingConfig({ ...addingConfig, maxCycles: val })}
                />
              )}
            </Box>

            <Switch
              label={
                <Group gap="xs">
                  <Text size="sm">Use AI variations</Text>
                  <Tooltip
                    label="AI rewrites your post to keep it fresh while maintaining your message and tone"
                    multiline
                    w={250}
                  >
                    <IconInfoCircle size={14} style={{ opacity: 0.5 }} />
                  </Tooltip>
                </Group>
              }
              description="Generate fresh variations each time (recommended)"
              checked={addingConfig.useAIVariations}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAddingConfig({ ...addingConfig, useAIVariations: e.target.checked })}
            />

            <Group justify="flex-end" mt="md">
              <Button variant="subtle" onClick={() => setAddingPost(null)}>Cancel</Button>
              <Button
                color="green"
                onClick={confirmAddPost}
                leftSection={<IconPlus size={16} />}
              >
                Add to Library
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        opened={!!deletingPost}
        onClose={() => setDeletingPost(null)}
        title={
          <Group gap="xs">
            <IconTrash size={18} />
            <Text fw={600}>Remove Post</Text>
          </Group>
        }
        size="sm"
      >
        {deletingPost && (
          <Stack gap="md">
            <Text size="sm">
              Are you sure you want to remove this post from your evergreen library?
            </Text>

            <Paper p="sm" radius="sm" withBorder>
              <Text size="sm" lineClamp={3}>{deletingPost.originalContent}</Text>
            </Paper>

            <Alert icon={<IconAlertCircle size={16} />} color="yellow" variant="light">
              <Text size="xs">
                This won't delete the original post, just remove it from automatic recycling.
              </Text>
            </Alert>

            <Group justify="flex-end" gap="xs">
              <Button variant="subtle" onClick={() => setDeletingPost(null)}>
                Cancel
              </Button>
              <Button
                color="red"
                onClick={confirmDelete}
                leftSection={<IconTrash size={16} />}
              >
                Remove from Library
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

    </Stack>
  );
};

export default EvergreenLibraryView;
