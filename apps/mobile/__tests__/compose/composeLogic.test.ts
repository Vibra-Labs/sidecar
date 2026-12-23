import {
  describeCharInfo,
  formatRelative,
  formatScheduleChip,
  formatScheduledMessage,
  getActionLabel,
  getAiErrorInfo,
  getCharInfo,
  getDefaultPickerDate,
  isSameMinute,
  getSubmitBlocker,
  getTimePresets,
  isFutureEnough,
  SubmitState,
} from '../../components/compose/composeLogic';
import { UPGRADE_URL, WEB_SETTINGS_URL } from '../../lib/webUrls';

// Wednesday 2026-10-21 at the given hour (local time)
const at = (hour: number, minute: number = 0): Date => new Date(2026, 9, 21, hour, minute);

describe('getCharInfo', () => {
  it('is ok below 90%', () => {
    expect(getCharInfo(100, 500)).toEqual({ status: 'ok', remaining: 400, ratio: 0.2 });
  });

  it('warns from 90% up to and including the limit', () => {
    expect(getCharInfo(450, 500).status).toBe('warning');
    expect(getCharInfo(500, 500).status).toBe('warning');
  });

  it('is over past the limit and clamps the ratio', () => {
    const info = getCharInfo(320, 300);
    expect(info.status).toBe('over');
    expect(info.remaining).toBe(-20);
    expect(info.ratio).toBe(1);
  });

  it('describes the state for screen readers', () => {
    expect(describeCharInfo(10, 300)).toBe('10 of 300 characters used, 290 remaining');
    expect(describeCharInfo(305, 300)).toBe('5 characters over the 300 limit');
  });
});

describe('getTimePresets', () => {
  it('offers Tonight 7 PM when it is still ahead', () => {
    const presets = getTimePresets(at(14));
    expect(presets.map((p) => p.id)).toEqual(['tonight', 'tomorrow-morning', 'tomorrow-evening']);
    expect(presets[0].date).toEqual(at(19));
  });

  it('drops Tonight when 7 PM is too close or past', () => {
    expect(getTimePresets(at(18, 58)).map((p) => p.id)).not.toContain('tonight');
    expect(getTimePresets(at(21)).map((p) => p.id)).not.toContain('tonight');
  });

  it('uses real clock times tomorrow, not +24h', () => {
    const presets = getTimePresets(at(15, 37));
    const morning = presets.find((p) => p.id === 'tomorrow-morning');
    expect(morning?.date).toEqual(new Date(2026, 9, 22, 9, 0));
  });
});

describe('isFutureEnough', () => {
  it('requires the minimum lead time', () => {
    expect(isFutureEnough(at(12, 3), at(12))).toBe(false);
    expect(isFutureEnough(at(12, 5), at(12))).toBe(true);
  });
});

describe('formatScheduleChip', () => {
  const now = at(10);
  it('says Now without a date', () => {
    expect(formatScheduleChip(null, now)).toBe('Now');
  });
  it('uses Today / Tomorrow', () => {
    expect(formatScheduleChip(at(19), now)).toBe('Today 7:00 PM');
    expect(formatScheduleChip(new Date(2026, 9, 22, 9), now)).toBe('Tomorrow 9:00 AM');
  });
  it('uses the weekday within a week and the date beyond', () => {
    expect(formatScheduleChip(new Date(2026, 9, 27, 19), now)).toBe('Tue 7:00 PM');
    expect(formatScheduleChip(new Date(2026, 10, 12, 19), now)).toBe('Nov 12, 7:00 PM');
  });
  it('builds the success message compactly', () => {
    expect(formatScheduledMessage(new Date(2026, 9, 27, 19), now)).toBe('Scheduled for Tue 7 PM');
    expect(formatScheduledMessage(new Date(2026, 9, 27, 19, 30), now)).toBe('Scheduled for Tue 7:30 PM');
  });
});

describe('formatRelative', () => {
  it('is relative to now', () => {
    expect(formatRelative(new Date(2026, 9, 23, 10), at(10))).toBe('in 2 days');
  });
});

describe('getActionLabel', () => {
  it('picks the label from mode and time', () => {
    expect(getActionLabel(false, null)).toBe('Post now');
    expect(getActionLabel(false, at(19))).toBe('Schedule');
    expect(getActionLabel(true, at(19))).toBe('Save changes');
  });
});

describe('getSubmitBlocker', () => {
  const base: SubmitState = {
    text: 'Hello',
    hasAccount: true,
    isOverLimit: false,
    requiresMedia: false,
    hasMedia: false,
    isSubmitting: false,
    isEdit: false,
    scheduledFor: null,
    now: at(10),
  };

  it('allows a normal post', () => {
    expect(getSubmitBlocker(base)).toBeNull();
  });
  it('blocks empty text, over limit and missing account', () => {
    expect(getSubmitBlocker({ ...base, text: '   ' })).toMatch(/Write something/);
    expect(getSubmitBlocker({ ...base, isOverLimit: true })).toMatch(/over the character limit/);
    expect(getSubmitBlocker({ ...base, hasAccount: false })).toMatch(/Connect an account/);
  });
  it('allows media-only posts', () => {
    expect(getSubmitBlocker({ ...base, text: '', hasMedia: true })).toBeNull();
  });
  it('requires media for Instagram', () => {
    expect(getSubmitBlocker({ ...base, requiresMedia: true })).toMatch(/Instagram/);
    expect(getSubmitBlocker({ ...base, requiresMedia: true, hasMedia: true })).toBeNull();
  });
  it('blocks past schedule times', () => {
    expect(getSubmitBlocker({ ...base, scheduledFor: at(9) })).toMatch(/future/);
    expect(getSubmitBlocker({ ...base, scheduledFor: at(11) })).toBeNull();
  });
  it('lets edits save when the time is still ahead of now', () => {
    expect(getSubmitBlocker({ ...base, isEdit: true, scheduledFor: at(10, 2) })).toBeNull();
  });
});

describe('getAiErrorInfo', () => {
  it('maps exhausted credits to an upgrade CTA', () => {
    const info = getAiErrorInfo('FREE_TIER_EXHAUSTED', 'x');
    expect(info.kind).toBe('upgrade');
    expect(info.ctaUrl).toBe(UPGRADE_URL);
  });
  it('maps a missing brand profile to a settings CTA', () => {
    const info = getAiErrorInfo('BRAND_PROFILE_REQUIRED', 'x');
    expect(info.kind).toBe('brand');
    expect(info.ctaUrl).toBe(WEB_SETTINGS_URL);
  });
  it('maps AI outages to retry', () => {
    expect(getAiErrorInfo('AI_UNAVAILABLE', 'x').kind).toBe('retry');
  });
  it('falls back to the server message', () => {
    expect(getAiErrorInfo('VALIDATION_FAILED', 'Nope')).toEqual({ kind: 'message', message: 'Nope' });
  });
});

describe('getDefaultPickerDate', () => {
  it('rounds up to the next hour', () => {
    expect(getDefaultPickerDate(at(14, 20))).toEqual(at(15));
  });
  it('skips an hour that is too close', () => {
    expect(getDefaultPickerDate(at(14, 58))).toEqual(at(16));
  });
});

describe('isSameMinute', () => {
  it('compares to the minute and tolerates null', () => {
    expect(isSameMinute(at(9, 0), new Date(at(9, 0).getTime() + 5000))).toBe(true);
    expect(isSameMinute(at(9, 0), at(9, 1))).toBe(false);
    expect(isSameMinute(null, at(9))).toBe(false);
  });
});
