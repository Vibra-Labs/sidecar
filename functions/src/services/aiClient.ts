import fetch from 'node-fetch';
import logger from '../utils/logger';
import { AI_MODELS, AIProvider, resolveGeminiModel, resolveOpenAIModel } from '../config/aiModels';

/**
 * One place for every LLM call in the backend.
 * Uses Gemini by default, and OpenAI (Responses API) when no Gemini key is set
 * or when a caller explicitly asks for OpenAI.
 */

export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface GenerateOptions {
  prompt: string;
  system?: string;
  /** Earlier turns for multi-turn chat; `prompt` is the newest user message. */
  history?: ChatTurn[];
  imageDataUrl?: string;
  provider?: AIProvider;
  /** Model override. Retired models are upgraded automatically. */
  model?: string;
  /** Reasoning models spend tokens thinking, so leave headroom above the visible answer length. */
  maxOutputTokens?: number;
  reasoningEffort?: ReasoningEffort;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface GenerateResult {
  text: string;
  usage: TokenUsage;
  model: string;
  provider: AIProvider;
}

export class AIClientError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'AIClientError';
  }
}

const DEFAULT_MAX_OUTPUT_TOKENS = 8000;

function pickProvider(requested?: AIProvider): AIProvider {
  if (requested === 'gemini' && process.env.GEMINI_API_KEY) return 'gemini';
  if (requested === 'openai' && process.env.OPENAI_API_KEY) return 'openai';
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  throw new AIClientError('No AI provider is configured', 503);
}

/** True when at least one AI provider key is set. */
export function isAIConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY);
}

interface OpenAIResponseBody {
  status?: string;
  output_text?: string;
  output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

async function callOpenAI(options: GenerateOptions, json: boolean): Promise<GenerateResult> {
  // A Gemini model ID passed here (provider fallback) means "use the OpenAI default".
  const model = resolveOpenAIModel(options.model?.startsWith('gemini') ? undefined : options.model);

  const userContent: Array<Record<string, string>> = [{ type: 'input_text', text: options.prompt }];
  if (options.imageDataUrl) {
    userContent.push({ type: 'input_image', image_url: options.imageDataUrl });
  }

  const input = [
    ...(options.history || []).map((turn) => ({ role: turn.role, content: turn.content })),
    { role: 'user', content: userContent },
  ];

  const body: Record<string, unknown> = {
    model,
    input,
    reasoning: { effort: options.reasoningEffort || 'low' },
    max_output_tokens: options.maxOutputTokens || DEFAULT_MAX_OUTPUT_TOKENS,
  };
  if (options.system) body.instructions = options.system;
  if (json) body.text = { format: { type: 'json_object' } };

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    logger.error('[aiClient] OpenAI error', { status: response.status, model, errorText: errorText.slice(0, 500) });
    throw new AIClientError(`OpenAI request failed (${response.status})`, response.status);
  }

  const data = (await response.json()) as OpenAIResponseBody;
  const text = data.output_text ?? (data.output || [])
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content || [])
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text || '')
    .join('');

  return {
    text: text.trim(),
    usage: { inputTokens: data.usage?.input_tokens || 0, outputTokens: data.usage?.output_tokens || 0 },
    model,
    provider: 'openai',
  };
}

interface GeminiResponseBody {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

async function callGemini(options: GenerateOptions, json: boolean): Promise<GenerateResult> {
  // An OpenAI model ID passed here (provider fallback) means "use the Gemini default".
  const model = resolveGeminiModel(options.model?.startsWith('gemini') ? options.model : undefined);

  const userParts: Array<Record<string, unknown>> = [{ text: options.prompt }];
  if (options.imageDataUrl) {
    const match = options.imageDataUrl.match(/^data:([^;]+);base64,(.*)$/);
    if (match) userParts.push({ inline_data: { mime_type: match[1], data: match[2] } });
  }

  const contents = [
    ...(options.history || []).map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    })),
    { role: 'user', parts: userParts },
  ];

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      maxOutputTokens: options.maxOutputTokens || DEFAULT_MAX_OUTPUT_TOKENS,
      thinkingConfig: { thinkingLevel: options.reasoningEffort || 'low' },
      ...(json ? { responseMimeType: 'application/json' } : {}),
    },
  };
  if (options.system) body.systemInstruction = { parts: [{ text: options.system }] };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY || '' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    logger.error('[aiClient] Gemini error', { status: response.status, model, errorText: errorText.slice(0, 500) });
    throw new AIClientError(`Gemini request failed (${response.status})`, response.status);
  }

  const data = (await response.json()) as GeminiResponseBody;
  const text = (data.candidates?.[0]?.content?.parts || []).map((part) => part.text || '').join('');

  return {
    text: text.trim(),
    usage: {
      inputTokens: data.usageMetadata?.promptTokenCount || 0,
      outputTokens: data.usageMetadata?.candidatesTokenCount || 0,
    },
    model,
    provider: 'gemini',
  };
}

async function run(options: GenerateOptions, json: boolean): Promise<GenerateResult> {
  const provider = pickProvider(options.provider);
  const result = provider === 'openai' ? await callOpenAI(options, json) : await callGemini(options, json);
  if (!result.text) {
    throw new AIClientError(`AI returned an empty response (${result.model})`);
  }
  return result;
}

export async function generateText(options: GenerateOptions): Promise<GenerateResult> {
  return run(options, false);
}

/** Pulls the first JSON object/array out of model text, tolerating code fences. */
export function parseJSONResponse<T>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch (error) {
    const match = cleaned.match(/[[{][\s\S]*[\]}]/);
    if (match) return JSON.parse(match[0]) as T;
    throw new AIClientError('AI returned invalid JSON');
  }
}

export async function generateJSON<T = unknown>(
  options: GenerateOptions
): Promise<{ data: T; usage: TokenUsage; model: string; provider: AIProvider }> {
  // OpenAI JSON mode requires the word "JSON" somewhere in the input.
  const prompt = /json/i.test(options.prompt) || /json/i.test(options.system || '')
    ? options.prompt
    : `${options.prompt}\n\nRespond with a JSON object only.`;
  const result = await run({ ...options, prompt }, true);
  return { data: parseJSONResponse<T>(result.text), usage: result.usage, model: result.model, provider: result.provider };
}

/** OpenAI text embedding (requires OPENAI_API_KEY). Input is capped at 8000 chars. */
export async function generateEmbedding(text: string): Promise<number[]> {
  if (!process.env.OPENAI_API_KEY) {
    throw new AIClientError('OpenAI is not configured; embeddings are unavailable', 503);
  }
  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({ model: AI_MODELS.EMBEDDING, input: text.slice(0, 8000) }),
  });
  if (!response.ok) {
    const errorText = await response.text();
    logger.error('[aiClient] Embedding error', { status: response.status, errorText: errorText.slice(0, 500) });
    throw new AIClientError(`OpenAI embedding request failed (${response.status})`, response.status);
  }
  const data = (await response.json()) as { data?: Array<{ embedding?: number[] }> };
  const embedding = data.data?.[0]?.embedding;
  if (!embedding?.length) {
    throw new AIClientError('OpenAI returned an empty embedding');
  }
  return embedding;
}

export { AI_MODELS };
