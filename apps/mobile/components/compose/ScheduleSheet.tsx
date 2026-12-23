import * as React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid, DateTimePickerEvent } from '@react-native-community/datetimepicker';

import { BottomSheet, BottomSheetRef } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';
import { useThemeColors } from '../../hooks/useThemeColors';
import { apiService } from '../../services/api';
import { logger } from '../../services/logger';
import { BestTimeSlot } from '../../types';
import { SheetBody, SheetSnap } from './SheetBody';
import {
  MIN_LEAD_MINUTES,
  formatRelative,
  formatScheduleChip,
  getDefaultPickerDate,
  getTimePresets,
  isFutureEnough,
  isSameMinute,
} from './composeLogic';

type SheetOpenPoint = 0.25 | 0.5 | 0.9;
type BestTimesState =
  | { status: 'loading' }
  | { status: 'ready'; slots: BestTimeSlot[] }
  | { status: 'unavailable' };

interface ScheduleSheetProps {
  accountId: string | null;
  platform: string;
  /** Currently selected time; null = post now */
  scheduledFor: Date | null;
  /** False when editing a scheduled post (publishing immediately is not supported there) */
  allowNow: boolean;
  maxHeight: number;
  onSelect: (date: Date | null) => void;
  onClose?: () => void;
}

interface OptionChipProps {
  label: string;
  sublabel?: string;
  badge?: string;
  selected: boolean;
  onPress: () => void;
}

function OptionChip({ label, sublabel, badge, selected, onPress }: OptionChipProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}${sublabel ? `, ${sublabel}` : ''}${badge ? `, ${badge}` : ''}`}
      accessibilityState={{ selected }}
      className={`min-h-[44px] justify-center rounded-control px-4 py-2 ${
        selected ? 'bg-primary' : 'bg-muted'
      }`}
    >
      <View className="flex-row items-center gap-2">
        <Text variant="subheadline" className={`font-semibold ${selected ? 'text-primary-foreground' : 'text-foreground'}`}>
          {label}
        </Text>
        {badge && (
          <View className={`rounded-full px-1.5 py-0.5 ${selected ? 'bg-white/25' : 'bg-primary/15'}`}>
            <Text variant="caption2" className={`font-bold ${selected ? 'text-primary-foreground' : 'text-primary'}`}>
              {badge}
            </Text>
          </View>
        )}
      </View>
      {sublabel && (
        <Text variant="caption2" className={selected ? 'text-primary-foreground/80' : 'text-muted-foreground'}>
          {sublabel}
        </Text>
      )}
    </Pressable>
  );
}

/** "When to post": now, best times, real-clock presets and a custom date/time picker. */
export const ScheduleSheet = React.forwardRef<BottomSheetRef, ScheduleSheetProps>(function ScheduleSheet(
  { accountId, platform, scheduledFor, allowNow, maxHeight, onSelect, onClose },
  ref
) {
  const colors = useThemeColors();
  const innerRef = React.useRef<BottomSheetRef>(null);
  const [snap, setSnap] = React.useState<SheetSnap>(0.5);
  const [best, setBest] = React.useState<BestTimesState>({ status: 'loading' });
  const [showPicker, setShowPicker] = React.useState<boolean>(false);
  const [pickerDate, setPickerDate] = React.useState<Date>(() => scheduledFor ?? getDefaultPickerDate());
  const [pickerError, setPickerError] = React.useState<string | null>(null);

  React.useImperativeHandle(
    ref,
    () => ({
      open: (point?: SheetOpenPoint) => {
        setShowPicker(false);
        setPickerError(null);
        setSnap(0.5);
        setPickerDate(scheduledFor && isFutureEnough(scheduledFor) ? scheduledFor : getDefaultPickerDate());
        innerRef.current?.open(point ?? 0.5);
      },
      close: () => innerRef.current?.close(),
      snapTo: (point: SheetOpenPoint) => innerRef.current?.snapTo(point),
    }),
    [scheduledFor]
  );

  React.useEffect(() => {
    if (!accountId) {
      setBest({ status: 'unavailable' });
      return;
    }
    let cancelled = false;
    setBest({ status: 'loading' });
    apiService
      .getBestTimes(accountId, { topN: 5, platform })
      .then((result) => {
        if (cancelled) return;
        const now = new Date();
        const slots: BestTimeSlot[] = [...result.slots]
          .filter((slot) => result.dataQuality !== 'insufficient' && isFutureEnough(slot.nextOccurrence, now))
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);
        setBest(slots.length > 0 ? { status: 'ready', slots } : { status: 'unavailable' });
      })
      .catch((error: unknown) => {
        logger.error('ScheduleSheet', 'Failed to load best times:', error);
        if (!cancelled) setBest({ status: 'unavailable' });
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, platform]);

  const choose = (date: Date | null): void => {
    onSelect(date);
    innerRef.current?.close();
  };

  const confirmPicked = (date: Date): void => {
    if (!isFutureEnough(date)) {
      setPickerError(`Pick a time at least ${MIN_LEAD_MINUTES} minutes from now.`);
      return;
    }
    setPickerError(null);
    choose(date);
  };

  const openAndroidPicker = (): void => {
    const minimumDate = new Date();
    DateTimePickerAndroid.open({
      value: pickerDate,
      mode: 'date',
      minimumDate,
      onChange: (event: DateTimePickerEvent, date?: Date) => {
        if (event.type !== 'set' || !date) return;
        DateTimePickerAndroid.open({
          value: date,
          mode: 'time',
          onChange: (timeEvent: DateTimePickerEvent, time?: Date) => {
            if (timeEvent.type !== 'set' || !time) return;
            const combined = new Date(date);
            combined.setHours(time.getHours(), time.getMinutes(), 0, 0);
            setPickerDate(combined);
            confirmPicked(combined);
          },
        });
      },
    });
  };

  const handlePickDateTime = (): void => {
    if (Platform.OS === 'android') {
      openAndroidPicker();
      return;
    }
    setShowPicker(true);
    setSnap(0.9);
    innerRef.current?.snapTo(0.9);
  };

  const presets = getTimePresets();
  const now = new Date();

  return (
    <BottomSheet ref={innerRef} snapPoints={[snap]} defaultSnapPoint={snap} onClose={onClose} keyboardAware={false}>
      <SheetBody snap={snap} maxHeight={maxHeight}>
        <Text variant="headline" className="mb-3">
          When to post
        </Text>

        {allowNow && (
          <Pressable
            onPress={() => choose(null)}
            accessibilityRole="button"
            accessibilityLabel="Post now"
            accessibilityState={{ selected: scheduledFor === null }}
            className={`mb-4 min-h-[48px] flex-row items-center gap-3 rounded-control px-4 ${
              scheduledFor === null ? 'bg-primary/15' : 'bg-muted'
            }`}
          >
            <Ionicons name="flash" size={20} color={colors.primary} />
            <Text variant="body" className="flex-1 font-medium">
              Post now
            </Text>
            {scheduledFor === null && <Ionicons name="checkmark-circle" size={20} color={colors.primary} />}
          </Pressable>
        )}

        <Text variant="overline" className="mb-2">
          Best times for you
        </Text>
        {best.status === 'loading' && (
          <Text variant="footnote" className="mb-4 text-muted-foreground">
            Finding your best times...
          </Text>
        )}
        {best.status === 'ready' && (
          <View className="mb-4 flex-row flex-wrap gap-2">
            {best.slots.map((slot, index) => (
              <OptionChip
                key={`${slot.dayOfWeek}-${slot.hour}`}
                label={slot.label}
                sublabel={formatRelative(slot.nextOccurrence, now)}
                badge={index === 0 ? 'Best' : undefined}
                selected={isSameMinute(scheduledFor, slot.nextOccurrence)}
                onPress={() => choose(slot.nextOccurrence)}
              />
            ))}
          </View>
        )}
        {best.status === 'unavailable' && (
          <Text variant="footnote" className="mb-4 text-muted-foreground">
            Personalized times show up once you have a few published posts.
          </Text>
        )}

        <Text variant="overline" className="mb-2">
          Quick picks
        </Text>
        <View className="mb-4 flex-row flex-wrap gap-2">
          {presets.map((preset) => (
            <OptionChip
              key={preset.id}
              label={preset.label}
              selected={isSameMinute(scheduledFor, preset.date)}
              onPress={() => choose(preset.date)}
            />
          ))}
        </View>

        {!showPicker && (
          <Pressable
            onPress={handlePickDateTime}
            accessibilityRole="button"
            accessibilityLabel="Pick date and time"
            className="min-h-[48px] flex-row items-center gap-3 rounded-control bg-muted px-4"
          >
            <Ionicons name="calendar-outline" size={20} color={colors.primary} />
            <Text variant="body" className="flex-1 font-medium">
              Pick date & time
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
          </Pressable>
        )}

        {showPicker && Platform.OS === 'ios' && (
          <View className="rounded-control bg-muted p-2">
            <DateTimePicker
              value={pickerDate}
              mode="datetime"
              display="spinner"
              minimumDate={new Date()}
              themeVariant={colors.isDark ? 'dark' : 'light'}
              onChange={(_event: DateTimePickerEvent, date?: Date) => {
                if (date) {
                  setPickerDate(date);
                  setPickerError(null);
                }
              }}
            />
            <Text variant="footnote" className="mb-2 text-center text-muted-foreground">
              {formatScheduleChip(pickerDate)}
            </Text>
            {pickerError && (
              <Text variant="footnote" className="mb-2 text-center text-destructive-text">
                {pickerError}
              </Text>
            )}
            <Button variant="filled" onPress={() => confirmPicked(pickerDate)} accessibilityLabel="Set this time">
              Set time
            </Button>
          </View>
        )}
      </SheetBody>
    </BottomSheet>
  );
});
