/**
 * CalendarGrid
 * Month grid (or a one-week strip when collapsed). Each day shows one dot per platform,
 * filled when something is scheduled and hollow when it was only published, plus a count
 * when more than one post falls on that day.
 */

import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { format, isSameDay, isSameMonth, isToday } from 'date-fns';

import { Text } from '../ui/Text';
import { PLATFORM_COLORS, toPlatformKey } from '../ui/PlatformIcon';
import { useThemeColors } from '../../hooks/useThemeColors';
import { DaySummary, dayKey, getMonthGridDays, getWeekDays } from './calendarUtils';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MAX_DOTS = 3;

interface CalendarGridProps {
  month: Date;
  selectedDate: Date;
  dayMap: Record<string, DaySummary>;
  collapsed: boolean;
  onSelectDate: (date: Date) => void;
}

export function CalendarGrid({
  month,
  selectedDate,
  dayMap,
  collapsed,
  onSelectDate,
}: CalendarGridProps): React.ReactElement {
  const days = useMemo(
    () => (collapsed ? getWeekDays(selectedDate) : getMonthGridDays(month)),
    [collapsed, selectedDate, month]
  );

  return (
    <View className="px-3">
      <View className="flex-row">
        {WEEKDAYS.map((label, i) => (
          <View key={i} className="flex-1 items-center py-1">
            <Text variant="caption2" accessibilityElementsHidden importantForAccessibility="no">
              {label}
            </Text>
          </View>
        ))}
      </View>
      <View className="flex-row flex-wrap">
        {days.map((day) => (
          <DayCell
            key={dayKey(day)}
            day={day}
            summary={dayMap[dayKey(day)]}
            isSelected={isSameDay(day, selectedDate)}
            isOutside={!collapsed && !isSameMonth(day, month)}
            onPress={onSelectDate}
          />
        ))}
      </View>
    </View>
  );
}

interface DayCellProps {
  day: Date;
  summary?: DaySummary;
  isSelected: boolean;
  isOutside: boolean;
  onPress: (date: Date) => void;
}

const DayCell = React.memo(function DayCell({ day, summary, isSelected, isOutside, onPress }: DayCellProps) {
  const colors = useThemeColors();
  const total = summary?.entries.length ?? 0;
  const today = isToday(day);
  const dots = summary?.platforms.slice(0, MAX_DOTS) ?? [];

  const label = `${format(day, 'EEEE, MMMM d')}${total > 0 ? `, ${total} ${total === 1 ? 'post' : 'posts'}` : ''}`;

  return (
    <Pressable
      onPress={() => onPress(day)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: isSelected }}
      style={{ width: `${100 / 7}%`, minHeight: 52 }}
      className="items-center py-1"
    >
      <View
        className="h-8 w-8 items-center justify-center rounded-full"
        style={{
          backgroundColor: isSelected ? colors.primary : 'transparent',
          borderWidth: today && !isSelected ? 1.5 : 0,
          borderColor: colors.primary,
        }}
      >
        <Text
          variant="callout"
          style={{
            color: isSelected ? colors.primaryForeground : today ? colors.primary : colors.foreground,
            opacity: isOutside ? 0.35 : 1,
            fontVariant: ['tabular-nums'],
          }}
        >
          {day.getDate()}
        </Text>
      </View>
      <View className="mt-1 h-2 flex-row items-center gap-0.5">
        {dots.map((p) => {
          const color = PLATFORM_COLORS[toPlatformKey(p.platform)][colors.scheme];
          return (
            <View
              key={p.platform}
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: p.hasScheduled ? color : 'transparent',
                borderWidth: 1.25,
                borderColor: color,
                opacity: p.hasScheduled ? 1 : 0.7,
              }}
            />
          );
        })}
        {total > 1 && (
          <Text variant="caption2" style={{ fontSize: 9, lineHeight: 10 }}>
            {total}
          </Text>
        )}
      </View>
    </Pressable>
  );
});
