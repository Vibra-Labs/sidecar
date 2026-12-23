import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import type { DragStart, DropResult } from '@hello-pangea/dnd';
import {
  Container,
  Text,
  Group,
  Stack,
  Paper,
  Button,
  ActionIcon,
  Loader,
  Modal,
  Textarea,
  TextInput,
  Alert,
  Tabs,
  NumberInput,
  SegmentedControl,
  SimpleGrid,
  Tooltip,
  Checkbox,
  Chip,
  Box,
  Collapse,
  Image,
  Anchor,
  CloseButton,
  Menu,
  UnstyledButton,
} from '@mantine/core';
import { DateInput, DateTimePicker } from '@mantine/dates';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconCalendar,
  IconClock,
  IconEdit,
  IconTrash,
  IconAlertCircle,
  IconRefresh,
  IconCalendarTime,
  IconPlus,
  IconSparkles,
  IconChevronDown,
  IconChevronUp,
  IconDownload,
  IconCheck,
  IconSend,
  IconNote,
  IconLink,
  IconHeart,
  IconMessageCircle,
  IconRepeat,
  IconFileImport,
  IconChevronLeft,
  IconChevronRight,
  IconDots,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useAuth } from '../contexts/AuthContext';
import MobileQueue from '../components/queue/MobileQueue';
import { useAccount } from '../contexts/AccountContext';
import { useImpersonation } from '../contexts/ImpersonationContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import aiAnalysisService from '../services/aiAnalysisService';
import progressTrackingService from '../services/progressTracking';
import analyticsService from '../services/analyticsService';
import threadsApiService from '../services/threadsApi';
import apiService from '../services/api';
import { channelApiService, CHANNEL_CONFIG } from '../services/channelApi';
import mastodonApiService from '../services/mastodonApi';
import { useBilling } from '../contexts/BillingContext';
import PostCreatorModal from '../components/PostCreatorModal';
import QueueCalendarView from '../components/QueueCalendarView';
import CalendarNotes from '../components/CalendarNotes';
import BulkEditModal from '../components/BulkEditModal';
import CSVUploadModal from '../components/CSVUploadModal';
import EmptyState from '../components/EmptyState';
import PostCardSkeleton from '../components/PostCardSkeleton';
import MultiAccountSelector from '../components/MultiAccountSelector';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import MediaLibraryView from '../components/MediaLibraryView';
import EvergreenLibraryView from '../components/EvergreenLibraryView';
import BulkRescheduleModal from '../components/BulkRescheduleModal';
import UpgradeModal from '../components/UpgradeModal';
import { FREE_LIMITS } from '../config/pricing';
import { CHANNEL_TYPES } from '../constants/channels';
import { celebrateFirstPost } from '../utils/celebrations';
import { downloadCSV } from '../utils/csv';
import PlatformMark, { findPostAvatarUrl, getPlatformName } from '../components/PlatformMark';
import {
  addDays,
  getWeekStart,
  getWeekDays,
  getRangeParts,
  groupPostsByDay,
  countPostsLeft,
  getOpenQueueSlots,
  getPostStatus,
  readQueueSlotSettings,
  readCalendarNotes,
} from '../utils/queueCalendar';
import type { DateInput as DateValue } from '../utils/analyticsInsights';
import type { ChannelType } from '../services/channelApi';
import type { GeneratedPost, GeneratedPostEdit, GeneratedPostInput } from '../services/api';
import type { PagedPost } from '../services/postPagination';
import type { BulkEditPost } from '../components/BulkEditModal';
import type { SelectorAccount } from '../components/MultiAccountSelector';
import type { MobileQueueDraft } from '../components/queue/MobileQueue';
import type { CalendarNoteEntry } from '../components/QueueCalendarView';
import './Queue.css';
import { getAppLocale } from '../utils/locale';

const QUEUE_TABS = ['scheduled', 'generated', 'published', 'evergreen', 'media'];
const HISTORY_PAGE_SIZE = 50;
// Tabs shown under the More menu instead of in the tab row
const MORE_TABS = ['evergreen', 'media'];

type ViewMode = 'calendar' | 'list';
type CalendarRange = 'week' | 'month';
type StatusFilter = 'all' | 'scheduled' | 'failed';
type ScheduleMode = 'times' | 'random';
type CacheType = 'scheduled' | 'generated' | 'history';

interface QueueMedia {
  type?: string;
  url?: string;
}

/** A post in the queue (scheduled, overdue or failed). A type alias so it can be sent as a ScheduledPost. */
type QueueScheduledPost = {
  id: string;
  scheduledFor: string;
  status?: string;
  content?: string;
  text?: string;
  reasoning?: string;
  confidence?: number;
  channelType?: string;
  accountId?: string;
  accountHandle?: string;
  failureReason?: string;
  media?: QueueMedia[];
  image?: string;
  mediaUrls?: string[];
  crossPostGroupId?: string;
  createdAt?: string;
};

/** A saved AI draft in the Drafts tab. */
interface QueueDraft extends GeneratedPost {
  reasoning?: string;
  confidence?: number;
  createdAt?: string;
}

interface HistoryMedia {
  url?: string;
  thumb?: string;
  fullsize?: string;
}

interface HistoryMetrics {
  likes?: number;
  replies?: number;
  reposts?: number;
  views?: number;
  quotes?: number;
}

/** A published post from the platform, in any platform's shape. */
interface HistoryPost extends PagedPost {
  id?: string;
  mastodonPostId?: string;
  blueskyPostUri?: string;
  threadsPostId?: string;
  uri?: string;
  postId?: string;
  timestamp?: string;
  createdAt?: string;
  indexedAt?: string;
  text?: string;
  content?: string;
  record?: { text?: string; likeCount?: number; replyCount?: number; repostCount?: number };
  likes?: number;
  likeCount?: number;
  replies?: number;
  replyCount?: number;
  reposts?: number;
  repostCount?: number;
  views?: number;
  quotes?: number;
  metrics?: HistoryMetrics;
  media?: HistoryMedia[];
  embed?: { images?: HistoryMedia[] };
  permalink?: string;
  url?: string;
}

interface SyncState {
  attempted: boolean;
  failed: boolean;
  timestamp: number;
  inProgress: boolean;
}

interface TimeRange {
  start: string;
  end: string;
}

interface TimeSlotFilter {
  day: string;
  hour: number;
}

/** Navigation state other pages pass to the Queue. */
interface QueueLocationState {
  generatedContent?: QueueDraft[];
  switchToGenerated?: boolean;
  openCreateModal?: boolean;
  openPostCreator?: boolean;
  openAIGenerate?: boolean;
  openCSVUpload?: boolean;
  timeSlotFilter?: TimeSlotFilter;
  suggestedTime?: { scheduledDate?: DateValue | null } | null;
}

interface StatusBadge {
  className: string;
  label: string;
}

/** The id fields an account may carry. */
interface AccountIdFields {
  accountId?: string;
  id?: unknown;
}

const getAccountId = (account: AccountIdFields): string => (account.accountId || account.id) as string;

// Scheduled times are ISO strings, or Firestore Timestamps on older posts
const toScheduledDate = (value: unknown): Date =>
  (value as { toDate?: () => Date } | null)?.toDate?.() || new Date(value as string);

const getErrorMessage = (error: unknown): string | undefined => (error instanceof Error ? error.message : undefined);

// Platforms use different id fields for the same post
const getPostKey = (post: HistoryPost): string | undefined =>
  post.id || post.mastodonPostId || post.blueskyPostUri || post.threadsPostId || post.uri || post.postId;

const getPostDate = (post: HistoryPost): Date =>
  new Date((post.publishedAt || post.timestamp || post.createdAt || post.indexedAt) as DateValue);

const Queue = (): JSX.Element => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { selectedAccountId, selectedAccount, accounts } = useAccount();
  const { getTargetUserId, impersonationState } = useImpersonation();
  const { isPremium, premiumUsage, freeTierUsage, freeTierLimits } = useBilling();
  const { selectedSetId, selectedSet } = useBrandSets();

  // Filter accounts by brand when in "All Accounts" mode with a brand selected
  const accountsInBrand = useMemo(() => {
    if (!accounts || accounts.length === 0) return [];
    if (!selectedSet?.slots) return accounts;
    const brandAccountIds: unknown[] = Object.values(selectedSet.slots as Record<string, unknown>).filter(Boolean);
    if (brandAccountIds.length === 0) return accounts;
    return accounts.filter(acc =>
      brandAccountIds.includes(acc.accountId) || brandAccountIds.includes(acc.id)
    );
  }, [accounts, selectedSet]);
  // Read synchronously so phones don't flash the desktop layout first
  const isMobile = useMediaQuery('(max-width: 768px)', undefined, { getInitialValueInEffect: false });

  const location = useLocation();
  const navigate = useNavigate();

  // Cache keys for instant count display
  const CACHE_PREFIX = 'queue_cache_';
  const getCacheKey = (accountId: string | null, type: CacheType): string => `${CACHE_PREFIX}${accountId}_${type}`;

  // Helper to get cached data with expiry (5 min)
  const getCachedData = <T,>(accountId: string | null, type: CacheType): T[] | null => {
    try {
      const key = getCacheKey(accountId, type);
      const cached = localStorage.getItem(key);
      if (!cached) return null;
      const { data, timestamp } = JSON.parse(cached);
      // Cache valid for 5 minutes
      if (Date.now() - timestamp > 5 * 60 * 1000) {
        localStorage.removeItem(key);
        return null;
      }
      return data as T[];
    } catch (error) {
      console.warn('Failed to read queue cache:', error);
      return null;
    }
  };

  // Helper to save data to cache
  const setCachedData = (accountId: string | null, type: CacheType, data: unknown[]): void => {
    try {
      const key = getCacheKey(accountId, type);
      localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
    } catch (error) {
      // localStorage might be full, ignore
      console.warn('Failed to write queue cache:', error);
    }
  };

  // Initialize with cached data for instant display
  const [scheduledPosts, setScheduledPosts] = useState<QueueScheduledPost[]>(() =>
    getCachedData<QueueScheduledPost>(selectedAccountId, 'scheduled') || []
  );
  const [accountPosts, setAccountPosts] = useState<HistoryPost[]>(() =>
    getCachedData<HistoryPost>(selectedAccountId, 'history') || []
  );
  const [accountPostsLoading, setAccountPostsLoading] = useState<boolean>(false);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null); // ISO date of the oldest loaded post, null when no more
  const [loadingOlderPosts, setLoadingOlderPosts] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  // Track sync state per account: { accountId: { attempted: bool, failed: bool, timestamp: number, inProgress: bool } }
  // This prevents race conditions and allows retry after failures
  const syncStateRef = useRef<Map<string, SyncState>>(new Map());

  // View mode state for calendar/list toggle (persisted to localStorage)
  // Default to list view on mobile for better UX
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('sidecar_queue_viewMode');
    if (saved) return saved as ViewMode;
    // Default to list on mobile, calendar on desktop
    return window.innerWidth <= 768 ? 'list' : 'calendar';
  });

  // Persist viewMode to localStorage when it changes
  useEffect(() => {
    localStorage.setItem('sidecar_queue_viewMode', viewMode);
  }, [viewMode]);

  // Calendar range (week/month) and the date it is showing
  const [calendarRange, setCalendarRange] = useState<CalendarRange>(() => {
    const saved = localStorage.getItem('sidecar_calendar_viewMode');
    return saved === 'month' ? 'month' : 'week';
  });
  useEffect(() => {
    localStorage.setItem('sidecar_calendar_viewMode', calendarRange);
  }, [calendarRange]);
  const [calendarAnchor, setCalendarAnchor] = useState<Date>(() => new Date());

  // Post shown in the side panel, and bulk selection
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState<boolean>(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(new Set());

  // Network and status filters (apply to calendar and list)
  const [hiddenNetworks, setHiddenNetworks] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all'); // 'all' | 'scheduled' | 'failed'

  // Planning notes shown on calendar days, and saved queue slots shown as open slots
  const [calendarNotes, setCalendarNotes] = useState<CalendarNoteEntry[]>(readCalendarNotes);
  const [queueSlotSettings] = useState(readQueueSlotSettings);

  // Text handed to the composer by "Duplicate"
  const [duplicateText, setDuplicateText] = useState<string>('');

  // Planning notes collapsed state (for horizontal collapse, persisted)
  const [notesCollapsed, setNotesCollapsed] = useState<boolean>(() => {
    const saved = localStorage.getItem('sidecar_queue_notesCollapsed');
    return saved === null ? true : saved === 'true'; // Default collapsed
  });

  // Persist notesCollapsed to localStorage when it changes
  useEffect(() => {
    localStorage.setItem('sidecar_queue_notesCollapsed', String(notesCollapsed));
  }, [notesCollapsed]);

  // Drag-and-drop state for timeline list view
  const [isDraggingList, setIsDraggingList] = useState<boolean>(false);
  const [dragRescheduleLoading, setDragRescheduleLoading] = useState<boolean>(false);
  const isDraggingRef = useRef<boolean>(false); // Ref to track drag state for sync operations

  // Reset drag state when view mode changes or component unmounts
  useEffect(() => {
    // Reset drag state when switching views
    isDraggingRef.current = false;
    setIsDraggingList(false);
  }, [viewMode]);

  // AI Generation
  const [aiModalOpen, setAiModalOpen] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [postsToGenerate, setPostsToGenerate] = useState<number>(5);
  const [focusText, setFocusText] = useState<string>('');
  const [avoidText, setAvoidText] = useState<string>('');
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [generatedContent, setGeneratedContent] = useState<QueueDraft[]>(() =>
    getCachedData<QueueDraft>(selectedAccountId, 'generated') || []
  );
  const [selectedPosts, setSelectedPosts] = useState<Set<string>>(new Set());
  // Pending debounced save of a draft being edited (kept across renders)
  // One pending autosave per draft, so editing another draft doesn't cancel this one
  const draftSaveTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // Scheduling config for generated posts
  const [scheduleConfigOpen, setScheduleConfigOpen] = useState<boolean>(false);
  const [selectedScheduleAccountIds, setSelectedScheduleAccountIds] = useState<Set<string>>(new Set()); // Multi-account selection for scheduling
  const [postsPerDay, setPostsPerDay] = useState<number>(1);
  const [scheduleTimes, setScheduleTimes] = useState<string[]>(["09:00"]);
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('times'); // 'times' | 'random'
  // Support multiple time windows for random mode (e.g., morning AND evening)
  const [randomTimeRanges, setRandomTimeRanges] = useState<TimeRange[]>([
    { start: '09:00', end: '12:00' },
  ]);
  const [schedulingLoading, setSchedulingLoading] = useState<boolean>(false);

  const [selectedWeekdays, setSelectedWeekdays] = useState<Set<string>>(new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']));
  const [avoidConflicts, setAvoidConflicts] = useState<boolean>(false); // Default to false since onlyUnoccupiedDays is true
  // Minutes between posts. A string while the field is being edited (NumberInput gives '' when empty)
  const [conflictBuffer, setConflictBuffer] = useState<number | string>(60);
  const [onlyUnoccupiedDays, setOnlyUnoccupiedDays] = useState<boolean>(true); // Default to true
  const [allowDoublePosting, setAllowDoublePosting] = useState<boolean>(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState<boolean>(false);
  const [createPostOpen, setCreatePostOpen] = useState<boolean>(false);
  const [upgradeModalLimit, setUpgradeModalLimit] = useState<string | null>(null);
  const [suggestedCreateTime, setSuggestedCreateTime] = useState<{ scheduledDate: Date } | null>(null); // For click-to-create on calendar
  const [useCustomStartDate, setUseCustomStartDate] = useState<boolean>(false);
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0]; // Just the date part
  });

  // Bulk edit state
  const [csvUploadOpen, setCsvUploadOpen] = useState<boolean>(false);
  const [bulkEditOpen, setBulkEditOpen] = useState<boolean>(false);
  const [postsToEdit, setPostsToEdit] = useState<QueueDraft[]>([]);

  // Time-slot filter sent from Analytics (applies to the History tab)
  const [timeSlotFilter, setTimeSlotFilter] = useState<TimeSlotFilter | null>(null);

  // Delete confirmation modal (mobile-friendly)
  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [postToDelete, setPostToDelete] = useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = useState<boolean>(false);

  // Bulk reschedule modal
  const [bulkRescheduleModalOpen, setBulkRescheduleModalOpen] = useState<boolean>(false);
  const [bulkReschedulePosts, setBulkReschedulePosts] = useState<QueueScheduledPost[]>([]);
  const [bulkRescheduleLoading, setBulkRescheduleLoading] = useState<boolean>(false);

  // Helpers
  const formatForDateTimeInput = (date: Date = new Date()): string => {
    const pad = (n: number): string => String(n).padStart(2, '0');
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  // Convert datetime-local input to UTC ISO string properly
  // When user inputs "2025-08-30T10:31", they mean 10:31 in their local timezone
  const datetimeLocalToUTC = (datetimeLocalString: string): string => {
    // Create date treating the input as local time
    const localDate = new Date(datetimeLocalString);
    // Return as UTC ISO string - this converts local time to UTC properly
    return localDate.toISOString();
  };

  // Edit functionality
  const [editModalOpen, setEditModalOpen] = useState<boolean>(false);
  const [editingPost, setEditingPost] = useState<QueueScheduledPost | null>(null);
  const [editContent, setEditContent] = useState<string>('');
  const [editScheduledFor, setEditScheduledFor] = useState<string>('');
  // Id of the post being published, or false
  const [publishingNow, setPublishingNow] = useState<string | false>(false);

  // Pagination and filtering
  const [activeTab, setActiveTab] = useState<string | null>(() => {
    const tab = new URLSearchParams(location.search).get('tab');
    return tab && QUEUE_TABS.includes(tab) ? tab : 'scheduled';
  });
  const [evergreenCount, setEvergreenCount] = useState<number>(0);

  const loadData = useCallback(async (): Promise<void> => {
    // Skip if no account selected
    if (!selectedAccountId) {
      setLoading(false);
      return;
    }

    // Check if we're in "All Accounts" mode
    const isAllAccountsMode = selectedAccountId === 'all' || selectedAccountId === '_all_accounts_';

    setLoading(true);
    setError(null);
    try {
      // Load scheduled posts - pass null for all accounts, or specific accountId
      // Also pass brandId for brand-level filtering when in "All Accounts" mode
      const accountIdParam = isAllAccountsMode ? null : selectedAccountId;
      const brandIdParam = isAllAccountsMode && selectedSetId ? selectedSetId : null;
      console.log('🔍 Loading scheduled posts for:', {
        account: accountIdParam || 'ALL ACCOUNTS',
        brand: brandIdParam || 'NO_BRAND_FILTER'
      });
      const scheduledResult = await aiAnalysisService.getScheduledPosts(accountIdParam, brandIdParam);
      console.log('📋 Received scheduled posts:', scheduledResult.posts?.length || 0, 'posts');
      const posts = (scheduledResult.posts || []) as QueueScheduledPost[];
      setScheduledPosts(posts);
      setCachedData(selectedAccountId, 'scheduled', posts);

      // Load saved AI drafts (skip for All Accounts)
      if (!isAllAccountsMode) {
        // Load previously generated (unscheduled) posts for this user
        // Only if there's no content already (e.g., from Analytics page)
        try {
          const effectiveUserId = getTargetUserId() || user?.uid;
          console.log('Attempting to load saved generated posts for account:', selectedAccountId, 'user:', effectiveUserId);
          const savedGenerated: QueueDraft[] = await apiService.getAccountGeneratedPosts(effectiveUserId, selectedAccountId, 50);
          console.log('Found saved generated posts:', savedGenerated.length, savedGenerated);

          setGeneratedContent(prev => {
            // If we already have content (from Analytics), keep it
            // Otherwise, load saved content from database
            const result = prev.length > 0 ? prev : savedGenerated;
            console.log('Setting generated content:', {
              previousLength: prev.length,
              savedLength: savedGenerated.length,
              finalLength: result.length
            });
            // Cache the result
            setCachedData(selectedAccountId, 'generated', result);
            return result;
          });
        } catch (e) {
          console.error('Failed to load saved generated posts:', e);
          notifications.show({
            title: 'Loading Warning',
            message: 'Could not load previously generated content from database.',
            color: 'yellow',
          });
        }
      }
    } catch (error) {
      console.error('Error loading data:', error);
      setError(getErrorMessage(error) || null);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccountId, selectedAccount, user, getTargetUserId, selectedSetId]);

  // Load account posts (actual posts from platform) for History tab
  const loadAccountPosts = useCallback(async (): Promise<void> => {
    // Skip for "all accounts" mode - use aggregated view instead
    const isAllAccountsMode = selectedAccountId === 'all' || selectedAccountId === '_all_accounts_';
    if (!selectedAccountId || !selectedAccount || isAllAccountsMode) {
      setAccountPosts([]);
      return;
    }

    try {
      setAccountPostsLoading(true);
      const channelType = selectedAccount.channelType || 'threads';
      let page = await channelApiService.getPostsPage(channelType, selectedAccountId, { limit: HISTORY_PAGE_SIZE });
      let postsArray = (page?.posts || []) as HistoryPost[];

      // If no posts found, check if we should sync from platform
      if (postsArray.length === 0) {
        const syncState = syncStateRef.current.get(selectedAccountId);
        const now = Date.now();
        const RETRY_COOLDOWN = 5 * 60 * 1000; // 5 minutes before retry after failure

        // Determine if we should attempt sync:
        // - Never attempted before, OR
        // - Previously failed and cooldown has passed
        // - Not currently in progress (prevents race condition)
        const shouldSync = !syncState ||
          (syncState.failed && now - syncState.timestamp > RETRY_COOLDOWN);
        const isInProgress = syncState?.inProgress;

        if (shouldSync && !isInProgress) {
          console.log(`No posts found for ${channelType} account, triggering sync...`);

          // Mark as in progress to prevent concurrent syncs
          syncStateRef.current.set(selectedAccountId, {
            attempted: true,
            failed: false,
            timestamp: now,
            inProgress: true
          });

          try {
            await channelApiService.syncPosts(channelType, selectedAccountId, 90);
            // Fetch again after sync
            page = await channelApiService.getPostsPage(channelType, selectedAccountId, { limit: HISTORY_PAGE_SIZE });
            postsArray = (page?.posts || []) as HistoryPost[];

            // Mark as successful
            syncStateRef.current.set(selectedAccountId, {
              attempted: true,
              failed: false,
              timestamp: now,
              inProgress: false
            });
          } catch (syncError) {
            console.error('Auto-sync failed:', syncError);
            // Mark as failed for retry after cooldown
            syncStateRef.current.set(selectedAccountId, {
              attempted: true,
              failed: true,
              timestamp: now,
              inProgress: false
            });
          }
        } else if (isInProgress) {
          console.log(`Sync already in progress for ${channelType} account, skipping...`);
        }
      }

      // Deduplicate posts by ID
      const seenIds = new Set<string | undefined>();
      let duplicateCount = 0;
      const uniquePosts = postsArray.filter(post => {
        const postId = getPostKey(post);
        if (seenIds.has(postId)) {
          duplicateCount++;
          return false;
        }
        seenIds.add(postId);
        return true;
      });

      // If duplicates found for Mastodon, trigger cleanup in background
      if (duplicateCount > 0 && channelType === 'mastodon') {
        console.log(`Found ${duplicateCount} duplicate Mastodon posts, triggering cleanup...`);
        mastodonApiService.cleanupDuplicates(selectedAccountId).catch(console.error);
      }

      // Sort by date (newest first)
      uniquePosts.sort((a, b) => getPostDate(b).getTime() - getPostDate(a).getTime());
      setAccountPosts(uniquePosts);
      setHistoryCursor(page?.nextCursor || null);
      setCachedData(selectedAccountId, 'history', uniquePosts);
    } catch (e) {
      console.error('Failed to load account posts:', e);
      setAccountPosts([]);
      setHistoryCursor(null);
    } finally {
      setAccountPostsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccountId, selectedAccount]);

  // Fetch the next page of older posts and append them (archive browsing)
  const loadOlderPosts = async (): Promise<void> => {
    if (!historyCursor || !selectedAccount) return;
    setLoadingOlderPosts(true);
    try {
      const channelType = selectedAccount.channelType || 'threads';
      const page = await channelApiService.getPostsPage(channelType, selectedAccountId as string, {
        limit: HISTORY_PAGE_SIZE,
        before: historyCursor,
      });
      setAccountPosts(prev => {
        const seen = new Set(prev.map(getPostKey));
        const older = ((page?.posts || []) as HistoryPost[]).filter(post => !seen.has(getPostKey(post)));
        return [...prev, ...older];
      });
      setHistoryCursor(page?.nextCursor || null);
    } catch (e) {
      console.error('Failed to load older posts:', e);
      notifications.show({
        title: t('queue.history.loadOlderFailedTitle', 'Couldn\'t load older posts'),
        message: t('queue.history.loadOlderFailedMsg', 'Check your connection and try again.'),
        color: 'red',
      });
    } finally {
      setLoadingOlderPosts(false);
    }
  };

  // Load cached data immediately when account changes (for instant display)
  // Clear old data if no cache exists to prevent showing wrong account's data
  useEffect(() => {
    if (selectedAccountId) {
      const cachedScheduled = getCachedData<QueueScheduledPost>(selectedAccountId, 'scheduled');
      const cachedGenerated = getCachedData<QueueDraft>(selectedAccountId, 'generated');
      const cachedHistory = getCachedData<HistoryPost>(selectedAccountId, 'history');

      // Set cached data or clear to empty array
      setScheduledPosts(cachedScheduled || []);
      setGeneratedContent(prev => cachedGenerated || (prev.length > 0 ? [] : prev));
      setAccountPosts(cachedHistory || []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccountId]);

  useEffect(() => {
    if (user && selectedAccountId) {
      loadData();
    }
  }, [user, selectedAccountId, loadData, impersonationState]);

  // Load account posts eagerly when account changes (for Published tab count)
  // Always reload on account change to ensure fresh data
  useEffect(() => {
    if (selectedAccountId && !accountPostsLoading) {
      loadAccountPosts();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccountId]);

  // Handle generated content passed from Analytics
  useEffect(() => {
    const state = location.state as QueueLocationState | null;
    if (state?.generatedContent) {
      // New generated content takes priority over saved content
      setGeneratedContent(state.generatedContent);
      if (state.switchToGenerated) {
        setActiveTab('generated');
      }
    }

    // Handle opening create modal from Analytics
    if (state?.openCreateModal) {
      setCreatePostOpen(true);
    }

    // Handle opening post creator from Media Library
    if (state?.openPostCreator) {
      setCreatePostOpen(true);
    }

    // Handle opening AI Generate modal from Dashboard
    if (state?.openAIGenerate) {
      setAiModalOpen(true);
    }

    // Handle opening CSV Upload modal from other pages/modals
    if (state?.openCSVUpload) {
      setCsvUploadOpen(true);
    }

    // Handle time slot filter from Analytics
    if (state?.timeSlotFilter) {
      setTimeSlotFilter(state.timeSlotFilter);
      setActiveTab('published'); // Switch to published tab to show historical posts
    }

    // Clear the location state to prevent re-loading on refresh
    if (location.state) {
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  // Keep queue synced when posts are created elsewhere (e.g. sidebar composer or CSV import)
  useEffect(() => {
    const handlePostCreated = () => {
      loadData();
    };
    window.addEventListener('sidecar:post-created', handlePostCreated);
    return () => window.removeEventListener('sidecar:post-created', handlePostCreated);
  }, [loadData]);


  // Bulk AI generation: the modal stays open while generating and shows errors inline
  const handleAIGeneration = async (): Promise<void> => {
    const isAllAccountsMode = selectedAccountId === 'all' || selectedAccountId === '_all_accounts_';
    const accountToUse = isAllAccountsMode ? accountsInBrand[0] : selectedAccount;
    if (!accountToUse) {
      setAiError(isAllAccountsMode
        ? t('queue.ai.noBrandAccounts', 'No accounts found in this brand. Add accounts to your brand first.')
        : t('queue.ai.noAccount', 'Select an account first.'));
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const accountId = getAccountId(accountToUse);
      const preferences = {
        focus: focusText.trim() || undefined,
        avoid: avoidText.trim() || undefined,
      };
      const result = await aiAnalysisService.generateAIAnalysisWithContent(accountId, postsToGenerate, preferences, selectedSetId);
      const generated = (result.generatedContent || []) as GeneratedPostInput[];
      if (generated.length === 0) {
        throw new Error(t('queue.ai.empty', 'The AI returned no posts.'));
      }

      let saved: GeneratedPost[] = [];
      try {
        saved = await apiService.saveGeneratedPosts(generated, { userId: user?.uid, accountId });
      } catch (e) {
        console.error('Failed to persist generated content:', e);
      }

      // Unsaved drafts have no id yet
      setGeneratedContent((saved.length ? saved : generated) as QueueDraft[]);
      setActiveTab('generated');
      setAiModalOpen(false);
      notifications.show({
        title: t('queue.ai.doneTitle', 'Posts generated'),
        message: t('queue.ai.doneMsg', '{{count}} drafts are ready. Select the ones you want and schedule them.', { count: generated.length }),
        color: 'green',
      });
    } catch (error) {
      console.error('AI Generation error:', error);
      setAiError(getErrorMessage(error) || t('queue.ai.failed', 'Couldn\'t generate posts. Try again.'));
    } finally {
      setAiLoading(false);
    }
  };

  // Post management
  const handleEditPost = (post: QueueScheduledPost): void => {
    setEditingPost(post);
    setEditContent(post.content as string);
    try {
      const d = new Date(post.scheduledFor);
      setEditScheduledFor(formatForDateTimeInput(d));
    } catch (error) {
      console.warn('Failed to format scheduled time:', error);
      setEditScheduledFor(post.scheduledFor.substring(0, 16));
    }
    setEditModalOpen(true);
  };

  const handleSaveEdit = async (): Promise<void> => {
    if (!editingPost) return;
    try {
      // Find account to get channelType if missing
      const account = accounts.find(acc => acc.accountId === editingPost.accountId);

      const updates: Partial<QueueScheduledPost> = {
        content: editContent,
        scheduledFor: datetimeLocalToUTC(editScheduledFor),
        // Reset status to scheduled if it was failed
        ...(editingPost.status === 'failed' ? { status: 'scheduled' } : {}),
        // Add channelType if missing from original post
        ...(!editingPost.channelType && account ? { channelType: account.channelType || CHANNEL_TYPES.THREADS } : {}),
      };

      await aiAnalysisService.updateScheduledPost(editingPost.id, updates);

      setScheduledPosts(prev => prev.map(post =>
        post.id === editingPost.id ? { ...post, ...updates } : post
      ));

      setEditModalOpen(false);

      notifications.show({
        title: 'Post Updated',
        message: 'Scheduled post has been updated successfully',
        color: 'green',
      });
    } catch (error) {
      notifications.show({
        title: 'Update Failed',
        message: getErrorMessage(error) || 'Failed to update scheduled post',
        color: 'red',
      });
    }
  };

  // Handle bulk reschedule from calendar view
  const handleBulkReschedule = (selectedPosts: QueueScheduledPost[]): void => {
    if (!selectedPosts || selectedPosts.length === 0) return;
    setBulkReschedulePosts(selectedPosts);
    setBulkRescheduleModalOpen(true);
  };

  // Confirm bulk reschedule - update all selected posts
  const handleConfirmBulkReschedule = async (postIds: string[], newScheduledFor: string): Promise<void> => {
    setBulkRescheduleLoading(true);
    try {
      const result = await aiAnalysisService.bulkUpdateScheduledPosts(postIds, {
        scheduledFor: newScheduledFor,
      });

      notifications.show({
        title: 'Posts Rescheduled',
        message: `Successfully rescheduled ${result.updated} post${result.updated !== 1 ? 's' : ''}`,
        color: 'green',
      });

      // Close modal
      setBulkRescheduleModalOpen(false);
      setBulkReschedulePosts([]);
      setBulkSelectedIds(new Set());

      // Refresh data
      loadData();
    } catch (error) {
      console.error('❌ Bulk reschedule error:', error);
      notifications.show({
        title: 'Reschedule Failed',
        message: getErrorMessage(error) || 'Failed to reschedule posts',
        color: 'red',
      });
    } finally {
      setBulkRescheduleLoading(false);
    }
  };

  // Publish an overdue or failed post immediately
  const handlePublishNow = async (post: QueueScheduledPost | null, content: string | undefined): Promise<void> => {
    if (!post) return;

    setPublishingNow(post.id);
    try {
      const account = accounts.find(acc => acc.accountId === post.accountId);
      const channelType = post.channelType || account?.channelType || CHANNEL_TYPES.THREADS;

      await aiAnalysisService.publishNow({
        content: content as string,
        accountId: post.accountId as string,
        channelType,
        media: post.media || [],
      });

      // Delete the scheduled post since it's now published
      await aiAnalysisService.deleteScheduledPost(post.id);
      setScheduledPosts(prev => prev.filter(p => p.id !== post.id));

      setEditModalOpen(false);

      notifications.show({
        title: 'Published!',
        message: 'Your post has been published successfully',
        color: 'green',
      });

    } catch (error) {
      notifications.show({
        title: 'Publish Failed',
        message: getErrorMessage(error) || 'Failed to publish post',
        color: 'red',
      });
    } finally {
      setPublishingNow(false);
    }
  };

  // Open delete confirmation modal (mobile-friendly replacement for window.confirm)
  const handleDeletePost = (postId: string): void => {
    setPostToDelete(postId);
    setDeleteModalOpen(true);
  };

  // Actually delete the post after confirmation
  const confirmDeletePost = async (): Promise<void> => {
    if (!postToDelete) return;

    setDeleteLoading(true);
    try {
      await aiAnalysisService.deleteScheduledPost(postToDelete);
      setScheduledPosts(prev => prev.filter(p => p.id !== postToDelete));

      notifications.show({
        title: 'Post Deleted',
        message: 'Post has been removed from the queue',
        color: 'green',
      });
    } catch (error) {
      notifications.show({
        title: 'Delete Failed',
        message: getErrorMessage(error) || 'Failed to delete post',
        color: 'red',
      });
    } finally {
      setDeleteLoading(false);
      setDeleteModalOpen(false);
      setPostToDelete(null);
    }
  };

  // Generated content management
  const handlePostSelection = (postId: string, selected: boolean): void => {
    const newSelected = new Set(selectedPosts);
    if (selected) {
      newSelected.add(postId);
    } else {
      newSelected.delete(postId);
    }
    setSelectedPosts(newSelected);
  };

  const handleEditGeneratedContent = async (postId: string, newContent: string): Promise<void> => {
    // Update local state immediately for responsive UI
    setGeneratedContent(prev => prev.map(post =>
      post.id === postId ? { ...post, content: newContent } : post
    ));

    // Debounce database updates to avoid too many calls while typing
    const timeouts = draftSaveTimeoutsRef.current;
    const pending = timeouts.get(postId);
    if (pending) {
      clearTimeout(pending);
    }

    timeouts.set(postId, setTimeout(async () => {
      timeouts.delete(postId);
      try {
        const post = generatedContent.find(p => p.id === postId);
        const effectiveUserId = getTargetUserId() || user?.uid;
        if (post && post.id && effectiveUserId) {
          await apiService.updatePostLocal(postId, { content: newContent }, effectiveUserId, 'generatedPosts');
        }
      } catch (error) {
        console.warn('Failed to save content changes to database:', error);
      }
    }, 1000)); // Wait 1 second after user stops typing
  };

  // Select all/none functionality
  const handleSelectAll = (): void => {
    if (selectedPosts.size === generatedContent.length && generatedContent.length > 0) {
      // If all are selected, deselect all
      setSelectedPosts(new Set());
    } else {
      // Select all posts that have valid IDs
      const validIds = generatedContent.map(post => post.id).filter(id => id != null);
      setSelectedPosts(new Set(validIds));
    }
  };

  // Load saved generated content from database
  const loadSavedGeneratedContent = async (): Promise<void> => {
    const effectiveUserId = getTargetUserId() || user?.uid;
    if (!effectiveUserId) return;

    try {
      const savedGenerated = await apiService.getAccountGeneratedPosts(effectiveUserId, selectedAccountId, 50);
      setGeneratedContent(savedGenerated);
      console.log('Refreshed generated content from database:', savedGenerated.length);

      notifications.show({
        title: 'Content Refreshed',
        message: `Loaded ${savedGenerated.length} saved posts from database`,
        color: 'blue',
      });
    } catch (error) {
      console.error('Failed to load saved content:', error);
      notifications.show({
        title: 'Loading Failed',
        message: 'Could not load saved content from database',
        color: 'red',
      });
    }
  };

  // Export generated content as CSV
  const handleExportGeneratedContent = (): void => {
    if (generatedContent.length === 0) {
      notifications.show({
        title: 'No Content to Export',
        message: 'Please generate some content first before exporting',
        color: 'orange',
      });
      return;
    }

    try {
      // Format data for export
      const exportData = generatedContent.map((post, index) => ({
        'Post #': index + 1,
        'Content': post.content || '',
        'AI Reasoning': post.reasoning || '',
        'Confidence': post.confidence ? `${post.confidence}%` : 'N/A',
        'Created At': post.createdAt ? new Date(post.createdAt).toLocaleString() : 'N/A',
        'Account ID': post.accountId || selectedAccountId || 'N/A',
      }));

      // Generate filename with current date
      const now = new Date();
      const dateStr = now.toISOString().split('T')[0];
      const accountName = selectedAccount?.handle || 'unknown';
      const filename = `sidecar-generated-content-${accountName}-${dateStr}.csv`;

      downloadCSV(exportData, filename);

      notifications.show({
        title: 'Export Successful',
        message: `Exported ${exportData.length} generated posts to ${filename}`,
        color: 'green',
      });

    } catch (error) {
      console.error('Export failed:', error);
      notifications.show({
        title: 'Export Failed',
        message: 'Failed to export generated content. Please try again.',
        color: 'red',
      });
    }
  };


  const handleBulkEdit = (): void => {
    if (selectedPosts.size === 0) {
      notifications.show({
        title: 'No Posts Selected',
        message: 'Please select posts to edit',
        color: 'orange',
      });
      return;
    }

    const selectedPostsArray = generatedContent.filter(post => selectedPosts.has(post.id));
    setPostsToEdit(selectedPostsArray);
    setBulkEditOpen(true);
  };

  const handleBulkEditSave = async (updatedPosts: BulkEditPost[], isAutoSave: boolean = false): Promise<void> => {
    try {
      // Update local state
      setGeneratedContent(prev => prev.map(post => {
        const updated = updatedPosts.find(p => p.id === post.id) as QueueDraft | undefined;
        return updated || post;
      }));

      // Save to backend if posts have IDs
      const effectiveUserId = getTargetUserId() || user?.uid;
      const postsWithIds = updatedPosts.filter(p => typeof p.id === 'string' && p.id && !p.id.startsWith('temp_'));
      if (postsWithIds.length > 0 && effectiveUserId) {
        await apiService.updateGeneratedContent(postsWithIds as GeneratedPostEdit[], effectiveUserId);
      }

      // Only show notification for manual saves, not auto-saves
      if (!isAutoSave) {
        notifications.show({
          title: 'Posts Updated!',
          message: `${updatedPosts.length} post${updatedPosts.length === 1 ? '' : 's'} updated successfully`,
          color: 'green',
        });
      }
    } catch (error) {
      console.error('Failed to save bulk edits:', error);
      // Always show error notifications
      notifications.show({
        title: isAutoSave ? 'Auto-save Failed' : 'Save Failed',
        message: getErrorMessage(error) || 'Failed to save changes',
        color: 'red',
      });
      throw error; // Re-throw so the modal can handle it
    }
  };

  const handleDeleteSelected = async (): Promise<void> => {
    if (selectedPosts.size === 0) {
      notifications.show({
        title: 'No Posts Selected',
        message: 'Please select posts to delete',
        color: 'orange',
      });
      return;
    }

    if (!window.confirm(`Are you sure you want to delete ${selectedPosts.size} generated post${selectedPosts.size === 1 ? '' : 's'}?`)) {
      return;
    }

    const selectedCount = selectedPosts.size;
    const postsToDelete = generatedContent.filter(post => selectedPosts.has(post.id));
    const postIds = postsToDelete.map(post => post.id).filter(Boolean);

    // Optimistically remove from local state for responsive UI
    setGeneratedContent(prev => prev.filter(post => !selectedPosts.has(post.id)));
    setSelectedPosts(new Set());

    try {
      const effectiveUserId = getTargetUserId() || user?.uid;
      if (!effectiveUserId) {
        throw new Error('Missing user context for deletion');
      }

      if (postIds.length > 0) {
        const results = await Promise.allSettled(
          postIds.map(id => apiService.deleteGeneratedPost(id, { userId: effectiveUserId }))
        );

        const failedIds = results
          .map((result, index) => (result.status === 'rejected' ? postIds[index] : null))
          .filter(Boolean);

        if (failedIds.length > 0) {
          console.warn('Some generated posts failed to delete:', failedIds);
          notifications.show({
            title: 'Partial Delete',
            message: `${selectedCount - failedIds.length} deleted, ${failedIds.length} failed. Refreshing…`,
            color: 'yellow',
          });
          await loadSavedGeneratedContent();
          return;
        }
      }

      notifications.show({
        title: 'Posts Deleted',
        message: `${selectedCount} generated post${selectedCount === 1 ? '' : 's'} deleted`,
        color: 'green',
      });
    } catch (error) {
      console.error('Error deleting selected posts:', error);
      notifications.show({
        title: 'Delete Failed',
        message: 'Could not delete selected posts. Reloading latest content.',
        color: 'red',
      });
      await loadSavedGeneratedContent();
    }
  };


  const handleScheduleGenerated = async (): Promise<void> => {
    const selectedPostsArray = generatedContent.filter(post => selectedPosts.has(post.id));
    if (selectedPostsArray.length === 0) {
      notifications.show({
        title: 'No Posts Selected',
        message: 'Please select posts to schedule',
        color: 'orange',
      });
      return;
    }
    openScheduleConfig();
  };

  // Phone: schedule every draft at once through the same settings dialog
  const handleScheduleAllDrafts = (): void => {
    setSelectedPosts(new Set(generatedContent.map((post) => post.id).filter(Boolean)));
    openScheduleConfig();
  };

  // Phone: remove one draft
  const handleRemoveDraft = async (postId: string): Promise<void> => {
    if (!window.confirm(t('queue.mobile.removeConfirm', 'Remove this draft?'))) return;
    setGeneratedContent((prev) => prev.filter((post) => post.id !== postId));
    setSelectedPosts((prev) => {
      const next = new Set(prev);
      next.delete(postId);
      return next;
    });
    try {
      await apiService.deleteGeneratedPost(postId, { userId: getTargetUserId() || user?.uid });
    } catch (error) {
      console.error('Failed to remove draft:', error);
      notifications.show({ title: 'Remove failed', message: 'Could not remove the draft. Reloading drafts.', color: 'red' });
      await loadSavedGeneratedContent();
    }
  };

  const openScheduleConfig = (): void => {
    // Initialize selected accounts - use brand-filtered accounts
    const isAllAccountsMode = selectedAccountId === 'all' || selectedAccountId === '_all_accounts_';
    if (isAllAccountsMode) {
      // In "all accounts" mode, select all accounts in the brand
      const brandAccountIds = accountsInBrand.map(getAccountId);
      setSelectedScheduleAccountIds(new Set(brandAccountIds));
    } else if (selectedAccountId) {
      const match = accountsInBrand.find(acc => acc.accountId === selectedAccountId || (acc as { id?: string }).id === selectedAccountId);
      if (match) {
        setSelectedScheduleAccountIds(new Set([getAccountId(match)]));
      } else {
        setSelectedScheduleAccountIds(new Set([selectedAccountId]));
      }
    } else if (accountsInBrand.length > 0) {
      setSelectedScheduleAccountIds(new Set([getAccountId(accountsInBrand[0])]));
    }
    // Open configuration modal to choose cadence
    setScheduleConfigOpen(true);
  };

  // Check if a specific day has any scheduled posts
  const isDayOccupied = (date: Date): boolean => {
    const dayStart = new Date(date);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(date);
    dayEnd.setHours(23, 59, 59, 999);

    return scheduledPosts.some(post => {
      if (post.status === 'published' || post.status === 'failed') return false;
      const postDate = new Date(post.scheduledFor);
      return postDate >= dayStart && postDate <= dayEnd;
    });
  };

  // Check if a time slot conflicts with existing scheduled posts
  const hasConflict = (proposedTime: string, bufferMinutes: number = 60): boolean => {
    const proposedDate = new Date(proposedTime);

    return scheduledPosts.some(post => {
      if (post.status === 'published' || post.status === 'failed') return false;

      const existingDate = new Date(post.scheduledFor);
      const timeDiff = Math.abs(proposedDate.getTime() - existingDate.getTime());
      const timeDiffMinutes = timeDiff / (1000 * 60);

      return timeDiffMinutes < bufferMinutes;
    });
  };

  // Helpers for time math
  const timeToMinutes = (t: string): number => {
    const [hh = '0', mm = '0'] = String(t || '0:0').split(':');
    return (parseInt(hh, 10) || 0) * 60 + (parseInt(mm, 10) || 0);
  };
  const setDateWithMinutes = (baseDate: Date, minutes: number): Date => {
    const d = new Date(baseDate);
    d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    return d;
  };

  // Helper to get day name abbreviation
  const getDayAbbr = (date: Date): string => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return days[date.getDay()];
  };

  // Compute slots from now
  const computeScheduleSlots = (count: number): string[] => {
    const now = new Date();
    const startDate = useCustomStartDate && customStartDate
      ? new Date(customStartDate)
      : now;
    const slots: string[] = [];

    if (scheduleMode === 'times') {
      const uniqTimes = Array.from(new Set(
        scheduleTimes.map((t) => (t || '').trim()).filter(Boolean)
      )).sort();
      const dailySlots = Math.max(1, Math.min(postsPerDay || 1, uniqTimes.length || 1));
      let dayOffset = 0; // Always start from today
      const maxDays = 365; // Prevent infinite loop

      while (slots.length < count && dayOffset < maxDays) {
        const candidateDate = new Date(startDate);
        candidateDate.setDate(startDate.getDate() + dayOffset);
        const dayAbbr = getDayAbbr(candidateDate);

        // Skip days not in selected weekdays
        if (selectedWeekdays.has(dayAbbr)) {
          // Check if we should skip occupied days
          if (onlyUnoccupiedDays && isDayOccupied(candidateDate)) {
            dayOffset += 1;
            continue;
          }

          for (let i = 0; i < uniqTimes.length && slots.length < count && i < dailySlots; i++) {
            const [hh, mm] = uniqTimes[i].split(':').map((n) => parseInt(n, 10));
            const d = new Date(candidateDate);
            d.setHours(hh || 0, mm || 0, 0, 0);

            // Skip past times only if we're starting from today
            if (!useCustomStartDate && dayOffset === 0 && d <= now) continue;

            // Check for conflicts if avoidConflicts is enabled (but allow double posting if explicitly enabled)
            if (avoidConflicts && !allowDoublePosting && hasConflict(d.toISOString(), Number(conflictBuffer))) {
              continue; // Skip this slot due to conflict
            }

            slots.push(d.toISOString());
          }
        }
        dayOffset += 1;
      }
      return slots;
    }

    // Random within multiple time ranges (e.g., 9am-12pm AND 6pm-10pm)
    // Parse all time ranges and calculate total available minutes
    const parsedRanges = randomTimeRanges.map(range => {
      const startMin = timeToMinutes(range.start);
      const endMin = timeToMinutes(range.end);
      const minutes = Math.max(0, endMin - startMin);
      return { startMin, endMin, minutes };
    });
    const totalWindow = parsedRanges.reduce((sum, r) => sum + r.minutes, 0);

    // Generate a random minute within one of the time ranges
    const generateRandomMinuteInRanges = (): number | null => {
      if (totalWindow <= 0) return null;
      let randomMinute = Math.floor(Math.random() * totalWindow);
      for (const range of parsedRanges) {
        if (randomMinute < range.minutes) {
          return range.startMin + randomMinute;
        }
        randomMinute -= range.minutes;
      }
      return parsedRanges[0]?.startMin || 0;
    };

    const perDay = Math.max(1, postsPerDay || 1);
    let dayOffset = 0; // Always start from today
    const maxDays = 365; // Prevent infinite loop

    while (slots.length < count && dayOffset < maxDays) {
      const candidateDate = new Date(startDate);
      candidateDate.setDate(startDate.getDate() + dayOffset);
      const dayAbbr = getDayAbbr(candidateDate);

      // Skip days not in selected weekdays
      if (selectedWeekdays.has(dayAbbr)) {
        // Check if we should skip occupied days
        if (onlyUnoccupiedDays && isDayOccupied(candidateDate)) {
          dayOffset += 1;
          continue;
        }

        const used = new Set<number>();
        const daySlots: Date[] = [];
        let attempts = 0;
        const maxAttempts = perDay * 20; // Allow more attempts when avoiding conflicts

        for (let i = 0; i < perDay && daySlots.length < perDay && attempts < maxAttempts; i++) {
          if (totalWindow <= 0) break;

          // Try to pick a unique minute that doesn't conflict
          let attempt = 0;
          let pick: number | null = null;
          while (attempt < (avoidConflicts ? 50 : 10)) {
            const r = generateRandomMinuteInRanges();
            if (r !== null && !used.has(r)) {
              const d = new Date(candidateDate);
              const ds = setDateWithMinutes(d, r);

              // Skip past times only if we're starting from today
              if (!useCustomStartDate && dayOffset === 0 && ds <= now) {
                attempt++;
                continue; // skip past times today
              }

              // Check for conflicts if avoidConflicts is enabled (but allow double posting if explicitly enabled)
              if (avoidConflicts && !allowDoublePosting && hasConflict(ds.toISOString(), Number(conflictBuffer))) {
                attempt++;
                continue; // Skip this slot due to conflict
              }

              pick = r;
              break;
            }
            attempt++;
          }

          if (pick == null) break;
          used.add(pick);
          const d = new Date(candidateDate);
          const ds = setDateWithMinutes(d, pick);
          daySlots.push(ds);
          attempts++;
        }

        daySlots.sort((a, b) => a.getTime() - b.getTime());
        for (const ds of daySlots) {
          if (slots.length < count) slots.push(ds.toISOString());
        }
      }
      dayOffset += 1;
    }
    return slots;
  };

  const handleConfirmSchedule = async (): Promise<void> => {
    if (schedulingLoading) return; // Prevent double-clicks

    // Validate account selection
    if (selectedScheduleAccountIds.size === 0) {
      notifications.show({
        title: 'No Accounts Selected',
        message: 'Please select at least one account to post to',
        color: 'orange',
      });
      return;
    }

    const selectedPostsArray = generatedContent.filter(post => selectedPosts.has(post.id));
    const slots = computeScheduleSlots(selectedPostsArray.length);

    // Check if we couldn't schedule all posts due to conflicts
    if (slots.length < selectedPostsArray.length && avoidConflicts) {
      const missingSlots = selectedPostsArray.length - slots.length;
      notifications.show({
        title: 'Scheduling Conflicts Detected',
        message: `Could only schedule ${slots.length} of ${selectedPostsArray.length} posts. ${missingSlots} posts couldn't be scheduled due to conflicts with existing posts. Try reducing the buffer time or allowing longer scheduling periods.`,
        color: 'orange',
        autoClose: 8000,
      });
    }

    if (slots.length === 0) {
      const suggestions: string[] = [];
      if (onlyUnoccupiedDays) suggestions.push('disable "Only schedule on unoccupied days"');
      if (avoidConflicts) suggestions.push('disable time spacing');
      if (suggestions.length === 0) suggestions.push('extend your scheduling timeframe or select more weekdays');

      notifications.show({
        title: 'No Available Slots',
        message: `No available time slots found. Try: ${suggestions.join(', ')}.`,
        color: 'red',
        autoClose: 8000,
      });
      setSchedulingLoading(false);
      return;
    }

    setSchedulingLoading(true);
    try {
      // Get selected accounts details
      const selectedAccountsList = accounts.filter(acc =>
        selectedScheduleAccountIds.has(acc.accountId as string) || selectedScheduleAccountIds.has((acc as { id?: string }).id as string)
      );
      console.log('🔍 Scheduling posts to accounts:', selectedAccountsList.map(a => `${a.handle} (${a.channelType})`));

      // Create posts for each selected account
      // Generate crossPostGroupIds for posts scheduled to multiple accounts
      // Each content piece gets its own groupId to link cross-posted versions
      const isMultiAccount = selectedAccountsList.length > 1;
      const crossPostGroupIds = selectedPostsArray.map(() =>
        isMultiAccount ? crypto.randomUUID() : null
      );

      const allScheduledPosts: QueueScheduledPost[] = [];
      selectedAccountsList.forEach(account => {
        const accId = getAccountId(account);
        const accountPosts: QueueScheduledPost[] = selectedPostsArray.map((post, index) => ({
          id: `generated_${Date.now()}_${accId}_${index}`,
          content: post.content,
          reasoning: post.reasoning,
          confidence: post.confidence,
          scheduledFor: slots[index],
          status: 'scheduled',
          accountId: accId,
          channelType: account.channelType || CHANNEL_TYPES.THREADS,
          createdAt: new Date().toISOString(),
          // Link cross-posted versions together
          ...(crossPostGroupIds[index] ? { crossPostGroupId: crossPostGroupIds[index] } : {}),
        }));
        allScheduledPosts.push(...accountPosts);
      });

      console.log('🔍 Total posts to schedule:', allScheduledPosts.length, '(', selectedPostsArray.length, 'posts x', selectedAccountsList.length, 'accounts)');
      console.log('🔍 First scheduled post:', allScheduledPosts[0]);
      await aiAnalysisService.scheduleGeneratedPosts(allScheduledPosts);
      // Mark selected generated docs (if saved) as scheduled so they disappear from the list
      const selectedDocIds = selectedPostsArray.map(p => p.id).filter(Boolean);
      if (selectedDocIds.length) {
        try { await apiService.markGeneratedAsScheduled(selectedDocIds, user?.uid); } catch (error) { console.warn('Failed to mark drafts as scheduled:', error); }
      }
      setScheduledPosts(prev => [...prev, ...allScheduledPosts]);
      setGeneratedContent(prev => prev.filter(post => !selectedPosts.has(post.id)));
      setSelectedPosts(new Set());
      setScheduleConfigOpen(false);

      // Track milestone and app usage for post scheduling
      try {
        await progressTrackingService.trackMilestone(user?.uid as string, 'firstScheduledPost');
        await progressTrackingService.trackAppUsage(user?.uid as string, 'totalScheduledPosts', allScheduledPosts.length);
      } catch (error) {
        console.warn('Failed to track progress:', error);
      }

      // Track bulk scheduling analytics
      analyticsService.trackPostScheduling(allScheduledPosts.length, 'bulk_ai_generated_multi_account');

      const isFirstPost = scheduledPosts.length === 0;
      if (isFirstPost) {
        celebrateFirstPost();
      }
      notifications.show({
        title: t('queue.schedule.doneTitle', 'Posts scheduled'),
        message: t('queue.schedule.doneMsg', '{{count}} posts added to your queue.', { count: allScheduledPosts.length }),
        color: 'green',
      });
      setActiveTab('scheduled');
    } catch (error) {
      notifications.show({ title: 'Scheduling Failed', message: getErrorMessage(error) || 'Failed to schedule posts', color: 'red' });
    } finally {
      setSchedulingLoading(false);
    }
  };

  // Filter history posts to the time slot picked in Analytics
  const filterByTimeSlot = (posts: HistoryPost[]): HistoryPost[] => {
    if (!timeSlotFilter) return posts;
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return posts.filter(post => {
      const date = getPostDate(post);
      return days[date.getDay()] === timeSlotFilter.day && date.getHours() === timeSlotFilter.hour;
    });
  };

  // Export post history data to CSV
  const handleExportData = async (): Promise<void> => {
    try {
      if (!accountPosts || accountPosts.length === 0) {
        notifications.show({
          title: 'No Data to Export',
          message: 'No post history available to export.',
          color: 'orange',
        });
        return;
      }

      // Format data for export with enhanced metrics
      const exportData = accountPosts.map(post => {
        const baseDate = post.publishedAt || post.timestamp || post.createdAt || post.indexedAt;
        const publishedDate = baseDate ? new Date(baseDate) : new Date();
        const content = post.text || post.content || post.record?.text || '';
        const likes = post.likes || post.likeCount || post.metrics?.likes || 0;
        const replies = post.replies || post.replyCount || post.metrics?.replies || 0;
        const reposts = post.reposts || post.repostCount || post.metrics?.reposts || 0;
        const views = post.views || post.metrics?.views || 0;
        const quotes = post.quotes || post.metrics?.quotes || 0;
        const totalEngagement = likes + replies + reposts + quotes;
        const engagementRate = views > 0 ? ((totalEngagement / views) * 100).toFixed(2) : '0.00';

        return {
          'Post ID': post.id || post.uri || post.postId,
          'Published Date': publishedDate.toLocaleDateString(),
          'Published Time': publishedDate.toLocaleTimeString(),
          'Published Hour': publishedDate.getHours(),
          'Day of Week': publishedDate.toLocaleDateString('en-US', { weekday: 'long' }),
          'Text': content,
          'Character Count': content.length,
          'Has Media': ((post.media?.length ?? 0) > 0 || (post.embed?.images?.length ?? 0) > 0) ? 'Yes' : 'No',
          'Platform': selectedAccount?.channelType || 'threads',
          'URL': post.permalink || post.url || post.uri || '',
          'Views': views,
          'Likes': likes,
          'Replies': replies,
          'Reposts': reposts,
          'Quotes': quotes,
          'Total Engagement': totalEngagement,
          'Engagement Rate (%)': engagementRate,
        };
      });

      // Generate filename with current date and account
      const now = new Date();
      const dateStr = now.toISOString().split('T')[0];
      const accountName = selectedAccount?.handle || selectedAccount?.displayName || 'account';
      const filename = `sidecar-history-${accountName}-${dateStr}.csv`;

      // Use the existing export functionality
      threadsApiService.exportToCSV(exportData, filename);

      notifications.show({
        title: 'Export Successful',
        message: `Exported ${exportData.length} posts to ${filename}`,
        color: 'green',
        autoClose: 5000,
      });

    } catch (error) {
      console.error('Export failed:', error);
      notifications.show({
        title: 'Export Failed',
        message: 'Failed to export data. Please try again.',
        color: 'red',
      });
    }
  };

  // Everything not yet published lives in the queue (scheduled, overdue, failed)
  const scheduledList = scheduledPosts.filter((p) => p.status !== 'published');
  const historyList = filterByTimeSlot(accountPosts);

  // Networks the user can filter by: connected accounts plus anything already queued
  const queueNetworks = [...new Set([
    ...(accounts || []).map((acc) => acc.channelType || CHANNEL_TYPES.THREADS),
    ...scheduledList.map((post) => post.channelType || CHANNEL_TYPES.THREADS),
  ])];
  const hasFailedPosts = scheduledList.some((post) => post.status === 'failed');

  // Queue after the network and status filters (shared by calendar and list)
  const visibleQueue = scheduledList.filter((post) => {
    if (hiddenNetworks.has(post.channelType || CHANNEL_TYPES.THREADS)) return false;
    if (statusFilter === 'failed') return post.status === 'failed';
    if (statusFilter === 'scheduled') return post.status !== 'failed';
    return true;
  });

  // Group posts by day for the list view
  const groupedPostsByDate = groupPostsByDay(visibleQueue);

  const isAllAccountsView = selectedAccountId === 'all' || selectedAccountId === '_all_accounts_';
  const selectedPost = selectedPostId ? scheduledList.find((post) => post.id === selectedPostId) : null;

  const toggleNetwork = (network: string): void => {
    setHiddenNetworks((prev) => {
      const next = new Set(prev);
      if (next.has(network)) next.delete(network);
      else next.add(network);
      return next;
    });
  };

  const toggleBulkSelected = (post: { id: string }): void => {
    setBulkSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(post.id)) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
  };

  const toggleSelectMode = (): void => {
    setSelectMode((prev) => !prev);
    setBulkSelectedIds(new Set());
    setSelectedPostId(null);
  };

  const shiftCalendar = (direction: number): void => {
    setCalendarAnchor((prev) => (calendarRange === 'month'
      ? new Date(prev.getFullYear(), prev.getMonth() + direction, 1)
      : addDays(prev, 7 * direction)));
  };

  // Timeline date header, e.g. "Today · Wednesday, January 7"
  const formatDateHeader = (date: Date): string => {
    const label = date.toLocaleDateString(getAppLocale(), { weekday: 'long', month: 'long', day: 'numeric' });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const day = new Date(date);
    day.setHours(0, 0, 0, 0);
    const diffDays = Math.round((day.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return `${t('queue.posts.today', 'Today')} · ${label}`;
    if (diffDays === 1) return `${t('queue.posts.tomorrow', 'Tomorrow')} · ${label}`;
    return label;
  };

  // Time for the timeline, e.g. "1:19 PM"
  const formatTimeOnly = (dateStr: string): string =>
    new Date(dateStr).toLocaleTimeString(getAppLocale(), { hour: 'numeric', minute: '2-digit' });

  // Drag-and-drop handlers for timeline list view
  const handleListDragStart = useCallback((start: DragStart | null | undefined): void => {
    // Guard against null/undefined start (can happen if drag is cancelled unexpectedly)
    if (start && !isDraggingRef.current) {
      isDraggingRef.current = true;
      setIsDraggingList(true);
    }
  }, []);

  const handleListDragEnd = useCallback(async (result: DropResult | null | undefined): Promise<void> => {
    // Guard: Only process if we were actually dragging
    if (!isDraggingRef.current) return;

    // Always reset drag state first
    isDraggingRef.current = false;
    setIsDraggingList(false);

    // Guard against null/undefined result (can happen if drag is cancelled unexpectedly)
    if (!result) return;

    const { destination, draggableId } = result;
    if (!destination || !draggableId) return;

    // Find the post that was dragged
    const post = scheduledPosts.find(p => p.id === draggableId);
    if (!post) return;

    // Dropped in same place (posts-list)
    if (destination.droppableId === 'timeline-posts-list') return;

    // Calculate new date based on drop zone
    let newDate = new Date(post.scheduledFor);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    switch (destination.droppableId) {
      case 'drop-today':
        newDate = new Date(today);
        newDate.setHours(
          new Date(post.scheduledFor).getHours(),
          new Date(post.scheduledFor).getMinutes()
        );
        break;
      case 'drop-tomorrow':
        newDate = new Date(today);
        newDate.setDate(newDate.getDate() + 1);
        newDate.setHours(
          new Date(post.scheduledFor).getHours(),
          new Date(post.scheduledFor).getMinutes()
        );
        break;
      case 'drop-next-week':
        newDate = new Date(today);
        newDate.setDate(newDate.getDate() + 7);
        newDate.setHours(
          new Date(post.scheduledFor).getHours(),
          new Date(post.scheduledFor).getMinutes()
        );
        break;
      default:
        // Check if it's a date group drop (format: drop-date-YYYY-MM-DD)
        if (destination.droppableId.startsWith('drop-date-')) {
          const dateStr = destination.droppableId.replace('drop-date-', '');
          const [year, month, day] = dateStr.split('-').map(Number);
          newDate = new Date(year, month - 1, day);
          newDate.setHours(
            new Date(post.scheduledFor).getHours(),
            new Date(post.scheduledFor).getMinutes()
          );
        } else {
          return;
        }
    }

    // Don't update if the date hasn't changed
    const oldDate = new Date(post.scheduledFor);
    if (
      newDate.getFullYear() === oldDate.getFullYear() &&
      newDate.getMonth() === oldDate.getMonth() &&
      newDate.getDate() === oldDate.getDate()
    ) {
      return;
    }

    // Reschedule the post
    setDragRescheduleLoading(true);
    try {
      await aiAnalysisService.updateScheduledPost(post.id, {
        scheduledFor: newDate.toISOString(),
      });

      notifications.show({
        title: 'Post Rescheduled',
        message: `Moved to ${newDate.toLocaleDateString(getAppLocale(), { weekday: 'short', month: 'short', day: 'numeric' })}`,
        color: 'green',
      });

      // Reload data to reflect the change
      loadData();
    } catch (error) {
      console.error('Failed to reschedule post:', error);
      notifications.show({
        title: 'Reschedule Failed',
        message: getErrorMessage(error) || 'Failed to reschedule post',
        color: 'red',
      });
    } finally {
      setDragRescheduleLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduledPosts, loadData]);

  const isFreeQueueFull = !isPremium && scheduledList.length >= FREE_LIMITS.scheduledPosts;
  const openComposer = (): void => (isFreeQueueFull ? setUpgradeModalLimit('scheduledPosts') : setCreatePostOpen(true));
  const openAIModal = (): void => {
    setAiError(null);
    setAiModalOpen(true);
  };

  // No account connected yet
  if (!selectedAccountId) {
    return (
      <Container size="xl">
        <Text component="h1" m={0} mb="lg" fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em' }}>
          {t('queue.header.title')}
        </Text>
        <EmptyState
          icon={IconLink}
          title={t('queue.noAccount.title', 'Connect an account to start posting')}
          description={t('queue.noAccount.description', 'Connect a Threads, Instagram, Facebook, Bluesky or Mastodon account to schedule and publish posts.')}
          actionLabel={t('queue.noAccount.action', 'Connect account')}
          onAction={() => navigate('/app/settings', { state: { tab: 'channels' } })}
        />
      </Container>
    );
  }

  if (loading) {
    return (
      <Container size="xl">
        <Text component="h1" m={0} mb="lg" fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em' }}>
          {t('queue.header.title')}
        </Text>
        <Stack gap="md">
          {[1, 2, 3].map((i) => (
            <PostCardSkeleton key={i} />
          ))}
        </Stack>
      </Container>
    );
  }

  if (error) {
    return (
      <Container size="xl">
        <Text component="h1" m={0} mb="lg" fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em' }}>
          {t('queue.header.title')}
        </Text>
        <Alert icon={<IconAlertCircle size={16} />} title={t('queue.loadError', 'Couldn\'t load your posts')} color="red">
          <Text size="sm" mb="sm">{error}</Text>
          <Button onClick={loadData} size="xs" variant="light" color="red" leftSection={<IconRefresh size={14} />}>
            {t('queue.buttons.retry')}
          </Button>
        </Alert>
      </Container>
    );
  }

  // One line of plan usage instead of banners/badges
  const usageParts: string[] = [];
  if (!isPremium) {
    usageParts.push(t('queue.usage.queueSlots', '{{used}} of {{limit}} queue slots used', {
      used: Math.min(scheduledList.length, FREE_LIMITS.scheduledPosts),
      limit: FREE_LIMITS.scheduledPosts,
    }));
    if (freeTierUsage && freeTierLimits) {
      usageParts.push(t('queue.usage.aiFree', '{{remaining}} of {{limit}} AI posts left this month', {
        remaining: freeTierUsage.postsRemaining,
        limit: freeTierLimits.monthlyPosts,
      }));
    }
  } else if (premiumUsage?.contentGeneration) {
    usageParts.push(t('queue.usage.aiPremium', '{{remaining}} of {{limit}} AI posts left this period', {
      remaining: premiumUsage.contentGeneration.remaining,
      limit: premiumUsage.contentGeneration.limit,
    }));
  }

  const STATUS_BADGES: Record<string, StatusBadge> = {
    failed: { className: 'sc-badge sc-badge-danger', label: t('queue.posts.failed', 'Failed') },
    overdue: { className: 'sc-badge sc-badge-warning', label: t('queue.posts.overdue', 'Overdue') },
    scheduled: { className: 'sc-badge sc-badge-accent', label: t('queue.posts.scheduled', 'Scheduled') },
  };

  // Failed and overdue posts get a badge in the list; the side panel always shows one
  const renderStatusBadge = (post: QueueScheduledPost, showScheduled: boolean = false): JSX.Element | null => {
    const status = getPostStatus(post);
    if (status === 'scheduled' && !showScheduled) return null;
    const badge = STATUS_BADGES[status] || STATUS_BADGES.scheduled;
    const element = <span className={badge.className}>{badge.label}</span>;
    if (status === 'failed' && post.failureReason) {
      return <Tooltip label={post.failureReason} multiline w={260}>{element}</Tooltip>;
    }
    return element;
  };

  const getThumbnail = (post: QueueScheduledPost): string | null => {
    const media = post.media?.[0];
    if (media && media.type !== 'video') return media.url as string;
    return post.image || post.mediaUrls?.[0] || null;
  };

  const canPublishNow = (post: QueueScheduledPost): boolean => ['overdue', 'failed'].includes(getPostStatus(post));

  const handleDuplicate = (post: QueueScheduledPost): void => {
    if (!isFreeQueueFull) setDuplicateText(post.content || '');
    setSuggestedCreateTime(null);
    openComposer();
  };

  const renderDropZone = (droppableId: string, label: string): JSX.Element => (
    <Droppable droppableId={droppableId}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.droppableProps}
          className={`q-dropzone${snapshot.isDraggingOver ? ' is-over' : ''}`}
        >
          {label}
          {provided.placeholder}
        </div>
      )}
    </Droppable>
  );

  // Filters shared by the calendar and list: networks, status, notes toggle
  const renderQueueFilters = (): JSX.Element | null => {
    const showNetworks = queueNetworks.length > 1;
    const showStatus = hasFailedPosts || statusFilter !== 'all';
    if (!showNetworks && !showStatus && viewMode !== 'calendar') return null;

    return (
      <div className="q-filters">
        {showNetworks && (
          <div className="q-filter-group" role="group" aria-label={t('queue.filters.networks', 'Show networks')}>
            <span className="sc-label" style={{ color: 'var(--ink-muted)' }}>{t('queue.filters.show', 'Show')}</span>
            {queueNetworks.map((network) => (
              <button
                key={network}
                type="button"
                className={`sc-pchip sc-p-${network}`}
                aria-pressed={!hiddenNetworks.has(network)}
                onClick={() => toggleNetwork(network)}
              >
                <span className={`sc-pmark sc-p-${network}`} aria-hidden="true">{getPlatformName(network).charAt(0)}</span>
                {getPlatformName(network)}
              </button>
            ))}
          </div>
        )}
        {showStatus && (
          <div className="sc-seg" role="group" aria-label={t('queue.filters.status', 'Status')}>
            {([
              { value: 'all', label: t('queue.filters.all', 'All') },
              { value: 'scheduled', label: t('queue.posts.scheduled', 'Scheduled') },
              { value: 'failed', label: t('queue.posts.failed', 'Failed') },
            ] as const).map((option) => (
              <button key={option.value} type="button" aria-pressed={statusFilter === option.value} onClick={() => setStatusFilter(option.value)}>
                {option.label}
              </button>
            ))}
          </div>
        )}
        {viewMode === 'calendar' && (
          <Button
            size="xs"
            variant={notesCollapsed ? 'subtle' : 'light'}
            color={notesCollapsed ? 'gray' : undefined}
            leftSection={<IconNote size={14} />}
            onClick={() => setNotesCollapsed(!notesCollapsed)}
            style={{ marginLeft: 'auto' }}
          >
            {notesCollapsed ? t('queue.notes.show', 'Show notes') : t('queue.notes.hide', 'Hide notes')}
          </Button>
        )}
      </div>
    );
  };

  // Bulk edit: pick posts in the calendar or list, then reschedule them together
  const renderBulkBar = (): JSX.Element | null => {
    if (!selectMode) return null;
    const picked = visibleQueue.filter((post) => bulkSelectedIds.has(post.id));
    return (
      <div className="sc-card q-bulkbar" role="region" aria-label={t('queue.bulk.label', 'Bulk edit')}>
        <span className="sc-label">
          {picked.length > 0
            ? t('queue.bulk.selected', '{{count}} selected', { count: picked.length })
            : t('queue.bulk.hint', 'Click posts to select them')}
        </span>
        <Button size="xs" variant="subtle" onClick={() => setBulkSelectedIds(new Set(visibleQueue.map((post) => post.id)))}>
          {t('queue.bulk.selectAll', 'Select all ({{count}})', { count: visibleQueue.length })}
        </Button>
        {picked.length > 0 && (
          <Button size="xs" variant="subtle" color="gray" onClick={() => setBulkSelectedIds(new Set())}>
            {t('queue.bulk.clear', 'Clear')}
          </Button>
        )}
        <Group gap="xs" ml="auto">
          <Button size="xs" leftSection={<IconCalendarTime size={14} />} disabled={picked.length === 0} onClick={() => handleBulkReschedule(picked)}>
            {t('queue.bulk.reschedule', 'Reschedule')}
          </Button>
          <Button size="xs" variant="default" onClick={toggleSelectMode}>
            {t('queue.bulk.done', 'Done')}
          </Button>
        </Group>
      </div>
    );
  };

  // Side panel for the post picked in the calendar
  const renderSelectedPost = (post: QueueScheduledPost): JSX.Element => {
    const date = new Date(post.scheduledFor);
    const channelType = post.channelType || CHANNEL_TYPES.THREADS;
    const thumbnail = getThumbnail(post);
    return (
      <section aria-labelledby="queue-selected-title" className="sc-card q-panel">
        <div className="q-panel-head">
          <h2 id="queue-selected-title" className="q-panel-title">
            {date.toLocaleString(getAppLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </h2>
          <Group gap={6} wrap="nowrap">
            {renderStatusBadge(post, true)}
            <CloseButton size="sm" onClick={() => setSelectedPostId(null)} aria-label={t('queue.panel.close', 'Close details')} />
          </Group>
        </div>
        <div className="q-chips">
          <span className={`sc-pchip sc-p-${channelType}`} aria-pressed="true" style={{ cursor: 'default' }}>
            <span className={`sc-pmark sc-p-${channelType}`} aria-hidden="true">{getPlatformName(channelType).charAt(0)}</span>
            {getPlatformName(channelType)}
            {post.accountHandle && <span style={{ color: 'var(--ink-muted)', fontWeight: 400 }}>@{post.accountHandle}</span>}
          </span>
        </div>
        {thumbnail && <img className="q-panel-media" src={thumbnail} alt="" loading="lazy" />}
        <p className="q-panel-text">{post.content || post.text || t('queue.history.noText', 'Media only')}</p>
        {post.status === 'failed' && post.failureReason && (
          <p className="q-panel-error">{post.failureReason}</p>
        )}
        <div className="q-panel-actions">
          <Button size="xs" onClick={() => handleEditPost(post)}>
            {t('queue.panel.edit', 'Edit post')}
          </Button>
          <Button size="xs" variant="default" onClick={() => handleBulkReschedule([post])}>
            {t('queue.panel.reschedule', 'Reschedule')}
          </Button>
          <Button size="xs" variant="subtle" onClick={() => handleDuplicate(post)}>
            {t('queue.panel.duplicate', 'Duplicate')}
          </Button>
          {canPublishNow(post) && (
            <Button
              size="xs"
              variant="light"
              leftSection={<IconSend size={14} />}
              loading={publishingNow === post.id}
              onClick={() => handlePublishNow(post, post.content)}
            >
              {post.status === 'failed' ? t('queue.posts.retryPublish', 'Retry now') : t('queue.posts.publishNow', 'Publish now')}
            </Button>
          )}
          <Button size="xs" variant="subtle" color="red" leftSection={<IconTrash size={14} />} onClick={() => handleDeletePost(post.id)}>
            {t('queue.buttons.delete')}
          </Button>
        </div>
      </section>
    );
  };

  // Side panel when nothing is picked: a hint and the evergreen library
  const renderPanelPlaceholder = (): JSX.Element => (
    <div className="sc-card q-panel">
      <p className="q-muted" style={{ margin: 0 }}>
        {selectMode
          ? t('queue.panel.bulkHint', 'Pick the posts you want to move, then choose Reschedule.')
          : t('queue.panel.empty', 'Pick a post in the calendar to see its details.')}
      </p>
      <div className="q-evergreen">
        <span className="sc-label">{t('queue.evergreen.title', 'Evergreen library')}</span>
        <span className="q-muted">
          {evergreenCount > 0
            ? t('queue.evergreen.ready', '{{count}} posts ready to fill open slots', { count: evergreenCount })
            : t('queue.evergreen.pitch', 'Save your best posts here and reuse them when the queue runs low.')}
        </span>
        <button type="button" className="sc-link" style={{ alignSelf: 'flex-start' }} onClick={() => setActiveTab('evergreen')}>
          {t('queue.evergreen.browse', 'Browse library')}
        </button>
      </div>
    </div>
  );

  const renderScheduledList = (): JSX.Element => {
    if (scheduledList.length === 0) {
      return (
        <EmptyState
          icon={IconCalendarTime}
          title={t('queue.emptyStates.noScheduled.title')}
          description={t('queue.emptyStates.noScheduled.description')}
          actionLabel={t('queue.buttons.createPost')}
          onAction={openComposer}
        />
      );
    }

    if (visibleQueue.length === 0) {
      return (
        <div className="sc-empty">
          <p className="q-muted" style={{ margin: 0 }}>{t('queue.filters.noMatch', 'No queued posts match these filters.')}</p>
        </div>
      );
    }

    return (
      <DragDropContext onDragStart={handleListDragStart} onDragEnd={handleListDragEnd}>
        <Stack gap="lg">
          {isDraggingList && (
            <SimpleGrid cols={3} spacing="xs">
              {renderDropZone('drop-today', t('queue.posts.today', 'Today'))}
              {renderDropZone('drop-tomorrow', t('queue.posts.tomorrow', 'Tomorrow'))}
              {renderDropZone('drop-next-week', t('queue.posts.nextWeek', 'Next week'))}
            </SimpleGrid>
          )}

          {dragRescheduleLoading && (
            <Group justify="center" gap="xs">
              <Loader size="xs" />
              <Text size="sm" c="dimmed">{t('queue.posts.rescheduling', 'Rescheduling…')}</Text>
            </Group>
          )}

          <Droppable droppableId="timeline-posts-list">
            {(provided) => (
              <Stack gap="lg" ref={provided.innerRef} {...provided.droppableProps}>
                {groupedPostsByDate.map((dateGroup, groupIndex) => (
                  <section key={dateGroup.dateKey} aria-label={formatDateHeader(dateGroup.date)}>
                    {/* Date header - also a drop target */}
                    <Droppable droppableId={`drop-date-${dateGroup.date.getFullYear()}-${String(dateGroup.date.getMonth() + 1).padStart(2, '0')}-${String(dateGroup.date.getDate()).padStart(2, '0')}`}>
                      {(dropProvided, dropSnapshot) => (
                        <div
                          ref={dropProvided.innerRef}
                          {...dropProvided.droppableProps}
                          className={`q-day-head${isDraggingList ? ' is-target' : ''}${dropSnapshot.isDraggingOver ? ' is-over' : ''}`}
                        >
                          {formatDateHeader(dateGroup.date)}
                          {dropProvided.placeholder}
                        </div>
                      )}
                    </Droppable>

                    <div className="sc-card q-list-card">
                      {dateGroup.posts.map((post, postIndex) => {
                        const isOverdue = getPostStatus(post) === 'overdue';
                        const channelType = post.channelType || CHANNEL_TYPES.THREADS;
                        const thumbnail = getThumbnail(post);
                        const isPicked = bulkSelectedIds.has(post.id);
                        const globalIndex = groupedPostsByDate
                          .slice(0, groupIndex)
                          .reduce((acc, g) => acc + g.posts.length, 0) + postIndex;

                        return (
                          <Draggable key={post.id} draggableId={post.id} index={globalIndex} isDragDisabled={selectMode}>
                            {(dragProvided, dragSnapshot) => (
                              <div
                                ref={dragProvided.innerRef}
                                {...dragProvided.draggableProps}
                                {...dragProvided.dragHandleProps}
                                className={`sc-qitem q-row${dragSnapshot.isDragging ? ' is-dragging' : ''}${isPicked ? ' is-picked' : ''}`}
                                style={{
                                  ...dragProvided.draggableProps.style,
                                  ...(selectMode ? { gridTemplateColumns: '100px 1fr auto' } : {}),
                                }}
                                onClick={() => {
                                  if (dragSnapshot.isDragging) return;
                                  if (selectMode) toggleBulkSelected(post);
                                  else handleEditPost(post);
                                }}
                              >
                                <div className="q-row-time">
                                  {selectMode && (
                                    <Checkbox
                                      size="xs"
                                      checked={isPicked}
                                      onChange={() => toggleBulkSelected(post)}
                                      onClick={(e) => e.stopPropagation()}
                                      aria-label={t('queue.bulk.selectPost', 'Select post at {{time}}', { time: formatTimeOnly(post.scheduledFor) })}
                                    />
                                  )}
                                  <span className="sc-qtime" style={isOverdue ? { color: 'var(--warning)' } : undefined}>
                                    {formatTimeOnly(post.scheduledFor)}
                                  </span>
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div className="sc-qtext">{post.content || post.text || t('queue.history.noText', 'Media only')}</div>
                                  <div className="sc-qmeta">
                                    <PlatformMark channelType={channelType} avatarUrl={findPostAvatarUrl(accounts, post.accountHandle, channelType)} size="sm" />
                                    <span>{post.accountHandle ? `@${post.accountHandle}` : getPlatformName(channelType)}</span>
                                    {renderStatusBadge(post)}
                                    <Group gap={4} ml="auto" wrap="nowrap" onClick={(e) => e.stopPropagation()}>
                                      {canPublishNow(post) && (
                                        <Button
                                          size="compact-xs"
                                          variant="light"
                                          leftSection={<IconSend size={12} />}
                                          loading={publishingNow === post.id}
                                          onClick={() => handlePublishNow(post, post.content)}
                                        >
                                          {post.status === 'failed' ? t('queue.posts.retryPublish', 'Retry now') : t('queue.posts.publishNow', 'Publish now')}
                                        </Button>
                                      )}
                                      <Tooltip label={t('queue.buttons.edit')}>
                                        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('queue.buttons.edit')} onClick={() => handleEditPost(post)}>
                                          <IconEdit size={15} />
                                        </ActionIcon>
                                      </Tooltip>
                                      <Tooltip label={t('queue.buttons.delete')}>
                                        <ActionIcon variant="subtle" color="red" size="sm" aria-label={t('queue.buttons.delete')} onClick={() => handleDeletePost(post.id)}>
                                          <IconTrash size={15} />
                                        </ActionIcon>
                                      </Tooltip>
                                    </Group>
                                  </div>
                                </div>
                                {thumbnail ? <img className="sc-qthumb" src={thumbnail} alt="" loading="lazy" /> : <span />}
                              </div>
                            )}
                          </Draggable>
                        );
                      })}
                    </div>
                  </section>
                ))}
                {provided.placeholder}
              </Stack>
            )}
          </Droppable>
        </Stack>
      </DragDropContext>
    );
  };

  // Calendar: grid on the left, selected post and notes on the right
  const renderCalendar = (): JSX.Element => (
    <div className="q-cal-layout">
      <div className="q-cal-main">
        <QueueCalendarView
          scheduledPosts={visibleQueue}
          range={calendarRange}
          anchorDate={calendarAnchor}
          notes={calendarNotes}
          queueSlotSettings={queueSlotSettings}
          viewAllAccounts={isAllAccountsView}
          selectedPostId={selectedPostId}
          onSelectPost={(post) => (isMobile ? handleEditPost(post) : setSelectedPostId(post.id))}
          selectMode={selectMode}
          selectedIds={bulkSelectedIds}
          onToggleSelect={toggleBulkSelected}
          onPostClick={handleEditPost}
          onPostUpdated={(postId, updates) => setScheduledPosts((prev) => prev.map((post) => (
            post.id === postId ? { ...post, ...updates } : post
          )))}
          onQuickSchedule={(suggestedDate) => {
            setSuggestedCreateTime({ scheduledDate: suggestedDate });
            openComposer();
          }}
          onDeletePost={(post) => handleDeletePost(post.id)}
          onBulkReschedule={handleBulkReschedule}
        />
        <p className="q-muted q-hint">
          {queueSlotSettings?.autoQueue
            ? t('queue.calendar.hintSlots', 'Drag a post to another day to reschedule it. Dashed slots are open queue times.')
            : t('queue.calendar.hint', 'Drag a post to another day to reschedule it. Click a day number to see all of its posts.')}
        </p>
      </div>
      {(!isMobile || !notesCollapsed) && (
        <aside className="q-cal-side" aria-label={t('queue.panel.label', 'Post details')}>
          {!isMobile && (selectedPost && !selectMode ? renderSelectedPost(selectedPost) : renderPanelPlaceholder())}
          {!notesCollapsed && (
            <div className="sc-card">
              <CalendarNotes scheduledPosts={scheduledList} hideCollapseButton onNotesChange={setCalendarNotes} />
            </div>
          )}
        </aside>
      )}
    </div>
  );

  const renderGenerated = (): JSX.Element => {
    if (generatedContent.length === 0) {
      return (
        <EmptyState
          icon={IconSparkles}
          title={t('queue.emptyStates.noGenerated.title')}
          description={t('queue.emptyStates.noGenerated.description')}
          actionLabel={t('queue.buttons.aiGenerate')}
          onAction={openAIModal}
        />
      );
    }

    const allSelected = selectedPosts.size === generatedContent.length;
    return (
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="xs">
            <Checkbox
              checked={allSelected}
              indeterminate={selectedPosts.size > 0 && !allSelected}
              onChange={handleSelectAll}
              label={selectedPosts.size > 0
                ? t('queue.generated.selected', '{{count}} selected', { count: selectedPosts.size })
                : t('queue.buttons.selectAll')}
            />
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Button size="sm" leftSection={<IconCalendarTime size={16} />} onClick={handleScheduleGenerated} disabled={selectedPosts.size === 0}>
              {selectedPosts.size > 0
                ? t('queue.generated.scheduleCount', { defaultValue: 'Schedule {{count}}', count: selectedPosts.size })
                : t('queue.buttons.schedulePosts')}
            </Button>
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <ActionIcon variant="default" size={36} aria-label={t('queue.generated.more', 'More draft actions')}>
                  <IconDots size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item leftSection={<IconEdit size={16} />} onClick={handleBulkEdit} disabled={selectedPosts.size === 0}>
                  {t('queue.buttons.edit')}
                </Menu.Item>
                <Menu.Item leftSection={<IconDownload size={16} />} onClick={handleExportGeneratedContent}>
                  {t('queue.buttons.export')}
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={handleDeleteSelected} disabled={selectedPosts.size === 0}>
                  {t('queue.buttons.delete')}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>


        <Stack gap="sm">
          {generatedContent.map((post, index) => (
            <Paper key={post.id} p="sm" radius="md" withBorder>
              <Group align="flex-start" gap="sm" wrap="nowrap">
                <Checkbox
                  checked={selectedPosts.has(post.id)}
                  onChange={(e) => handlePostSelection(post.id, e.currentTarget.checked)}
                  mt={6}
                  aria-label={t('queue.generated.selectPost', 'Select draft {{number}}', { number: index + 1 })}
                />
                <Textarea
                  aria-label={t('queue.modals.editPost.contentLabel')}
                  value={post.content}
                  onChange={(e) => handleEditGeneratedContent(post.id, e.target.value)}
                  minRows={2}
                  autosize
                  style={{ flex: 1 }}
                />
              </Group>
            </Paper>
          ))}
        </Stack>
      </Stack>
    );
  };

  const renderHistory = (): JSX.Element => {
    if (accountPostsLoading && accountPosts.length === 0) {
      return (
        <Group justify="center" py="xl" gap="xs">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">{t('queue.history.loading', 'Loading post history…')}</Text>
        </Group>
      );
    }

    if (accountPosts.length === 0) {
      return (
        <EmptyState
          icon={IconCheck}
          title={t('queue.history.emptyTitle', 'No posts yet')}
          description={t('queue.history.emptyDescription', 'Posts you publish will show up here.')}
          actionLabel={t('queue.buttons.createPost')}
          onAction={openComposer}
        />
      );
    }

    const platformName = CHANNEL_CONFIG[selectedAccount?.channelType as ChannelType]?.name || 'Threads';

    return (
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Text size="sm" c="dimmed">
            {t('queue.history.count', '{{count}} posts loaded', { count: historyList.length })}
          </Text>
          <Button size="xs" variant="default" leftSection={<IconDownload size={14} />} onClick={handleExportData}>
            {t('queue.history.export', 'Export CSV')}
          </Button>
        </Group>

        {timeSlotFilter && (
          <Alert
            icon={<IconClock size={16} />}
            variant="light"
            withCloseButton
            onClose={() => setTimeSlotFilter(null)}
            title={t('queue.filters.timeSlotTitle', { day: timeSlotFilter.day, hour: timeSlotFilter.hour })}
          >
            <Button size="xs" variant="subtle" onClick={() => setTimeSlotFilter(null)}>
              {t('queue.buttons.clearFilter')}
            </Button>
          </Alert>
        )}

        <Stack gap="sm">
          {historyList.map((post) => {
            const content = post.text || post.content || post.record?.text || '';
            const likes = post.likes || post.likeCount || post.metrics?.likes || post.record?.likeCount || 0;
            const replies = post.replies || post.replyCount || post.metrics?.replies || post.record?.replyCount || 0;
            const reposts = post.reposts || post.repostCount || post.metrics?.reposts || post.record?.repostCount || 0;
            const permalink = post.permalink || post.url || (post.uri?.startsWith('http') ? post.uri : null);
            const mediaItems = post.media || post.embed?.images || [];

            return (
              <Paper key={getPostKey(post)} p="sm" radius="md" withBorder>
                <Group justify="space-between" mb={6} wrap="wrap" gap="xs">
                  <Text size="xs" c="dimmed">
                    {getPostDate(post).toLocaleString(getAppLocale(), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </Text>
                  <Group gap="md">
                    <Group gap={4}><IconHeart size={14} /><Text size="xs">{likes}</Text></Group>
                    <Group gap={4}><IconMessageCircle size={14} /><Text size="xs">{replies}</Text></Group>
                    <Group gap={4}><IconRepeat size={14} /><Text size="xs">{reposts}</Text></Group>
                  </Group>
                </Group>
                <Group align="flex-start" wrap="nowrap" gap="sm">
                  <Text size="sm" lineClamp={4} style={{ whiteSpace: 'pre-wrap', flex: 1 }}>
                    {content || <Text span c="dimmed" size="sm">{t('queue.history.noText', 'Media only')}</Text>}
                  </Text>
                  {mediaItems.length > 0 && (
                    <Image
                      src={mediaItems[0].url || mediaItems[0].thumb || mediaItems[0].fullsize}
                      alt=""
                      radius="sm"
                      w={56}
                      h={56}
                      fit="cover"
                      style={{ flexShrink: 0 }}
                    />
                  )}
                </Group>
                {permalink && (
                  <Anchor href={permalink} target="_blank" rel="noreferrer" size="xs" mt={6} display="inline-block">
                    {t('queue.history.openOn', 'Open on {{platform}}', { platform: platformName })}
                  </Anchor>
                )}
              </Paper>
            );
          })}
        </Stack>

        {historyCursor && (
          <Group justify="center">
            <Button variant="default" onClick={loadOlderPosts} loading={loadingOlderPosts}>
              {t('queue.history.loadOlder', 'Load older posts')}
            </Button>
          </Group>
        )}
      </Stack>
    );
  };

  // Header summary: the visible week or month in calendar view, the queue size otherwise
  const isCalendarView = activeTab === 'scheduled' && viewMode === 'calendar';
  let headerSummary = scheduledList.length > 0
    ? t('queue.header.queuedCount', '{{count}} posts waiting to go out', { count: scheduledList.length })
    : t('queue.header.emptySubtitle', 'Nothing scheduled yet');
  if (isCalendarView && calendarRange === 'week') {
    const weekStart = getWeekStart(calendarAnchor);
    const { from, to } = getRangeParts(weekStart, addDays(weekStart, 6), getAppLocale());
    const openSlotCount = getWeekDays(weekStart)
      .reduce((sum, day) => sum + getOpenQueueSlots(day, visibleQueue, queueSlotSettings).length, 0);
    headerSummary = t('queue.header.weekSummary', {
      defaultValue: '{{from}} to {{to}}. {{count}} posts left this week.',
      from,
      to,
      count: countPostsLeft(visibleQueue, weekStart, addDays(weekStart, 7)),
    });
    if (openSlotCount > 0) {
      headerSummary += ` ${t('queue.header.openSlots', { defaultValue: '{{count}} open queue slots.', count: openSlotCount })}`;
    }
  } else if (isCalendarView) {
    const monthStart = new Date(calendarAnchor.getFullYear(), calendarAnchor.getMonth(), 1);
    headerSummary = t('queue.header.monthSummary', {
      defaultValue: '{{month}}. {{count}} posts left this month.',
      month: monthStart.toLocaleDateString(getAppLocale(), { month: 'long', year: 'numeric' }),
      count: countPostsLeft(visibleQueue, monthStart, new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1)),
    });
  }

  return (
    <Container size="xl" px={0}>
      {isMobile ? (
        <MobileQueue
          posts={scheduledList}
          drafts={generatedContent as MobileQueueDraft[]}
          onCreate={openComposer}
          onOpenPost={handleEditPost}
          onEditDraft={handleEditGeneratedContent}
          onRemoveDraft={handleRemoveDraft}
          onScheduleAllDrafts={handleScheduleAllDrafts}
        />
      ) : (
        <>
        <header className="q-header">
          <div className="q-title-row">
            <Text component="h1" m={0} fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em' }}>
              {t('queue.header.title')}
            </Text>
            <div className="q-header-actions">
              <Button.Group>
                <Button size="sm" leftSection={<IconPlus size={16} />} onClick={openComposer} data-action="create-post">
                  {t('queue.buttons.createPost')}
                </Button>
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <Button
                      size="sm"
                      px={8}
                      aria-label={t('queue.buttons.moreCreateOptions', { defaultValue: 'More creation options' })}
                      style={{ borderLeft: '1px solid rgba(255, 255, 255, 0.2)' }}
                    >
                      <IconChevronDown size={14} stroke={2.25} />
                    </Button>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item leftSection={<IconPlus size={16} />} onClick={openComposer}>
                      {t('postCreator.newPost', { defaultValue: 'New post' })}
                    </Menu.Item>
                    <Menu.Item leftSection={<IconFileImport size={16} />} onClick={() => setCsvUploadOpen(true)}>
                      {t('queue.buttons.importCsv', { defaultValue: 'Import CSV (Bulk upload)' })}
                    </Menu.Item>
                    <Menu.Item leftSection={<IconSparkles size={16} />} onClick={openAIModal}>
                      {t('queue.buttons.aiGenerate', { defaultValue: 'AI generate drafts' })}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </Button.Group>
              {/* Everything else stays out of the way */}
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon variant="default" size={36} aria-label={t('queue.buttons.more', 'More')} loading={aiLoading}>
                    <IconDots size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item leftSection={<IconSparkles size={16} />} onClick={openAIModal}>
                    {t('queue.buttons.aiGenerate')}
                  </Menu.Item>
                  <Menu.Item leftSection={<IconFileImport size={16} />} onClick={() => setCsvUploadOpen(true)}>
                    {t('queue.buttons.importCsv', 'Import CSV')}
                  </Menu.Item>
                  {activeTab === 'scheduled' && scheduledList.length > 0 && (
                    <Menu.Item leftSection={<IconEdit size={16} />} onClick={toggleSelectMode}>
                      {selectMode ? t('queue.bulk.done', 'Done') : t('queue.buttons.bulkEdit', 'Bulk edit')}
                    </Menu.Item>
                  )}
                  <Menu.Item leftSection={<IconRefresh size={16} />} onClick={loadData}>
                    {t('common.refresh')}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </div>
          </div>
          <Text m={0} fz={14} lh="20px" c="dimmed">
            {[headerSummary, ...usageParts].join(' · ')}
            {!isPremium && (
              <>
                {' · '}
                <Anchor component={Link} to="/app/upgrade" fz={14}>
                  {t('queue.usage.upgrade', 'Upgrade')}
                </Anchor>
              </>
            )}
          </Text>
        </header>

        <Tabs value={activeTab} onChange={setActiveTab}>
          <Tabs.List mb="md" className="q-tabs">
            <Tabs.Tab value="scheduled">
              {`${t('queue.tabs.scheduled')} (${scheduledList.length})`}
            </Tabs.Tab>
            {(generatedContent.length > 0 || activeTab === 'generated') && (
              <Tabs.Tab value="generated">
                {`${t('queue.tabs.drafts', 'Drafts')} (${generatedContent.length})`}
              </Tabs.Tab>
            )}
            <Tabs.Tab value="published">
              {t('queue.tabs.published')}
            </Tabs.Tab>
            {/* Rarely used tabs live under More; the active one shows its name */}
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <UnstyledButton
                  className="mantine-Tabs-tab q-more-tab"
                  data-active={MORE_TABS.includes(activeTab as string) || undefined}
                  aria-label={t('queue.tabs.more', 'More tabs')}
                >
                  {activeTab === 'evergreen'
                    ? t('queue.tabs.evergreen', 'Evergreen')
                    : activeTab === 'media'
                      ? t('queue.tabs.media', 'Media')
                      : t('queue.tabs.moreLabel', 'More')}
                  <IconChevronDown size={14} aria-hidden="true" />
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item onClick={() => setActiveTab('evergreen')}>
                  {`${t('queue.tabs.evergreen', 'Evergreen')}${evergreenCount > 0 ? ` (${evergreenCount})` : ''}`}
                </Menu.Item>
                <Menu.Item onClick={() => setActiveTab('media')}>
                  {t('queue.tabs.media', 'Media')}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Tabs.List>

          {/* Scheduled: list or calendar */}
          <Tabs.Panel value="scheduled" data-posts-list>
            <Stack gap={16}>
              <div className="q-view-controls">
                {isCalendarView && (
                  <div className="q-nav">
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size={36}
                      onClick={() => shiftCalendar(-1)}
                      aria-label={calendarRange === 'month'
                        ? t('queue.calendar.prevMonth', 'Previous month')
                        : t('queue.calendar.prevWeek', 'Previous week')}
                    >
                      <IconChevronLeft size={16} />
                    </ActionIcon>
                    <Button variant="default" size="sm" onClick={() => setCalendarAnchor(new Date())}>
                      {t('queue.posts.today', 'Today')}
                    </Button>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size={36}
                      onClick={() => shiftCalendar(1)}
                      aria-label={calendarRange === 'month'
                        ? t('queue.calendar.nextMonth', 'Next month')
                        : t('queue.calendar.nextWeek', 'Next week')}
                    >
                      <IconChevronRight size={16} />
                    </ActionIcon>
                  </div>
                )}
                <div className="sc-seg" role="group" aria-label={t('queue.view.label', 'View')}>
                  <button type="button" aria-pressed={viewMode === 'calendar'} onClick={() => setViewMode('calendar')}>
                    {t('common.calendar')}
                  </button>
                  <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>
                    {t('common.list')}
                  </button>
                </div>
                {isCalendarView && (
                  <div className="sc-seg" role="group" aria-label={t('queue.calendar.range', 'Range')}>
                    <button type="button" aria-pressed={calendarRange === 'week'} onClick={() => setCalendarRange('week')}>
                      {t('queue.calendar.week', 'Week')}
                    </button>
                    <button type="button" aria-pressed={calendarRange === 'month'} onClick={() => setCalendarRange('month')}>
                      {t('queue.calendar.month', 'Month')}
                    </button>
                  </div>
                )}
              </div>
              {renderQueueFilters()}
              {renderBulkBar()}
              {viewMode === 'calendar' ? renderCalendar() : renderScheduledList()}
            </Stack>
          </Tabs.Panel>

          <Tabs.Panel value="generated">
            {renderGenerated()}
          </Tabs.Panel>

          <Tabs.Panel value="published">
            {renderHistory()}
          </Tabs.Panel>

          <Tabs.Panel value="evergreen">
            <EvergreenLibraryView onPostCountChange={setEvergreenCount} isActive={activeTab === 'evergreen'} />
          </Tabs.Panel>

          <Tabs.Panel value="media">
            <MediaLibraryView />
          </Tabs.Panel>
        </Tabs>
        </>
      )}

      {/* AI Generation Modal */}
      <Modal
        opened={aiModalOpen}
        onClose={() => !aiLoading && setAiModalOpen(false)}
        title={t('queue.modals.aiGeneration.title')}
        size="md"
      >
        <Stack gap="md">
          {/* Brand & Account Context Banner */}
          <Paper withBorder radius="md" p="xs" bg="var(--surface-sunken)">
            <Group justify="space-between" wrap="nowrap">
              <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                <PlatformMark channelType={selectedAccount?.channelType || 'threads'} size="sm" />
                <Box style={{ minWidth: 0 }}>
                  <Text fz={13} fw={600} truncate>
                    {selectedSet?.name
                      ? `${selectedSet.name} · ${selectedAccount?.displayName || selectedAccount?.handle || t('nav.allAccounts')}`
                      : (selectedAccount?.displayName || selectedAccount?.handle || t('nav.allAccounts'))}
                  </Text>
                  <Text fz={11} c="dimmed" truncate>
                    {selectedSet
                      ? t('queue.ai.brandContext', { defaultValue: 'Brand voice: {{name}}', name: selectedSet.name })
                      : t('queue.ai.accountContext', { defaultValue: 'Account: @{{handle}}', handle: selectedAccount?.handle || 'default' })}
                  </Text>
                </Box>
              </Group>
              <Button
                variant="subtle"
                size="compact-xs"
                component={Link}
                to="/app/settings?tab=brand"
                style={{ flexShrink: 0 }}
              >
                {t('queue.ai.editVoice', 'Edit voice')}
              </Button>
            </Group>
          </Paper>

          <Text size="sm" c="dimmed">
            {t('queue.modals.aiGeneration.description')}
          </Text>

          <NumberInput
            label={t('queue.modals.aiGeneration.postsLabel')}
            value={postsToGenerate}
            onChange={(value: string | number) => setPostsToGenerate(Number(value) || 1)}
            min={1}
            max={20}
            hideControls={isMobile}
            disabled={aiLoading}
          />

          <Textarea
            label={t('queue.modals.aiGeneration.focusLabel')}
            placeholder={t('queue.modals.aiGeneration.focusPlaceholder')}
            value={focusText}
            onChange={(e) => setFocusText(e.target.value)}
            minRows={2}
            maxRows={4}
            autosize
            disabled={aiLoading}
          />

          <Textarea
            label={t('queue.modals.aiGeneration.avoidLabel')}
            placeholder={t('queue.modals.aiGeneration.avoidPlaceholder')}
            value={avoidText}
            onChange={(e) => setAvoidText(e.target.value)}
            minRows={2}
            maxRows={4}
            autosize
            disabled={aiLoading}
          />

          {aiError && (
            <Alert color="red" variant="light" icon={<IconAlertCircle size={16} />} title={t('queue.ai.failedTitle', 'Generation failed')}>
              <Text size="sm">{aiError}</Text>
            </Alert>
          )}

          {aiLoading && (
            <Text size="xs" c="dimmed">
              {t('queue.ai.wait', 'This usually takes 20–40 seconds. Keep this window open.')}
            </Text>
          )}

          <Group justify="flex-end">
            <Button variant="subtle" color="gray" onClick={() => setAiModalOpen(false)} disabled={aiLoading}>
              {t('queue.buttons.cancel')}
            </Button>
            <Button onClick={handleAIGeneration} loading={aiLoading}>
              {aiError ? t('queue.buttons.retry') : t('queue.modals.aiGeneration.generateButton')}
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Edit Post Modal */}
      <Modal
        opened={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={t('queue.modals.editPost.title')}
        size="md"
      >
        {editingPost && (() => {
          const scheduledDate = toScheduledDate(editingPost.scheduledFor);
          const isOverdue = editingPost.status === 'scheduled' && scheduledDate < new Date();
          const isFailed = editingPost.status === 'failed';
          const showPublishNow = isOverdue || isFailed;

          return (
            <Stack gap="md">
              {isOverdue && (
                <Alert color="orange" variant="light" icon={<IconAlertCircle size={16} />}>
                  {t('queue.edit.overdue', 'This post is overdue. Publish it now or pick a new time.')}
                </Alert>
              )}
              {isFailed && (
                <Alert color="red" variant="light" icon={<IconAlertCircle size={16} />}>
                  {t('queue.edit.failed', 'This post failed to publish.')}
                  {editingPost.failureReason ? ` ${editingPost.failureReason}` : ''}
                  {' '}
                  {t('queue.edit.failedHint', 'Retry now or pick a new time.')}
                </Alert>
              )}

              <Textarea
                label={t('queue.modals.editPost.contentLabel')}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                minRows={4}
                maxRows={10}
                autosize
              />

              <DateTimePicker
                label={t('queue.modals.editPost.scheduledTime')}
                value={editScheduledFor ? new Date(editScheduledFor) : null}
                onChange={(date) => setEditScheduledFor(date ? formatForDateTimeInput(date) : '')}
                leftSection={<IconClock size={16} />}
                popoverProps={{ withinPortal: true }}
                valueFormat="MMM D, YYYY h:mm A"
              />

              <Group justify="space-between" mt="sm">
                <Button
                  variant="subtle"
                  color="red"
                  leftSection={<IconTrash size={14} />}
                  onClick={() => {
                    setEditModalOpen(false);
                    handleDeletePost(editingPost.id);
                  }}
                  disabled={Boolean(publishingNow)}
                >
                  {t('queue.buttons.delete')}
                </Button>
                <Group gap="xs">
                  {showPublishNow && (
                    <Button
                      variant="default"
                      leftSection={<IconSend size={14} />}
                      onClick={() => handlePublishNow(editingPost, editContent)}
                      loading={publishingNow === editingPost.id}
                    >
                      {isFailed ? t('queue.posts.retryPublish', 'Retry now') : t('queue.posts.publishNow', 'Publish now')}
                    </Button>
                  )}
                  <Button onClick={handleSaveEdit} disabled={Boolean(publishingNow) || !editScheduledFor || !editContent.trim()}>
                    {showPublishNow ? t('queue.edit.reschedule', 'Reschedule') : t('queue.buttons.save')}
                  </Button>
                </Group>
              </Group>
            </Stack>
          );
        })()}
      </Modal>

      {/* Schedule generated drafts */}
      <Modal
        opened={scheduleConfigOpen}
        onClose={() => setScheduleConfigOpen(false)}
        title={t('queue.schedule.title', 'Schedule drafts')}
        size="lg"
        fullScreen={isMobile}
      >
        <Stack gap="lg">
          <MultiAccountSelector
            accounts={accountsInBrand as SelectorAccount[]}
            selectedAccountIds={selectedScheduleAccountIds}
            onSelectionChange={setSelectedScheduleAccountIds}
            disabled={schedulingLoading}
            label={t('queue.schedule.accounts', 'Post to')}
          />

          <Box>
            <Text size="sm" fw={500} mb="xs">{t('queue.schedule.days', 'Days')}</Text>
            <Chip.Group
              multiple
              value={Array.from(selectedWeekdays)}
              onChange={(values) => setSelectedWeekdays(new Set(values))}
            >
              <Group gap="xs">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                  <Chip key={day} value={day} size={isMobile ? 'md' : 'sm'}>{day}</Chip>
                ))}
              </Group>
            </Chip.Group>
          </Box>

          {scheduleMode === 'times' ? (
            <Stack gap="xs">
              <Text size="sm" fw={500}>{t('queue.schedule.dailyTimes', 'Daily posting times')}</Text>
              {scheduleTimes.map((time, idx) => (
                <Group key={idx} gap="xs" wrap="nowrap">
                  <TextInput
                    type="time"
                    className="q-time-input"
                    value={time}
                    onChange={(e) => {
                      const next = [...scheduleTimes];
                      next[idx] = e.target.value;
                      setScheduleTimes(next);
                    }}
                    aria-label={t('queue.schedule.time', 'Time')}
                  />
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    onClick={() => setScheduleTimes(scheduleTimes.filter((_, i) => i !== idx))}
                    disabled={scheduleTimes.length <= 1}
                    aria-label={t('queue.buttons.remove')}
                  >
                    <IconTrash size={16} />
                  </ActionIcon>
                </Group>
              ))}
              <Button
                variant="default"
                size="xs"
                leftSection={<IconPlus size={14} />}
                onClick={() => setScheduleTimes([...scheduleTimes, '09:00'])}
                disabled={scheduleTimes.length >= 10}
                style={{ alignSelf: 'flex-start' }}
              >
                {t('queue.buttons.addTimeSlot')}
              </Button>
              {scheduleTimes.length > postsPerDay && (
                <Text size="xs" c="dimmed">
                  {`Using ${postsPerDay} of ${scheduleTimes.length} time slots per day (rotating through slots)`}
                </Text>
              )}
            </Stack>
          ) : (
            <Stack gap="xs">
              <Text size="sm" fw={500}>{t('queue.schedule.windows', 'Posting windows')}</Text>
              <Text size="xs" c="dimmed">{t('queue.schedule.windowsHint', 'Posts get a random time inside these windows.')}</Text>
              {randomTimeRanges.map((range, index) => (
                <Group key={index} gap="xs" align="center" wrap="nowrap">
                  <TextInput
                    type="time"
                    className="q-time-input"
                    aria-label={t('queue.schedule.from', 'From')}
                    value={range.start}
                    onChange={(e) => {
                      const updated = [...randomTimeRanges];
                      updated[index] = { ...updated[index], start: e.target.value };
                      setRandomTimeRanges(updated);
                    }}
                  />
                  <Text size="sm" c="dimmed">–</Text>
                  <TextInput
                    type="time"
                    className="q-time-input"
                    aria-label={t('queue.schedule.to', 'To')}
                    value={range.end}
                    onChange={(e) => {
                      const updated = [...randomTimeRanges];
                      updated[index] = { ...updated[index], end: e.target.value };
                      setRandomTimeRanges(updated);
                    }}
                  />
                  {randomTimeRanges.length > 1 && (
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      onClick={() => setRandomTimeRanges(randomTimeRanges.filter((_, i) => i !== index))}
                      aria-label={t('queue.buttons.remove')}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  )}
                </Group>
              ))}
              {randomTimeRanges.some(r => timeToMinutes(r.end) <= timeToMinutes(r.start)) && (
                <Text size="xs" c="red">{t('queue.schedule.windowError', 'Each window must end after it starts.')}</Text>
              )}
              {randomTimeRanges.length < 4 && (
                <Button
                  variant="default"
                  size="xs"
                  leftSection={<IconPlus size={14} />}
                  onClick={() => setRandomTimeRanges([...randomTimeRanges, { start: '18:00', end: '22:00' }])}
                  style={{ alignSelf: 'flex-start' }}
                >
                  {t('queue.schedule.addWindow', 'Add window')}
                </Button>
              )}
            </Stack>
          )}

          <Box>
            <Button
              variant="subtle"
              color="gray"
              size="xs"
              leftSection={showAdvancedOptions ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
              onClick={() => setShowAdvancedOptions(!showAdvancedOptions)}
            >
              {t('queue.buttons.moreOptions')}
            </Button>

            <Collapse in={showAdvancedOptions}>
              <Stack gap="md" mt="sm">
                <NumberInput
                  label={t('queue.schedule.perDay', 'Max posts per day')}
                  value={postsPerDay}
                  onChange={(v: string | number) => setPostsPerDay(Number(v) || 1)}
                  min={1}
                  max={10}
                  hideControls={isMobile}
                />
                <Box>
                  <Text size="sm" fw={500} mb={4}>{t('queue.schedule.timing', 'Timing')}</Text>
                  <SegmentedControl
                    fullWidth
                    value={scheduleMode}
                    onChange={(value: string) => setScheduleMode(value as ScheduleMode)}
                    data={[
                      { label: t('queue.schedule.fixedTimes', 'Fixed times'), value: 'times' },
                      { label: t('queue.schedule.random', 'Random'), value: 'random' },
                    ]}
                  />
                </Box>
                <Checkbox
                  checked={onlyUnoccupiedDays}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setOnlyUnoccupiedDays(checked);
                    if (checked) {
                      setAvoidConflicts(false);
                    }
                  }}
                  label={t('queue.schedule.skipBusyDays', 'Skip days that already have posts')}
                  description={t('queue.schedule.skipBusyDaysHint', 'Spreads posts out evenly')}
                />
                <Checkbox
                  checked={useCustomStartDate}
                  onChange={(event) => setUseCustomStartDate(event.currentTarget.checked)}
                  label={t('queue.schedule.startDate', 'Start from a specific date')}
                />
                {useCustomStartDate && (
                  <DateInput
                    label={t('queue.schedule.startDateLabel', 'Start date')}
                    value={customStartDate ? new Date(customStartDate) : null}
                    onChange={(date) => {
                      if (date) {
                        setCustomStartDate(date.toISOString().split('T')[0]);
                      }
                    }}
                    minDate={new Date(new Date().setHours(0, 0, 0, 0))}
                    leftSection={<IconCalendar size={16} />}
                  />
                )}
                {!onlyUnoccupiedDays && (
                  <>
                    <Checkbox
                      checked={avoidConflicts}
                      onChange={(event) => setAvoidConflicts(event.currentTarget.checked)}
                      label={t('queue.schedule.spacing', 'Keep a minimum gap between posts')}
                    />
                    {avoidConflicts && (
                      <NumberInput
                        label={t('queue.schedule.spacingMinutes', 'Minimum gap (minutes)')}
                        value={conflictBuffer}
                        onChange={setConflictBuffer}
                        min={15}
                        max={720}
                        step={15}
                        hideControls={isMobile}
                      />
                    )}
                    <Checkbox
                      checked={allowDoublePosting}
                      onChange={(event) => setAllowDoublePosting(event.currentTarget.checked)}
                      label={t('queue.schedule.sameDay', 'Allow several posts on the same day')}
                    />
                  </>
                )}
              </Stack>
            </Collapse>
          </Box>

          <Group justify="flex-end" className="q-schedule-footer">
            {!isMobile && (
              <Button variant="subtle" color="gray" onClick={() => setScheduleConfigOpen(false)}>
                {t('queue.buttons.cancel')}
              </Button>
            )}
            <Button
              fullWidth={isMobile}
              size={isMobile ? 'md' : 'sm'}
              onClick={handleConfirmSchedule}
              leftSection={<IconCalendarTime size={16} />}
              disabled={(scheduleMode === 'times' && scheduleTimes.length === 0) || selectedScheduleAccountIds.size === 0}
              loading={schedulingLoading}
            >
              {selectedScheduleAccountIds.size > 1 && !isMobile
                ? t('queue.schedule.confirmAccounts', { defaultValue: 'Schedule {{count}} posts to {{accounts}} accounts', count: selectedPosts.size, accounts: selectedScheduleAccountIds.size })
                : t('queue.schedule.confirm', { defaultValue: 'Schedule {{count}} posts', count: selectedPosts.size })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <UpgradeModal
        opened={Boolean(upgradeModalLimit)}
        onClose={() => setUpgradeModalLimit(null)}
        limit={upgradeModalLimit || 'scheduledPosts'}
      />

      {/* Composer */}
      <PostCreatorModal
        opened={createPostOpen}
        onClose={() => {
          setCreatePostOpen(false);
          setSuggestedCreateTime(null);
          setDuplicateText('');
        }}
        onPostCreated={() => {
          loadData();
          setSuggestedCreateTime(null);
        }}
        suggestedTime={suggestedCreateTime || (location.state as QueueLocationState | null)?.suggestedTime}
        scheduledPosts={scheduledList}
        initialText={duplicateText}
        onOpenBulkUpload={() => {
          setCreatePostOpen(false);
          setSuggestedCreateTime(null);
          setDuplicateText('');
          setCsvUploadOpen(true);
        }}
        onOpenAIGenerate={() => {
          setCreatePostOpen(false);
          setSuggestedCreateTime(null);
          setDuplicateText('');
          openAIModal();
        }}
      />

      <CSVUploadModal
        opened={csvUploadOpen}
        onClose={() => setCsvUploadOpen(false)}
        onUploadComplete={(uploadedPosts) => {
          notifications.show({
            title: t('queue.csv.doneTitle', 'Posts imported'),
            message: t('queue.csv.doneMsg', 'Added {{count}} posts to your queue.', { count: uploadedPosts.length }),
            color: 'green',
          });
          setCsvUploadOpen(false);
          loadData();
          analyticsService.trackFeatureUsage('csv_upload', 'completed', {
            posts_count: uploadedPosts.length,
            source: 'queue',
          });
        }}
      />

      <BulkEditModal
        opened={bulkEditOpen}
        onClose={() => setBulkEditOpen(false)}
        posts={postsToEdit}
        onSave={handleBulkEditSave}
      />

      <DeleteConfirmModal
        opened={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setPostToDelete(null);
        }}
        onConfirm={confirmDeletePost}
        title="Delete scheduled post?"
        message="This post will be removed from your queue and won't be published."
        loading={deleteLoading}
      />

      <BulkRescheduleModal
        opened={bulkRescheduleModalOpen}
        onClose={() => {
          setBulkRescheduleModalOpen(false);
          setBulkReschedulePosts([]);
        }}
        selectedPosts={bulkReschedulePosts}
        onConfirm={handleConfirmBulkReschedule}
        loading={bulkRescheduleLoading}
      />
    </Container>
  );
};

export default Queue;
