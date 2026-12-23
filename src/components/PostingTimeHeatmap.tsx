import React, { useMemo } from 'react';
import {
  Title,
  Text,
  Group,
  Stack,
  Box,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';

/** A published post with the engagement counts the heatmap averages. */
export interface HeatmapPost {
  publishedAt?: string | number | Date | null;
  metrics?: {
    likes?: number;
    replies?: number;
    reposts?: number;
  };
}

/** One weekday/hour slot of the grid. */
export interface HeatmapCell {
  day: string;
  hour: number;
  label: string;
  posts: HeatmapPost[];
  totalEngagement: number;
  avgEngagement: number;
  normalizedScore: number;
}

/** The slot passed to onTimeSelect, with a Monday-first day index. */
export interface HeatmapSelection extends HeatmapCell {
  dayIndex: number;
}

export interface PostingTimeHeatmapProps {
  posts?: HeatmapPost[] | null;
  onTimeSelect?: (selection: HeatmapSelection) => void;
  selectedTime?: { day: string; hour: number } | null;
  minPostsRequired?: number;
  showLegend?: boolean;
  compact?: boolean;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOURS: number[] = Array.from({ length: 24 }, (_, i) => i);
const TOP_SLOT_COUNT = 3;
const MIN_POSTS_PER_TOP_SLOT = 2;
// Heat scale tokens from theme/sidecar.css (light and dark aware); level 0 means no posts
const HEAT_LEVELS = ['var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];

const getEngagements = (post: HeatmapPost): number =>
  (post.metrics?.likes || 0) + (post.metrics?.replies || 0) + (post.metrics?.reposts || 0);

export const formatHour = (hour: number): string => {
  if (hour === 0) return '12 AM';
  if (hour === 12) return '12 PM';
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
};

const cellColor = (score: number, postCount: number): string => {
  if (postCount === 0) return 'var(--heat-0)';
  const level = Math.min(HEAT_LEVELS.length - 1, Math.floor((score / 100) * HEAT_LEVELS.length));
  return HEAT_LEVELS[level];
};

/**
 * PostingTimeHeatmap - average engagement per post by weekday and hour (local time).
 * Lists the best slots on top; the 7x24 grid scrolls horizontally on small screens.
 */
const PostingTimeHeatmap = ({
  posts = [],
  onTimeSelect,
  selectedTime = null,
  minPostsRequired = 10,
  showLegend = true,
  compact = false,
}: PostingTimeHeatmapProps): JSX.Element => {
  const { t } = useTranslation();

  const { grid, topSlots } = useMemo((): { grid: Record<string, HeatmapCell[]>; topSlots: HeatmapCell[] } => {
    const cells: Record<string, HeatmapCell[]> = {};
    DAYS.forEach((day) => {
      cells[day] = HOURS.map((hour) => ({
        day,
        hour,
        label: formatHour(hour),
        posts: [],
        totalEngagement: 0,
        avgEngagement: 0,
        normalizedScore: 0,
      }));
    });

    (posts || []).forEach((post) => {
      if (!post.publishedAt) return;
      const date = new Date(post.publishedAt);
      const day = DAYS[(date.getDay() + 6) % 7]; // Monday first
      const cell = cells[day][date.getHours()];
      cell.posts.push(post);
      cell.totalEngagement += getEngagements(post);
    });

    const allCells = DAYS.flatMap((day) => cells[day]);
    allCells.forEach((cell) => {
      cell.avgEngagement = cell.posts.length > 0 ? cell.totalEngagement / cell.posts.length : 0;
    });
    const maxAvg = Math.max(0, ...allCells.map((c) => c.avgEngagement));
    allCells.forEach((cell) => {
      cell.normalizedScore = maxAvg > 0 ? (cell.avgEngagement / maxAvg) * 100 : 0;
    });

    const best = allCells
      .filter((c) => c.posts.length >= MIN_POSTS_PER_TOP_SLOT && c.avgEngagement > 0)
      .sort((a, b) => b.avgEngagement - a.avgEngagement)
      .slice(0, TOP_SLOT_COUNT);

    return { grid: cells, topSlots: best };
  }, [posts]);

  const postCount = posts?.length || 0;
  const handleSelect = (cell: HeatmapCell): void => {
    if (cell.posts.length > 0 && onTimeSelect) {
      onTimeSelect({ ...cell, dayIndex: DAYS.indexOf(cell.day) });
    }
  };

  const header = !compact && (
    <div>
      <Title order={2} fz={16} lh="24px" fw={600}>{t('analytics.bestTimes.title', 'Best times to post')}</Title>
      <Text size="xs" c="dimmed">
        {t('analytics.bestTimes.description', 'Average engagements per post by day and hour, from {{count}} posts (your time zone).', { count: postCount })}
      </Text>
    </div>
  );

  if (postCount < minPostsRequired) {
    return (
      <section className="sc-card" style={{ padding: 20 }}>
        <Stack gap="xs">
          {header}
          <Text size="sm" c="dimmed">
            {t('analytics.bestTimes.notEnough', 'Publish at least {{min}} posts to see your best times. You have {{count}} so far.', { min: minPostsRequired, count: postCount })}
          </Text>
        </Stack>
      </section>
    );
  }

  const cellSize = compact ? 14 : 18;
  const cellGap = 3;
  const labelWidth = 36;

  return (
    <section className="sc-card" style={{ padding: 20 }}>
      <Stack gap="md">
        {header}

        {topSlots.length > 0 && (
          <Group gap="sm" wrap="wrap">
            {topSlots.map((slot, index) => (
              <UnstyledButton
                key={`${slot.day}-${slot.hour}`}
                onClick={() => handleSelect(slot)}
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--mantine-radius-md)',
                  padding: '8px 12px',
                }}
              >
                <Text size="sm" fw={600}>{index + 1}. {slot.day} {slot.label}</Text>
                <Text size="xs" c="dimmed">
                  {t('analytics.bestTimes.slotDetail', '{{avg}} avg engagements · {{count}} posts', {
                    avg: Math.round(slot.avgEngagement),
                    count: slot.posts.length,
                  })}
                </Text>
              </UnstyledButton>
            ))}
          </Group>
        )}

        <Box style={{ overflowX: 'auto' }}>
          <Box style={{ minWidth: labelWidth + 24 * (cellSize + cellGap) }}>
            {/* Hour labels every 3 hours */}
            <Group gap={cellGap} wrap="nowrap" ml={labelWidth} mb={4}>
              {HOURS.map((hour) => (
                <Text key={hour} size="10px" c="dimmed" style={{ width: cellSize, flexShrink: 0, overflow: 'visible', whiteSpace: 'nowrap' }}>
                  {hour % 3 === 0 ? formatHour(hour).replace(' ', '').toLowerCase() : ''}
                </Text>
              ))}
            </Group>

            {DAYS.map((day) => (
              <Group key={day} gap={cellGap} wrap="nowrap" mb={cellGap}>
                <Text size="xs" c="dimmed" style={{ width: labelWidth - cellGap, flexShrink: 0 }}>{day}</Text>
                {grid[day].map((cell) => {
                  const isSelected = selectedTime && selectedTime.day === day && selectedTime.hour === cell.hour;
                  const hasPosts = cell.posts.length > 0;
                  return (
                    <Tooltip
                      key={cell.hour}
                      disabled={!hasPosts}
                      withArrow
                      label={`${day} ${cell.label} · ${cell.posts.length} ${cell.posts.length === 1 ? 'post' : 'posts'} · ${Math.round(cell.avgEngagement)} avg engagements`}
                    >
                      <Box
                        onClick={() => handleSelect(cell)}
                        style={{
                          width: cellSize,
                          height: cellSize,
                          flexShrink: 0,
                          borderRadius: 3,
                          backgroundColor: cellColor(cell.normalizedScore, cell.posts.length),
                          cursor: hasPosts && onTimeSelect ? 'pointer' : 'default',
                          outline: isSelected ? '2px solid var(--accent)' : 'none',
                        }}
                      />
                    </Tooltip>
                  );
                })}
              </Group>
            ))}
          </Box>
        </Box>

        {showLegend && (
          <Group gap={6}>
            <Text size="xs" c="dimmed">{t('analytics.bestTimes.less', 'Lower')}</Text>
            {HEAT_LEVELS.map((color) => (
              <Box key={color} style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: color }} />
            ))}
            <Text size="xs" c="dimmed">{t('analytics.bestTimes.more', 'Higher')}</Text>
          </Group>
        )}
      </Stack>
    </section>
  );
};

export default PostingTimeHeatmap;
