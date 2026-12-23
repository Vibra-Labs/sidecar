import { getDefaultQueueSlot } from '../../../components/PostCreator/ScheduleSelector';

describe('getDefaultQueueSlot', () => {
  it('returns the next default slot later today', () => {
    const now = new Date(2026, 9, 23, 10, 30);
    const slot = getDefaultQueueSlot([], now);
    expect(slot.getDate()).toBe(23);
    expect(slot.getHours()).toBe(12);
  });

  it('skips slots that already have a post', () => {
    const now = new Date(2026, 9, 23, 10, 30);
    const taken = [{ scheduledFor: new Date(2026, 9, 23, 12, 0).toISOString(), status: 'scheduled' }];
    const slot = getDefaultQueueSlot(taken, now);
    expect(slot.getHours()).toBe(17);
  });

  it('rolls over to tomorrow morning after the last slot', () => {
    const now = new Date(2026, 9, 23, 18, 0);
    const slot = getDefaultQueueSlot([], now);
    expect(slot.getDate()).toBe(24);
    expect(slot.getHours()).toBe(9);
  });
});
