import React, { useState, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Stack,
  Group,
  Text,
  Paper,
  Modal,
  Card,
  Button,
  Tooltip,
  Checkbox,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { notifications } from '@mantine/notifications';
import {
  IconCalendarEvent,
  IconEye,
  IconPlus,
  IconTrash,
  IconEdit,
  IconCalendarTime,
  IconLink,
  IconGripVertical,
} from '@tabler/icons-react';
import PostPreviewModal from './PostPreviewModal';
import PlatformMark, { findPostAvatarUrl, getPlatformName } from './PlatformMark';
import { useAccount } from '../contexts/AccountContext';
import aiAnalysisService from '../services/aiAnalysisService';
import {
  getWeekStart,
  getWeekDays,
  getMonthGrid,
  isSameDay,
  toDayKey,
  parseDayKey,
  getOpenQueueSlots,
  getPostStatus,
  QueuePostStatus,
  QueueSlotSettings,
} from '../utils/queueCalendar';
import './QueueCalendarView.css';
import { getAppLocale } from '../utils/locale';

/** A scheduled post as shown on the calendar. */
export interface CalendarPost {
  id: string;
  scheduledFor: string;
  channelType?: string;
  content?: string;
  text?: string;
  status?: string;
  crossPostGroupId?: string;
  accountId?: string;
  accountHandle?: string;
  accountName?: string;
  mediaUrls?: string[];
}

/** A planning note shown on its day. */
export interface CalendarNoteEntry {
  id?: string;
  title: string;
  date: string | Date;
}

export interface QueueCalendarViewProps {
  scheduledPosts?: CalendarPost[];
  range?: 'week' | 'month';
  /** Any date in the week or month to show */
  anchorDate?: Date;
  /** Planning notes shown on their day */
  notes?: CalendarNoteEntry[];
  /** Saved queue slots, shown as dashed open slots */
  queueSlotSettings?: QueueSlotSettings | null;
  selectedPostId?: string | null;
  /** Click on a pill */
  onSelectPost?: (post: CalendarPost) => void;
  /** Bulk selection mode */
  selectMode?: boolean;
  /** Post ids picked in bulk mode */
  selectedIds?: Set<string>;
  onToggleSelect?: (post: CalendarPost) => void;
  /** Open the editor */
  onPostClick?: (post: CalendarPost) => void;
  /** After a drag reschedule succeeds */
  onPostUpdated?: (postId: string, updates: { scheduledFor: string }) => void;
  /** Create a post at this time */
  onQuickSchedule?: (date: Date) => void;
  onDeletePost?: (post: CalendarPost) => void;
  viewAllAccounts?: boolean;
  onBulkReschedule?: (selectedPosts: CalendarPost[]) => void;
}

/** A post or an open queue slot in a week column, in time order. */
interface DayItem {
  time: Date;
  post?: CalendarPost;
  slot?: Date;
}

interface AccountCount {
  key: string;
  handle?: string;
  channelType?: string;
  count: number;
}

const MONTH_PILL_LIMIT = 3;

const formatTime = (date: Date): string => date.toLocaleTimeString(getAppLocale(), { hour: 'numeric', minute: '2-digit' });
// Short form for calendar pills: "3:29 PM" -> "3:29p", so the post text has room
const formatPillTime = (date: Date): string => formatTime(date).replace(/\s?([AaPp])\.?\s?[Mm]\.?$/, (_m: string, p: string) => p.toLowerCase());

const STATUS_BADGE_CLASS: Record<QueuePostStatus, string> = {
  failed: 'sc-badge sc-badge-danger',
  overdue: 'sc-badge sc-badge-warning',
  scheduled: 'sc-badge sc-badge-accent',
  published: 'sc-badge sc-badge-success',
};

// Default time when creating from an empty day: next hour today, 9 AM on later days
const getQuickScheduleTime = (day: Date): Date => {
  const now = new Date();
  const time = new Date(day);
  if (isSameDay(day, now) && now.getHours() >= 9) {
    time.setHours(Math.min(now.getHours() + 1, 23), 0, 0, 0);
  } else {
    time.setHours(9, 0, 0, 0);
  }
  return time;
};

const QueueCalendarView = ({
  scheduledPosts = [],
  range = 'week',
  anchorDate = new Date(),
  notes = [],
  queueSlotSettings = null,
  selectedPostId = null,
  onSelectPost,
  selectMode = false,
  selectedIds,
  onToggleSelect,
  onPostClick,
  onPostUpdated,
  onQuickSchedule,
  onDeletePost,
  viewAllAccounts = false,
  onBulkReschedule,
}: QueueCalendarViewProps): JSX.Element => {
  const { t } = useTranslation();
  const { accounts } = useAccount();
  const isMobile = useMediaQuery('(max-width: 768px)');

  const [isDragging, setIsDragging] = useState<boolean>(false);
  // Optimistic moves for smooth drag-drop (postId -> new scheduledFor ISO string)
  const [optimisticUpdates, setOptimisticUpdates] = useState<Record<string, string>>({});

  // Day details modal (multi-select + bulk reschedule)
  const [selectedPostIds, setSelectedPostIds] = useState<Set<string>>(new Set());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedDatePosts, setSelectedDatePosts] = useState<CalendarPost[]>([]);
  const [modalOpened, setModalOpened] = useState<boolean>(false);
  const [previewPost, setPreviewPost] = useState<CalendarPost | null>(null);
  const [previewOpened, setPreviewOpened] = useState<boolean>(false);

  const posts = useMemo((): CalendarPost[] => scheduledPosts.map((post) => (
    optimisticUpdates[post.id] ? { ...post, scheduledFor: optimisticUpdates[post.id] } : post
  )), [scheduledPosts, optimisticUpdates]);

  const postsByDate = useMemo((): Record<string, CalendarPost[]> => {
    const grouped: Record<string, CalendarPost[]> = {};
    posts.forEach((post) => {
      if (!post.scheduledFor) return;
      const date = new Date(post.scheduledFor);
      if (isNaN(date.getTime())) return;
      const key = date.toDateString();
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(post);
    });
    Object.values(grouped).forEach((list) => list.sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime()));
    return grouped;
  }, [posts]);

  const notesByDate = useMemo((): Record<string, CalendarNoteEntry[]> => {
    const grouped: Record<string, CalendarNoteEntry[]> = {};
    notes.forEach((note) => {
      const date = new Date(note.date);
      if (isNaN(date.getTime())) return;
      const key = date.toDateString();
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(note);
    });
    return grouped;
  }, [notes]);

  const weekDays = useMemo(() => getWeekDays(getWeekStart(anchorDate)), [anchorDate]);
  const monthCells = useMemo(() => getMonthGrid(anchorDate), [anchorDate]);

  const handleDateClick = useCallback((date: Date, postsOnDay: CalendarPost[]): void => {
    setSelectedDate(date);
    setSelectedDatePosts(postsOnDay);
    setSelectedPostIds(new Set());
    setModalOpened(true);
  }, []);

  const handlePillClick = (post: CalendarPost): void => {
    if (selectMode) {
      if (onToggleSelect) onToggleSelect(post);
    } else if (onSelectPost) {
      onSelectPost(post);
    } else if (onPostClick) {
      onPostClick(post);
    }
  };

  // Multi-select helpers (day modal)
  const togglePostSelection = useCallback((postId: string): void => {
    setSelectedPostIds((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  }, []);

  const selectAllPosts = useCallback((): void => {
    setSelectedPostIds(new Set(selectedDatePosts.map((p) => p.id)));
  }, [selectedDatePosts]);

  const clearSelection = useCallback((): void => setSelectedPostIds(new Set()), []);

  const getSelectedPosts = useCallback(
    (): CalendarPost[] => selectedDatePosts.filter((p) => selectedPostIds.has(p.id)),
    [selectedDatePosts, selectedPostIds]
  );

  const handleBulkReschedule = useCallback((): void => {
    if (onBulkReschedule && selectedPostIds.size > 0) {
      onBulkReschedule(getSelectedPosts());
    }
  }, [onBulkReschedule, selectedPostIds, getSelectedPosts]);

  // crossPostGroupId -> post ids, for "Select linked"
  const linkedPostsMap = useMemo((): Map<string, Set<string>> => {
    const map = new Map<string, Set<string>>();
    scheduledPosts.forEach((post) => {
      if (!post.crossPostGroupId) return;
      if (!map.has(post.crossPostGroupId)) map.set(post.crossPostGroupId, new Set());
      map.get(post.crossPostGroupId)?.add(post.id);
    });
    return map;
  }, [scheduledPosts]);

  const getLinkedPostIds = useCallback((): Set<string> => {
    const groupIds = new Set(getSelectedPosts().filter((p) => p.crossPostGroupId).map((p) => p.crossPostGroupId as string));
    const linkedIds = new Set<string>();
    groupIds.forEach((groupId) => {
      const ids = linkedPostsMap.get(groupId);
      if (ids) ids.forEach((id) => linkedIds.add(id));
    });
    return linkedIds;
  }, [getSelectedPosts, linkedPostsMap]);

  const selectLinkedPosts = useCallback((): void => {
    const linkedIds = getLinkedPostIds();
    if (linkedIds.size > 0) {
      setSelectedPostIds((prev) => new Set([...prev, ...linkedIds]));
    }
  }, [getLinkedPostIds]);

  const hasLinkedPostsToSelect = useMemo((): boolean => {
    if (!getSelectedPosts().some((p) => p.crossPostGroupId)) return false;
    return getLinkedPostIds().size > selectedPostIds.size;
  }, [getSelectedPosts, getLinkedPostIds, selectedPostIds]);

  // Move a post to a new time: optimistic update, then save
  const reschedulePost = useCallback(async (post: CalendarPost, newDate: Date): Promise<void> => {
    const oldDate = new Date(post.scheduledFor);
    if (isNaN(oldDate.getTime())) {
      console.error('Invalid scheduledFor date:', post.scheduledFor);
      return;
    }
    if (newDate.getTime() === oldDate.getTime()) return;

    const newScheduledFor = newDate.toISOString();
    setOptimisticUpdates((prev) => ({ ...prev, [post.id]: newScheduledFor }));
    const clearOptimistic = (): void => setOptimisticUpdates((prev) => {
      const next = { ...prev };
      delete next[post.id];
      return next;
    });

    const timeoutId = setTimeout(() => {
      notifications.show({
        title: 'Taking longer than expected',
        message: 'The reschedule is still processing...',
        color: 'yellow',
      });
    }, 10000);

    try {
      await aiAnalysisService.updateScheduledPost(post.id, { scheduledFor: newScheduledFor });
      clearTimeout(timeoutId);
      if (onPostUpdated) onPostUpdated(post.id, { scheduledFor: newScheduledFor });
      clearOptimistic();
      notifications.show({
        title: 'Post Rescheduled',
        message: `Moved to ${newDate.toLocaleDateString(getAppLocale(), { weekday: 'short', month: 'short', day: 'numeric' })} at ${formatTime(newDate)}`,
        color: 'green',
      });
    } catch (error) {
      clearTimeout(timeoutId);
      console.error('Failed to reschedule post:', error);
      clearOptimistic();
      notifications.show({
        title: 'Reschedule Failed',
        message: (error as Error).message || 'Could not reschedule the post',
        color: 'red',
      });
    }
  }, [onPostUpdated]);

  // Same time of day on another date
  const moveToDay = (post: CalendarPost, day: Date): Date => {
    const original = new Date(post.scheduledFor);
    const next = new Date(day);
    next.setHours(original.getHours(), original.getMinutes(), 0, 0);
    return next;
  };

  // Calendar grid: drop on a day keeps the post's time
  const handleCalendarDragEnd = useCallback((result: DropResult): void => {
    const { destination, draggableId } = result || ({} as Partial<DropResult>);
    if (!destination || !draggableId) return;
    const post = posts.find((p) => p.id === draggableId);
    const day = parseDayKey(destination.droppableId.replace('drop-', ''));
    if (!post || !day) return;
    reschedulePost(post, moveToDay(post, day));
  }, [posts, reschedulePost]);

  // Day modal: drop on Today / Tomorrow / Next week
  const handleModalDragEnd = useCallback((result: DropResult): void => {
    setIsDragging(false);
    const { destination, draggableId } = result || ({} as Partial<DropResult>);
    if (!destination || !draggableId || destination.droppableId === 'posts-list') return;
    const post = selectedDatePosts.find((p) => p.id === draggableId);
    if (!post) return;

    const offsets: Record<string, number> = { 'drop-today': 0, 'drop-tomorrow': 1, 'drop-next-week': 7 };
    if (!(destination.droppableId in offsets)) return;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const newDate = moveToDay(post, new Date(today.setDate(today.getDate() + offsets[destination.droppableId])));
    if (isSameDay(newDate, new Date(post.scheduledFor))) return;

    setSelectedDatePosts((prev) => prev.filter((p) => p.id !== draggableId));
    reschedulePost(post, newDate);
  }, [selectedDatePosts, reschedulePost]);

  const renderPill = (post: CalendarPost, index: number): JSX.Element => {
    const time = new Date(post.scheduledFor);
    const channelType = post.channelType || 'threads';
    const status = getPostStatus(post);
    const text = post.content || post.text || t('queue.calendar.noText', 'Media post');
    const isPicked = selectMode ? Boolean(selectedIds?.has(post.id)) : selectedPostId === post.id;
    const statusLabel = status === 'failed'
      ? t('queue.posts.failed', 'Failed')
      : status === 'overdue' ? t('queue.posts.overdue', 'Overdue') : '';

    return (
      <Draggable key={post.id} draggableId={post.id} index={index} isDragDisabled={selectMode}>
        {(dragProvided, dragSnapshot) => (
          <div
            ref={dragProvided.innerRef}
            {...dragProvided.draggableProps}
            {...dragProvided.dragHandleProps}
            className={`sc-pill sc-p-${channelType} qc-pill${dragSnapshot.isDragging ? ' is-dragging' : ''}`}
            data-status={status}
            aria-pressed={isPicked}
            aria-label={`${formatTime(time)}, ${getPlatformName(channelType)}${statusLabel ? `, ${statusLabel}` : ''}: ${text}. ${t('queue.calendar.dragHint', 'Drag to reschedule.')}`}
            onClick={(e: React.MouseEvent<HTMLDivElement>) => {
              e.stopPropagation();
              handlePillClick(post);
            }}
            onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handlePillClick(post);
              }
            }}
          >
            <PlatformMark channelType={channelType} avatarUrl={findPostAvatarUrl(accounts, post.accountHandle, channelType)} size="sm" />
            <time dateTime={post.scheduledFor}>{formatPillTime(time)}</time>
            <span>{text}</span>
          </div>
        )}
      </Draggable>
    );
  };

  const renderSlot = (slot: Date): JSX.Element => (
    <button
      key={`slot-${slot.getTime()}`}
      type="button"
      className="sc-slot"
      onClick={() => onQuickSchedule && onQuickSchedule(slot)}
    >
      <time dateTime={slot.toISOString()} style={{ fontWeight: 600 }}>{formatPillTime(slot)}</time>
      {t('queue.calendar.openSlot', 'Open slot')}
    </button>
  );

  const renderNotes = (date: Date, limit?: number): JSX.Element[] => (notesByDate[date.toDateString()] || []).slice(0, limit).map((note) => (
    <div key={note.id || note.title} className="sc-note" title={note.title}>{note.title}</div>
  ));

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const renderWeek = (): JSX.Element => (
    <div className="sc-cal">
      {weekDays.map((date) => {
        const postsOnDay = postsByDate[date.toDateString()] || [];
        const isToday = isSameDay(date, today);
        const dayLabel = date.toLocaleDateString(getAppLocale(), { weekday: 'short' }).toUpperCase();
        const content = <>{dayLabel}<b>{date.getDate()}</b></>;
        return (
          <div key={`h-${toDayKey(date)}`} className={`sc-cal-h${isToday ? ' is-today' : ''}`}>
            {postsOnDay.length > 0 ? (
              <button
                type="button"
                className="qc-head-btn"
                onClick={() => handleDateClick(date, postsOnDay)}
                aria-label={t('queue.calendar.openDay', '{{date}}, {{count}} posts. Open day', {
                  date: date.toLocaleDateString(getAppLocale(), { weekday: 'long', month: 'long', day: 'numeric' }),
                  count: postsOnDay.length,
                })}
              >
                {content}
              </button>
            ) : content}
          </div>
        );
      })}

      {weekDays.map((date) => {
        const postsOnDay = postsByDate[date.toDateString()] || [];
        const isPast = date < today;
        const openSlots = isPast ? [] : getOpenQueueSlots(date, posts, queueSlotSettings);
        // Posts and open slots in time order
        const items: DayItem[] = [
          ...postsOnDay.map((post) => ({ time: new Date(post.scheduledFor), post })),
          ...openSlots.map((slot) => ({ time: slot, slot })),
        ].sort((a, b) => a.time.getTime() - b.time.getTime());
        let postIndex = 0;

        return (
          <Droppable key={toDayKey(date)} droppableId={`drop-${toDayKey(date)}`} isDropDisabled={isPast}>
            {(provided, snapshot) => (
              <div
                ref={provided.innerRef}
                {...provided.droppableProps}
                className={`sc-cal-d qc-day${isPast ? ' is-past' : ''}${snapshot.isDraggingOver ? ' is-over' : ''}`}
                style={{ minHeight: 420 }}
              >
                {renderNotes(date)}
                {items.map((item) => (item.post ? renderPill(item.post, postIndex++) : renderSlot(item.slot as Date)))}
                {provided.placeholder}
                {!isPast && postsOnDay.length === 0 && openSlots.length === 0 && onQuickSchedule && (
                  <button
                    type="button"
                    className="sc-slot qc-slot-add"
                    onClick={() => onQuickSchedule(getQuickScheduleTime(date))}
                    aria-label={t('queue.calendar.addOn', 'Add a post on {{date}}', {
                      date: date.toLocaleDateString(getAppLocale(), { weekday: 'long', month: 'long', day: 'numeric' }),
                    })}
                  >
                    <IconPlus size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </Droppable>
        );
      })}
    </div>
  );

  const renderMonth = (): JSX.Element => (
    <div className="sc-cal qc-month">
      {getWeekDays(getWeekStart(today)).map((date) => (
        <div key={`mh-${date.getDay()}`} className="sc-cal-h">
          {date.toLocaleDateString(getAppLocale(), { weekday: 'short' }).toUpperCase()}
        </div>
      ))}
      {monthCells.map((date, index) => {
        if (!date) return <div key={`blank-${index}`} className="sc-cal-d qc-blank" aria-hidden="true" />;

        const postsOnDay = postsByDate[date.toDateString()] || [];
        const isPast = date < today;
        const isToday = isSameDay(date, today);
        const hiddenCount = postsOnDay.length - MONTH_PILL_LIMIT;
        const longDate = date.toLocaleDateString(getAppLocale(), { weekday: 'long', month: 'long', day: 'numeric' });
        const canCreate = !isPast && onQuickSchedule;

        return (
          <Droppable key={toDayKey(date)} droppableId={`drop-${toDayKey(date)}`} isDropDisabled={isPast}>
            {(provided, snapshot) => (
              <div
                ref={provided.innerRef}
                {...provided.droppableProps}
                className={`sc-cal-d qc-day${isPast ? ' is-past' : ''}${snapshot.isDraggingOver ? ' is-over' : ''}`}
              >
                <button
                  type="button"
                  className={`qc-day-num${isToday ? ' is-today' : ''}`}
                  disabled={postsOnDay.length === 0 && !canCreate}
                  onClick={() => {
                    if (postsOnDay.length > 0) handleDateClick(date, postsOnDay);
                    else if (canCreate) onQuickSchedule(getQuickScheduleTime(date));
                  }}
                  aria-label={postsOnDay.length > 0
                    ? t('queue.calendar.openDay', '{{date}}, {{count}} posts. Open day', { date: longDate, count: postsOnDay.length })
                    : t('queue.calendar.addOn', 'Add a post on {{date}}', { date: longDate })}
                >
                  {date.getDate()}
                </button>
                {renderNotes(date, 1)}
                {postsOnDay.slice(0, MONTH_PILL_LIMIT).map((post, i) => renderPill(post, i))}
                {provided.placeholder}
                {hiddenCount > 0 && (
                  <button type="button" className="sc-link qc-more" onClick={() => handleDateClick(date, postsOnDay)}>
                    {t('queue.calendar.more', '+{{count}} more', { count: hiddenCount })}
                  </button>
                )}
              </div>
            )}
          </Droppable>
        );
      })}
    </div>
  );

  const dropZoneStyle = (isOver: boolean): React.CSSProperties => ({
    backgroundColor: isOver ? 'var(--accent-soft)' : 'var(--surface-sunken)',
    border: `2px dashed ${isOver ? 'var(--accent)' : 'var(--line-control)'}`,
    textAlign: 'center',
    transition: 'all 0.2s ease',
  });

  const renderDropZone = (droppableId: string, label: string): JSX.Element => (
    <Droppable droppableId={droppableId}>
      {(provided, snapshot) => (
        <Paper ref={provided.innerRef} {...provided.droppableProps} p="sm" radius="md" style={dropZoneStyle(snapshot.isDraggingOver)}>
          <Text size="sm" fw={500}>{label}</Text>
          {provided.placeholder}
        </Paper>
      )}
    </Droppable>
  );

  return (
    <>
      <DragDropContext onDragEnd={handleCalendarDragEnd}>
        <div className="qc-scroll">
          {range === 'month' ? renderMonth() : renderWeek()}
        </div>
      </DragDropContext>

      {/* Day details modal */}
      <Modal
        opened={modalOpened}
        onClose={() => setModalOpened(false)}
        fullScreen={isMobile}
        title={
          <Group gap="sm">
            <IconCalendarEvent size={isMobile ? 18 : 20} />
            <Text fw={600} size={isMobile ? 'sm' : 'md'}>
              {selectedDate?.toLocaleDateString(getAppLocale(), {
                weekday: isMobile ? 'short' : 'long',
                month: isMobile ? 'short' : 'long',
                day: 'numeric',
                year: 'numeric',
              })}
            </Text>
            {viewAllAccounts && <span className="sc-badge sc-badge-accent sc-badge-plain">All Accounts</span>}
          </Group>
        }
        size="lg"
      >
        <DragDropContext onDragStart={() => setIsDragging(true)} onDragEnd={handleModalDragEnd}>
          <Stack gap="md">
            {isDragging && (
              <Group grow>
                {renderDropZone('drop-today', t('queue.posts.today', 'Today'))}
                {renderDropZone('drop-tomorrow', t('queue.posts.tomorrow', 'Tomorrow'))}
                {renderDropZone('drop-next-week', t('queue.posts.nextWeek', 'Next week'))}
              </Group>
            )}

            {!isDragging && selectedDatePosts.length > 0 && (
              <Paper p="xs" radius="md" style={{ border: '1px dashed var(--line-control)', background: 'transparent' }}>
                <Group gap="xs" justify="center">
                  <IconGripVertical size={14} color="var(--ink-muted)" />
                  <Text size="xs" c="dimmed">Drag posts to reschedule them quickly</Text>
                </Group>
              </Paper>
            )}

            {/* Account breakdown when viewing all accounts */}
            {viewAllAccounts && selectedDatePosts.length > 0 && (
              <Group gap="xs" wrap="wrap">
                {Object.values(selectedDatePosts.reduce((acc: Record<string, AccountCount>, post) => {
                  const key = `${post.accountHandle || 'Unknown'}-${post.channelType}`;
                  if (!acc[key]) acc[key] = { key, handle: post.accountHandle, channelType: post.channelType, count: 0 };
                  acc[key].count++;
                  return acc;
                }, {})).map((account) => (
                  <span key={account.key} className="sc-badge sc-badge-plain">
                    <PlatformMark channelType={account.channelType} avatarUrl={findPostAvatarUrl(accounts, account.handle, account.channelType)} size="sm" />
                    @{account.handle}: {account.count}
                  </span>
                ))}
              </Group>
            )}

            {/* Selection bar with bulk actions */}
            <Paper p="sm" radius="md" style={{ backgroundColor: 'var(--surface-sunken)' }}>
              <Group justify="space-between" wrap="wrap">
                <Group gap="sm">
                  <Checkbox
                    checked={selectedPostIds.size === selectedDatePosts.length && selectedDatePosts.length > 0}
                    indeterminate={selectedPostIds.size > 0 && selectedPostIds.size < selectedDatePosts.length}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => (e.currentTarget.checked ? selectAllPosts() : clearSelection())}
                    label={
                      <Text size="sm">
                        {selectedPostIds.size > 0
                          ? `${selectedPostIds.size} selected`
                          : `Select all (${selectedDatePosts.length})`}
                      </Text>
                    }
                  />
                  {selectedPostIds.size > 0 && (
                    <Button variant="subtle" color="gray" size="xs" onClick={clearSelection}>
                      Clear
                    </Button>
                  )}
                  {hasLinkedPostsToSelect && (
                    <Tooltip label="Select all posts linked to the selected ones (same content posted to multiple accounts)">
                      <Button variant="light" size="xs" leftSection={<IconLink size={14} />} onClick={selectLinkedPosts}>
                        Select Linked
                      </Button>
                    </Tooltip>
                  )}
                </Group>
                <Group gap="sm">
                  {selectedPostIds.size > 0 && onBulkReschedule && (
                    <Button size="xs" leftSection={<IconCalendarTime size={14} />} onClick={handleBulkReschedule}>
                      Reschedule {selectedPostIds.size} Post{selectedPostIds.size !== 1 ? 's' : ''}
                    </Button>
                  )}
                  {onQuickSchedule && (
                    <Button
                      size="xs"
                      variant="light"
                      leftSection={<IconPlus size={14} />}
                      onClick={() => {
                        setModalOpened(false);
                        // The day modal only opens with a date picked
                        onQuickSchedule(getQuickScheduleTime(selectedDate as Date));
                      }}
                    >
                      Add Post
                    </Button>
                  )}
                </Group>
              </Group>
            </Paper>

            <Text size="sm" c="dimmed">
              {selectedDatePosts.length} post{selectedDatePosts.length !== 1 ? 's' : ''} scheduled
              {viewAllAccounts && ` across ${new Set(selectedDatePosts.map((p) => p.accountId)).size} account(s)`}
            </Text>

            <Droppable droppableId="posts-list">
              {(provided) => (
                <Stack gap="sm" ref={provided.innerRef} {...provided.droppableProps}>
                  {[...selectedDatePosts]
                    .sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime())
                    .map((post, index) => {
                      const isSelected = selectedPostIds.has(post.id);
                      const status = getPostStatus(post);
                      return (
                        <Draggable key={post.id} draggableId={post.id} index={index}>
                          {(draggableProvided, draggableSnapshot) => (
                            <Card
                              ref={draggableProvided.innerRef}
                              {...draggableProvided.draggableProps}
                              role="listitem"
                              aria-label={`Post scheduled for ${formatTime(new Date(post.scheduledFor))}. Drag to reschedule.`}
                              padding="md"
                              radius="lg"
                              style={{
                                ...draggableProvided.draggableProps.style,
                                backgroundColor: isSelected || draggableSnapshot.isDragging ? 'var(--accent-soft)' : 'var(--surface)',
                                border: isSelected || draggableSnapshot.isDragging ? '2px solid var(--accent)' : '1px solid var(--line)',
                                boxShadow: draggableSnapshot.isDragging ? 'var(--shadow-md)' : 'none',
                                cursor: 'grab',
                              }}
                              onClick={() => !draggableSnapshot.isDragging && togglePostSelection(post.id)}
                            >
                              <Stack gap="sm">
                                <Group justify="space-between" wrap="wrap" gap="xs">
                                  <Group gap="sm">
                                    <div {...draggableProvided.dragHandleProps} style={{ cursor: 'grab', display: 'flex', alignItems: 'center' }}>
                                      <IconGripVertical size={16} color="var(--ink-muted)" />
                                    </div>
                                    <Checkbox
                                      checked={isSelected}
                                      onChange={() => togglePostSelection(post.id)}
                                      onClick={(e: React.MouseEvent) => e.stopPropagation()}
                                      aria-label={`Select post at ${formatTime(new Date(post.scheduledFor))}`}
                                    />
                                    <span className="sc-qtime">{formatTime(new Date(post.scheduledFor))}</span>
                                    <span className="sc-badge sc-badge-plain">
                                      <PlatformMark channelType={post.channelType} avatarUrl={findPostAvatarUrl(accounts, post.accountHandle, post.channelType)} size="sm" />
                                      {post.accountHandle ? `@${post.accountHandle}` : getPlatformName(post.channelType)}
                                    </span>
                                    {post.crossPostGroupId && (
                                      <Tooltip label="This post is linked to the same content on other accounts. Use 'Select Linked' to select all.">
                                        <span className="sc-badge sc-badge-plain"><IconLink size={12} />Linked</span>
                                      </Tooltip>
                                    )}
                                  </Group>
                                  <span className={STATUS_BADGE_CLASS[status]}>{post.status || 'scheduled'}</span>
                                </Group>

                                <Text size="sm" lineClamp={3} style={{ whiteSpace: 'pre-wrap' }}>
                                  {post.content}
                                </Text>

                                {post.mediaUrls && post.mediaUrls.length > 0 && (
                                  <span className="sc-badge sc-badge-plain" style={{ alignSelf: 'flex-start' }}>
                                    {post.mediaUrls.length} media file{post.mediaUrls.length !== 1 ? 's' : ''}
                                  </span>
                                )}

                                <Group gap="xs" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                                  <Button
                                    size="xs"
                                    variant="light"
                                    leftSection={<IconEye size={14} />}
                                    onClick={() => {
                                      setPreviewPost(post);
                                      setPreviewOpened(true);
                                    }}
                                  >
                                    Preview
                                  </Button>
                                  <Button
                                    size="xs"
                                    variant="subtle"
                                    leftSection={<IconEdit size={14} />}
                                    onClick={() => {
                                      if (onPostClick) onPostClick(post);
                                      setModalOpened(false);
                                    }}
                                  >
                                    Edit
                                  </Button>
                                  {onDeletePost && post.status !== 'published' && (
                                    <Button
                                      size="xs"
                                      variant="subtle"
                                      color="red"
                                      leftSection={<IconTrash size={14} />}
                                      onClick={() => onDeletePost(post)}
                                    >
                                      Delete
                                    </Button>
                                  )}
                                </Group>
                              </Stack>
                            </Card>
                          )}
                        </Draggable>
                      );
                    })}
                  {provided.placeholder}
                </Stack>
              )}
            </Droppable>
          </Stack>
        </DragDropContext>
      </Modal>

      {previewPost && (
        <PostPreviewModal
          opened={previewOpened}
          onClose={() => {
            setPreviewOpened(false);
            setPreviewPost(null);
          }}
          postData={{
            text: previewPost.content,
            images: previewPost.mediaUrls || [],
          }}
          accountInfo={{
            handle: previewPost.accountHandle || 'username',
            displayName: previewPost.accountName || 'User',
          }}
        />
      )}
    </>
  );
};

export default QueueCalendarView;
