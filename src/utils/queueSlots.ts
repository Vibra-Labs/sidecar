/**
 * Queue slot utilities for post scheduling
 */
import type { DateInput } from './analyticsInsights';
import type { QueuePost, QueueSlotSettings } from './queueCalendar';

// Days mapping for queue slots
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Get the next available queue slot based on saved queue settings
 * @param existingPosts - Already scheduled posts to avoid conflicts
 * @returns Next available slot datetime, or null if no slots configured
 */
export const getNextQueueSlot = (existingPosts: QueuePost[] = []): Date | null => {
  // Read queue slots from localStorage
  const saved = localStorage.getItem('queueSlots');
  if (!saved) return null;

  let slots: QueueSlotSettings;
  try {
    slots = JSON.parse(saved);
  } catch (error) {
    console.error('Failed to parse saved queue slots:', error);
    return null;
  }

  const { times = [], enabledDays = [], autoQueue } = slots;
  if (!autoQueue || times.length === 0 || enabledDays.length === 0) {
    return null;
  }

  // Sort times for consistent ordering
  const sortedTimes = [...times].sort();

  // Get existing scheduled times for conflict checking
  const scheduledTimes = new Set(
    existingPosts
      .filter(p => p.scheduledFor && p.status !== 'published')
      .map(p => new Date(p.scheduledFor as DateInput).toISOString())
  );

  const now = new Date();
  const maxDaysToCheck = 14; // Look up to 2 weeks ahead

  for (let dayOffset = 0; dayOffset < maxDaysToCheck; dayOffset++) {
    const checkDate = new Date(now);
    checkDate.setDate(checkDate.getDate() + dayOffset);

    const dayName = DAY_NAMES[checkDate.getDay()];

    // Skip if this day is not enabled
    if (!enabledDays.includes(dayName)) continue;

    for (const timeStr of sortedTimes) {
      const [hours, minutes] = timeStr.split(':').map(Number);

      const slotDate = new Date(checkDate);
      slotDate.setHours(hours, minutes, 0, 0);

      // Skip if this slot is in the past
      if (slotDate <= now) continue;

      // Skip if this slot is already taken
      if (scheduledTimes.has(slotDate.toISOString())) continue;

      // Found an available slot!
      return slotDate;
    }
  }

  // No available slot found in the next 2 weeks
  return null;
};
