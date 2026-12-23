/**
 * Premium AI usage limits (per billing period, AIAnalysisService).
 * Free-tier monthly allowances live in freeTier.dao.test.ts.
 * Each boundary case would fail if a limit comparison were flipped, off by one, or removed.
 */
import { FirestoreDAO } from '../dao/firestore';
import { AIAnalysisService } from '../services/aiAnalysis';
import { LIMITS } from '../config/limits';
import { UsageCheckUnavailableError } from '../utils/errors';

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'),
    increment: jest.fn((n: number) => ({ _increment: n })),
  },
}));

const PREMIUM = LIMITS.PREMIUM;

interface UsageDaoMock {
  getAiUsageDoc: jest.Mock;
  setAiUsageDoc: jest.Mock;
  runAiUsageTransaction: jest.Mock;
  state: { count: number } | null;
}

/** Minimal DAO for AIAnalysisService usage methods, backed by one in-memory usage doc. */
function createUsageDao(count: number | null): UsageDaoMock {
  const mock: UsageDaoMock = {
    state: count === null ? null : { count },
    getAiUsageDoc: jest.fn(),
    setAiUsageDoc: jest.fn().mockResolvedValue(undefined),
    runAiUsageTransaction: jest.fn(),
  };
  mock.getAiUsageDoc.mockImplementation(async () => ({ exists: mock.state !== null, data: mock.state || undefined }));
  mock.runAiUsageTransaction.mockImplementation(
    async (_userId: string, _docId: string, fn: (data: { count: number } | null) => { shouldUpdate: boolean; updateData?: { count: number }; result: unknown }) => {
      const { shouldUpdate, updateData, result } = fn(mock.state);
      if (shouldUpdate && updateData) {
        mock.state = { ...(mock.state || {}), ...updateData };
      }
      return result;
    }
  );
  return mock;
}

describe('Premium limits (AIAnalysisService)', () => {
  const service = new AIAnalysisService({ requireModel: false });
  const asDao = (mock: UsageDaoMock): FirestoreDAO => mock as unknown as FirestoreDAO;

  describe('checkContentGenerationLimit', () => {
    it.each([
      [null, 1, true],
      [null, PREMIUM.CONTENT_GENERATION + 1, false],
      [PREMIUM.CONTENT_GENERATION - 1, 1, true],
      [PREMIUM.CONTENT_GENERATION, 1, false],
      [PREMIUM.CONTENT_GENERATION - 10, 10, true],
      [PREMIUM.CONTENT_GENERATION - 10, 11, false],
    ])('used=%p, requesting %d -> allowed=%p', async (used: number | null, requested: number, allowed: boolean) => {
      const dao = createUsageDao(used);

      const result = await service.checkContentGenerationLimit('u1', asDao(dao), requested);

      expect(result.allowed).toBe(allowed);
      expect(result.limit).toBe(PREMIUM.CONTENT_GENERATION);
    });
  });

  describe('checkUsageLimit (analysis)', () => {
    it.each([
      [PREMIUM.AI_ANALYSES - 1, true],
      [PREMIUM.AI_ANALYSES, false],
    ])('used=%d -> allowed=%p', async (used: number, allowed: boolean) => {
      const result = await service.checkUsageLimit('u1', asDao(createUsageDao(used)), 'analysis', 1);
      expect(result.allowed).toBe(allowed);
      expect(result.remaining).toBe(Math.max(0, PREMIUM.AI_ANALYSES - used - (allowed ? 1 : 0)));
    });
  });

  it.each(['analysis', 'content_generation', 'text_improvement'] as const)(
    'fails closed for %s when the usage read fails (no free unlimited quota)',
    async (type: 'analysis' | 'content_generation' | 'text_improvement') => {
      const dao = createUsageDao(0);
      dao.getAiUsageDoc.mockRejectedValue(new Error('UNAVAILABLE: firestore down'));

      await expect(service.checkUsageLimit('u1', asDao(dao), type, 1)).rejects.toThrow(UsageCheckUnavailableError);
    }
  );

  it('tracks usage per billing period so the quota resets on renewal', async () => {
    const dao = createUsageDao(3);

    await service.checkUsageLimit('u1', asDao(dao), 'content_generation', 1, new Date('2025-02-15T00:00:00Z'));
    await service.reserveTextImprovement('u1', asDao(dao), new Date('2025-02-15T00:00:00Z'));

    expect(dao.getAiUsageDoc).toHaveBeenCalledWith('u1', '2025-02-15-content_generation');
    expect(dao.runAiUsageTransaction).toHaveBeenCalledWith('u1', '2025-02-15-text_improvement', expect.any(Function));
  });

  describe('reserveTextImprovement / releaseTextImprovement', () => {
    it.each([
      [null, true],
      [PREMIUM.TEXT_IMPROVEMENTS - 1, true],
      [PREMIUM.TEXT_IMPROVEMENTS, false],
    ])('used=%p -> reserved=%p', async (used: number | null, reserved: boolean) => {
      const dao = createUsageDao(used);

      const result = await service.reserveTextImprovement('u1', asDao(dao));

      expect(result.reserved).toBe(reserved);
      expect(dao.state?.count).toBe(reserved ? (used || 0) + 1 : used);
    });

    it('release gives the slot back', async () => {
      const dao = createUsageDao(500);
      await service.releaseTextImprovement('u1', asDao(dao));
      expect(dao.state?.count).toBe(499);
    });
  });
});
