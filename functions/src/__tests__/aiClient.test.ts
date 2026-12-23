import fetch from 'node-fetch';
import { AI_MODELS, resolveOpenAIModel, resolveGeminiModel, estimateCostUSD } from '../config/aiModels';
import { generateText, generateJSON, parseJSONResponse, AIClientError } from '../services/aiClient';

jest.mock('node-fetch', () => jest.fn());
const mockFetch = fetch as unknown as jest.Mock;

interface FakeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}

function jsonResponse(body: unknown, status: number = 200): FakeResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function openAIResponse(text: string): unknown {
  return {
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [] },
      { type: 'message', content: [{ type: 'output_text', text }] },
    ],
    usage: { input_tokens: 12, output_tokens: 34 },
  };
}

function geminiResponse(text: string): unknown {
  return {
    candidates: [{ content: { parts: [{ text }] } }],
    usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 },
  };
}

function requestBody(callIndex: number = 0): Record<string, unknown> {
  return JSON.parse(mockFetch.mock.calls[callIndex][1].body);
}

describe('model resolution and cost', () => {
  it.each([
    [undefined, AI_MODELS.OPENAI_DEFAULT],
    ['gpt-4o-mini', AI_MODELS.OPENAI_DEFAULT],
    ['gpt-5-nano', AI_MODELS.OPENAI_DEFAULT],
    ['gpt-6-luna', 'gpt-6-luna'],
  ])('resolveOpenAIModel(%s) -> %s', (stored: string | undefined, expected: string) => {
    expect(resolveOpenAIModel(stored)).toBe(expected);
  });

  it.each([
    [undefined, AI_MODELS.GEMINI_DEFAULT],
    ['gemini-3-pro-preview', AI_MODELS.GEMINI_DEFAULT],
    ['gemini-2.0-flash-exp', AI_MODELS.GEMINI_DEFAULT],
    ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite'],
  ])('resolveGeminiModel(%s) -> %s', (stored: string | undefined, expected: string) => {
    expect(resolveGeminiModel(stored)).toBe(expected);
  });

  it('estimates cost from input and output pricing, 0 for unknown models', () => {
    // Sol: $2 in / $10 out per 1M
    expect(estimateCostUSD('gpt-6.1-sol', 1_000_000, 1_000_000)).toBeCloseTo(12);
    expect(estimateCostUSD('unknown-model', 1000, 1000)).toBe(0);
  });
});

describe('aiClient provider selection', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    mockFetch.mockReset();
    process.env = { ...originalEnv, OPENAI_API_KEY: 'sk-test', GEMINI_API_KEY: 'g-test' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('uses Gemini by default and sends the system prompt', async () => {
    mockFetch.mockResolvedValue(jsonResponse(geminiResponse('Hi from Gemini')));

    const result = await generateText({ system: 'Be brief.', prompt: 'Say hi' });

    expect(result).toMatchObject({ provider: 'gemini', text: 'Hi from Gemini', usage: { inputTokens: 5, outputTokens: 7 } });
    expect(mockFetch.mock.calls[0][0]).toContain(`models/${AI_MODELS.GEMINI_DEFAULT}:generateContent`);
    expect(requestBody().systemInstruction).toEqual({ parts: [{ text: 'Be brief.' }] });
  });

  it('upgrades a shut-down Gemini model requested by a caller', async () => {
    mockFetch.mockResolvedValue(jsonResponse(geminiResponse('ok')));

    await generateText({ prompt: 'Hi', model: 'gemini-3-pro-preview' });

    expect(mockFetch.mock.calls[0][0]).toContain(`models/${AI_MODELS.GEMINI_DEFAULT}:generateContent`);
  });

  it('falls back to OpenAI when no Gemini key is set, even if Gemini was requested', async () => {
    delete process.env.GEMINI_API_KEY;
    mockFetch.mockResolvedValue(jsonResponse(openAIResponse('From OpenAI')));

    const result = await generateText({ prompt: 'Hi', provider: 'gemini', model: 'gemini-3.8-flash' });

    expect(result.provider).toBe('openai');
    expect(result.text).toBe('From OpenAI');
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/responses');
    // A Gemini model ID must not be sent to OpenAI
    expect(requestBody().model).toBe(AI_MODELS.OPENAI_DEFAULT);
  });

  it('throws a 503 AIClientError when no provider is configured', async () => {
    process.env = { ...originalEnv, OPENAI_API_KEY: '', GEMINI_API_KEY: '' };

    await expect(generateText({ prompt: 'Hi' })).rejects.toMatchObject({ name: 'AIClientError', status: 503 });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('sends the prompt, system and image to OpenAI and reads the message text', async () => {
    mockFetch.mockResolvedValue(jsonResponse(openAIResponse('{"suggestions":[]}')));

    await generateJSON({ system: 'Caption it', prompt: 'Describe as JSON', imageDataUrl: 'data:image/png;base64,AAA', provider: 'openai' });

    const body = requestBody();
    expect(body.instructions).toBe('Caption it');
    expect(body.input).toEqual([{
      role: 'user',
      content: [
        { type: 'input_text', text: 'Describe as JSON' },
        { type: 'input_image', image_url: 'data:image/png;base64,AAA' },
      ],
    }]);
  });
});

describe('aiClient error handling', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    mockFetch.mockReset();
    process.env = { ...originalEnv, OPENAI_API_KEY: 'sk-test', GEMINI_API_KEY: 'g-test' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it.each(['openai', 'gemini'] as const)('wraps a failed %s call in AIClientError with the upstream status', async (provider) => {
    mockFetch.mockResolvedValue(jsonResponse({ error: 'bad' }, 500));

    const error: unknown = await generateText({ prompt: 'Hi', provider }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AIClientError);
    expect((error as AIClientError).status).toBe(500);
  });

  it('throws when the model returns no text (e.g. token limit hit while reasoning)', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ status: 'incomplete', output: [{ type: 'reasoning' }] }));

    await expect(generateText({ prompt: 'Hi', provider: 'openai' })).rejects.toThrow(/empty/i);
  });

  it('generateJSON parses fenced JSON from the model', async () => {
    mockFetch.mockResolvedValue(jsonResponse(openAIResponse('```json\n{"score": 80}\n```')));

    const result = await generateJSON<{ score: number }>({ prompt: 'Rate it', provider: 'openai' });

    expect(result.data.score).toBe(80);
  });

  it('generateJSON rejects with AIClientError on non-JSON output', async () => {
    mockFetch.mockResolvedValue(jsonResponse(geminiResponse('Sorry, I cannot help with that.')));

    await expect(generateJSON({ prompt: 'Rate it' })).rejects.toThrow('AI returned invalid JSON');
  });
});

describe('parseJSONResponse', () => {
  it.each([
    ['plain object', '{"a":1}', { a: 1 }],
    ['code fence', '```json\n{"a":1}\n```', { a: 1 }],
    ['prose around object', 'Here you go: {"a":1} hope that helps', { a: 1 }],
    ['bare array', '[{"a":1}]', [{ a: 1 }]],
  ])('parses %s', (_label: string, text: string, expected: unknown) => {
    expect(parseJSONResponse(text)).toEqual(expected);
  });

  it('throws AIClientError when there is no JSON', () => {
    expect(() => parseJSONResponse('no json here')).toThrow(AIClientError);
  });
});
