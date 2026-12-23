import { AIAnalysisService } from '../services/aiAnalysis';
import { generateJSON } from '../services/aiClient';
import { getContentVariationService } from '../services/contentVariationService';
import { FirestoreDAO, ThreadsPostDoc } from '../dao/firestore';
import { AI_MODELS } from '../config/aiModels';

jest.mock('../services/aiClient', () => {
  const actual = jest.requireActual('../services/aiClient');
  return {
    ...actual,
    generateJSON: jest.fn(),
    generateEmbedding: jest.fn().mockResolvedValue([0.1, 0.2]),
    isAIConfigured: jest.fn(() => true),
  };
});

jest.mock('../services/slackAlerts', () => ({ alertEmbeddingFailed: jest.fn().mockResolvedValue(undefined) }));

const mockGenerateJSON = generateJSON as jest.Mock;

interface JSONResult {
  data: unknown;
  usage: { inputTokens: number; outputTokens: number };
  model: string;
  provider: string;
}

interface UsageDao {
  addTokenUsageDoc: jest.Mock;
  addUserTokenUsageDoc: jest.Mock;
  getActivityMetricsDoc: jest.Mock;
  setActivityMetricsDoc: jest.Mock;
  getRecentAiAnalyses: jest.Mock;
}

function jsonResult(data: unknown, model: string = AI_MODELS.GEMINI_DEFAULT): JSONResult {
  return { data, usage: { inputTokens: 100, outputTokens: 50 }, model, provider: 'gemini' };
}

function makePost(text: string, likes: number): ThreadsPostDoc {
  return {
    userId: 'u1',
    accountId: 'a1',
    threadsPostId: text,
    url: '',
    publishedAt: new Date('2026-10-01T12:00:00Z'),
    text,
    media: [],
    metrics: { likes, replies: 1, reposts: 0, views: 100 },
    postType: 'user_post',
    creationMethod: 'threads_sync',
    ingestedAt: new Date(),
    updatedAt: new Date(),
  };
}

function makeDao(): UsageDao {
  return {
    addTokenUsageDoc: jest.fn().mockResolvedValue(undefined),
    addUserTokenUsageDoc: jest.fn().mockResolvedValue(undefined),
    getActivityMetricsDoc: jest.fn().mockResolvedValue({ exists: false }),
    setActivityMetricsDoc: jest.fn().mockResolvedValue(undefined),
    getRecentAiAnalyses: jest.fn().mockResolvedValue([]),
  };
}

function suggestions(...contents: string[]): unknown {
  return { suggestions: contents.map((content) => ({ content, reasoning: 'Fits', confidence: 80 })) };
}

describe('AIAnalysisService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    mockGenerateJSON.mockReset();
    process.env = { ...originalEnv, GEMINI_API_KEY: 'g', OPENAI_API_KEY: '' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('provider selection', () => {
    it('defaults to Gemini and upgrades a retired stored model', async () => {
      mockGenerateJSON.mockResolvedValue(jsonResult({ summary: 'ok', score: 70 }));
      const service = new AIAnalysisService({ geminiApiKey: 'g', geminiModel: 'gemini-3-pro-preview' });

      await service.generateAnalysis([makePost('draft', 1)], 'u1');

      expect(mockGenerateJSON).toHaveBeenCalledWith(expect.objectContaining({ provider: 'gemini', model: AI_MODELS.GEMINI_DEFAULT }));
    });

    it('falls back to OpenAI when only an OpenAI key is configured', async () => {
      mockGenerateJSON.mockResolvedValue(jsonResult({ summary: 'ok', score: 70 }, AI_MODELS.OPENAI_DEFAULT));
      const service = new AIAnalysisService({ openaiApiKey: 'o', openaiModel: 'gpt-4o-mini' });

      await service.generateAnalysis([makePost('draft', 1)], 'u1');

      expect(mockGenerateJSON).toHaveBeenCalledWith(expect.objectContaining({ provider: 'openai', model: AI_MODELS.OPENAI_DEFAULT }));
    });

    it('throws without any key unless requireModel is false', () => {
      expect(() => new AIAnalysisService({})).toThrow('No AI provider');
      expect(() => new AIAnalysisService({ requireModel: false })).not.toThrow();
    });
  });

  describe('generateAnalysis', () => {
    it('sends the posts to the prompt, ranks top posts by engagement and bills the real model', async () => {
      mockGenerateJSON.mockResolvedValue(jsonResult({ summary: 'Solid', strengths: ['a'], score: 77 }));
      const dao = makeDao();
      const service = new AIAnalysisService({ geminiApiKey: 'g' });

      const result = await service.generateAnalysis(
        [makePost('Low post', 1), makePost('High post', 99)],
        'u1',
        { handle: 'acme' },
        dao as unknown as FirestoreDAO
      );

      const { prompt } = mockGenerateJSON.mock.calls[0][0];
      expect(prompt).toContain('High post');
      expect(prompt).toContain('@acme');
      expect(result.score).toBe(77);
      expect(result.topPerformingPosts[0].text).toBe('High post');
      expect(dao.addTokenUsageDoc).toHaveBeenCalledWith(
        expect.objectContaining({ model: AI_MODELS.GEMINI_DEFAULT, inputTokens: 100, outputTokens: 50 })
      );
      expect(dao.addTokenUsageDoc.mock.calls[0][0].costEstimate).toBeGreaterThan(0);
    });

    it('rejects analysis with no posts before calling the model', async () => {
      const service = new AIAnalysisService({ geminiApiKey: 'g' });
      await expect(service.generateAnalysis([], 'u1')).rejects.toThrow('No posts available');
      expect(mockGenerateJSON).not.toHaveBeenCalled();
    });
  });

  describe('generateContentSuggestions', () => {
    it('puts the brand profile and user focus in the prompt and returns the requested count', async () => {
      mockGenerateJSON.mockResolvedValue(jsonResult(suggestions(
        'Fill cracks under 1/4 inch before winter.',
        'Two thin coats bond better than one thick coat.',
        'Restripe every 1-2 years so traffic flows.',
      )));
      const service = new AIAnalysisService({ geminiApiKey: 'g' });

      const result = await service.generateContentSuggestions(
        [makePost('Tip post', 10)],
        2,
        { handle: 'acme' },
        undefined,
        undefined,
        { focus: 'winter prep' },
        { brandName: 'Acme Paving', tone: 'friendly', topicsToAvoid: ['politics'] }
      );

      expect(result).toHaveLength(2);
      const { prompt } = mockGenerateJSON.mock.calls[0][0];
      for (const value of ['Acme Paving', 'friendly', 'politics', 'winter prep', 'Tip post']) {
        expect(prompt).toContain(value);
      }
    });

    it.each([
      ['a dollar amount', 'Sealcoating costs about $500 for most lots.'],
      ['a fabricated client story', 'A client asked us about potholes last week.'],
      ['a fabricated "we" anecdote', 'We showed up to a lot covered in cracks.'],
      ['an invented percentage claim', 'This boosted their engagement by 300%.'],
    ])('drops a suggestion containing %s', async (_label: string, bad: string) => {
      mockGenerateJSON.mockResolvedValue(jsonResult(suggestions(bad, 'Two thin coats bond better than one thick coat.')));
      const service = new AIAnalysisService({ geminiApiKey: 'g' });

      const result = await service.generateContentSuggestions([makePost('Tip post', 10)], 2);

      expect(result.map((r) => r.content)).toEqual(['Two thin coats bond better than one thick coat.']);
    });

    it('fails clearly when every suggestion is filtered out', async () => {
      mockGenerateJSON.mockResolvedValue(jsonResult(suggestions('It costs $50.')));
      const service = new AIAnalysisService({ geminiApiKey: 'g' });
      await expect(service.generateContentSuggestions([makePost('x', 1)], 1)).rejects.toThrow('violated content guidelines');
    });
  });

  it('generates cold-start content from a bare array response using the user topic', async () => {
    mockGenerateJSON.mockResolvedValue(jsonResult([{ content: 'Welcome post about bread.' }]));
    const service = new AIAnalysisService({ geminiApiKey: 'g' });

    const result = await service.generateColdStartContent({ topic: 'bread' }, 1);

    expect(result[0].content).toBe('Welcome post about bread.');
    expect(mockGenerateJSON.mock.calls[0][0].prompt).toContain('bread');
  });
});

describe('ContentVariationService', () => {
  beforeEach(() => mockGenerateJSON.mockReset());

  it('keeps variations within the platform limit', async () => {
    mockGenerateJSON.mockResolvedValue(jsonResult({ variations: ['Fresh take one.', 'word '.repeat(100)] }));

    const result = await getContentVariationService().generateVariations({ originalContent: 'Original', platform: 'bluesky' });

    expect(result.variations).toHaveLength(2);
    expect(result.variations.every((v: string) => v.length <= 300)).toBe(true);
  });

  it('falls back to the original post when the model fails', async () => {
    mockGenerateJSON.mockRejectedValue(new Error('boom'));
    const result = await getContentVariationService().generateVariations({ originalContent: 'Original', platform: 'threads' });
    expect(result).toEqual({ variations: ['Original'], selectedIndex: 0, confidence: 50 });
  });
});
