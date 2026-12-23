import React from 'react';
import { Button, Menu } from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { IconCalendarTime, IconCheck, IconChevronDown } from '@tabler/icons-react';
import type { Dispatch, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import { getNextQueueSlot } from '../../utils/queueSlots';
import type { QueuePost } from '../../utils/queueCalendar';
import type { ScheduleMode } from '../../hooks/usePostPublishing';
import { getAppLocale } from '../../utils/locale';

// Used when the user hasn't configured custom queue slots
const DEFAULT_QUEUE_HOURS = [9, 12, 17];
const QUEUE_LOOKAHEAD_DAYS = 14;

/**
 * Next free default queue slot (9:00, 12:00 or 17:00) that isn't already taken.
 */
export function getDefaultQueueSlot(existingPosts: QueuePost[] = [], now: Date = new Date()): Date | null {
  const taken = new Set(
    existingPosts
      .filter(p => p.scheduledFor && p.status !== 'published')
      .map(p => {
        const d = new Date(p.scheduledFor as string | number | Date);
        d.setSeconds(0, 0);
        return d.getTime();
      })
  );

  for (let dayOffset = 0; dayOffset < QUEUE_LOOKAHEAD_DAYS; dayOffset++) {
    for (const hour of DEFAULT_QUEUE_HOURS) {
      const slot = new Date(now);
      slot.setDate(slot.getDate() + dayOffset);
      slot.setHours(hour, 0, 0, 0);
      if (slot > now && !taken.has(slot.getTime())) {
        return slot;
      }
    }
  }
  return null;
}

export function getQueueSlot(existingPosts: QueuePost[] = []): Date | null {
  return getNextQueueSlot(existingPosts) || getDefaultQueueSlot(existingPosts);
}

const formatSlot = (date: Date): string => date.toLocaleString(getAppLocale(), {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/**
 * Switch between 'now', 'queue' and 'scheduled', picking a matching time.
 */
interface ScheduleModeSetters {
  setScheduleMode: Dispatch<SetStateAction<ScheduleMode>>;
  setScheduledFor: Dispatch<SetStateAction<Date | null>>;
  existingPosts?: QueuePost[];
}

export interface ScheduleSelectorProps {
  scheduleMode: ScheduleMode;
  scheduledFor: Date | null;
  setScheduledFor: Dispatch<SetStateAction<Date | null>>;
  t: TFunction;
}

export interface PublishSplitButtonProps extends ScheduleModeSetters {
  scheduleMode: ScheduleMode;
  label: string;
  onPublish: () => void;
  saving: boolean;
  disabled: boolean;
  t: TFunction;
}

export function changeScheduleMode(mode: ScheduleMode, { setScheduleMode, setScheduledFor, existingPosts = [] }: ScheduleModeSetters): void {
  setScheduleMode(mode);
  if (mode === 'now') {
    setScheduledFor(null);
  } else if (mode === 'queue') {
    setScheduledFor(getQueueSlot(existingPosts));
  }
}

/**
 * Footer hint for the current mode; a date/time picker when scheduling.
 */
export function ScheduleSelector({ scheduleMode, scheduledFor, setScheduledFor, t }: ScheduleSelectorProps): JSX.Element {
  if (scheduleMode === 'scheduled') {
    return (
      <DateTimePicker
        aria-label={t('postCreator.scheduleFor', { defaultValue: 'Schedule for' })}
        placeholder={t('postCreator.pickDateTime', { defaultValue: 'Pick date and time' })}
        value={scheduledFor}
        onChange={setScheduledFor}
        minDate={new Date(new Date().setHours(0, 0, 0, 0))}
        leftSection={<IconCalendarTime size={16} />}
        valueFormat="MMM D, YYYY h:mm A"
        popoverProps={{ withinPortal: true }}
        size="sm"
        className="pc-datetime"
      />
    );
  }

  if (scheduleMode === 'queue') {
    return (
      <span className={scheduledFor ? 'pc-hint' : 'pc-hint pc-hint-danger'}>
        {scheduledFor
          ? t('postCreator.nextQueueSlot', { defaultValue: 'Next open slot: {{time}}', time: formatSlot(scheduledFor) })
          : t('postCreator.noQueueSlots', { defaultValue: 'No queue slots available' })}
      </span>
    );
  }

  return (
    <span className="pc-hint">
      {t('postCreator.nowHint', { defaultValue: 'Goes out within 2 minutes.' })}
    </span>
  );
}

/**
 * Split primary button: the main action for the current mode, plus a menu to switch modes.
 */
export function PublishSplitButton({
  scheduleMode,
  setScheduleMode,
  setScheduledFor,
  existingPosts = [],
  label,
  onPublish,
  saving,
  disabled,
  t,
}: PublishSplitButtonProps): JSX.Element {
  const modes: { value: ScheduleMode; label: string }[] = [
    { value: 'now', label: t('postCreator.now', { defaultValue: 'Post now' }) },
    { value: 'queue', label: t('postCreator.queue', { defaultValue: 'Add to queue' }) },
    { value: 'scheduled', label: t('postCreator.scheduleLater', { defaultValue: 'Schedule for later' }) },
  ];

  return (
    <Button.Group>
      <Button onClick={onPublish} loading={saving} disabled={disabled}>
        {label}
      </Button>
      <Menu position="top-end" withinPortal>
        <Menu.Target>
          <Button
            px={10}
            disabled={saving}
            aria-label={t('postCreator.moreScheduling', { defaultValue: 'More scheduling options' })}
            style={{ borderLeft: '1px solid var(--accent-hover)' }}
          >
            <IconChevronDown size={14} stroke={2.25} />
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {modes.map(mode => (
            <Menu.Item
              key={mode.value}
              onClick={() => changeScheduleMode(mode.value, { setScheduleMode, setScheduledFor, existingPosts })}
              rightSection={scheduleMode === mode.value ? <IconCheck size={14} /> : null}
            >
              {mode.label}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </Button.Group>
  );
}
