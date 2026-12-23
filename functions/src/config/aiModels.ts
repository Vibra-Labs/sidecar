/**
 * Single source of truth for which AI models Sidecar uses.
 * Update model IDs here instead of in individual routes/services.
 *
 * Verified against OpenAI and Google docs, October 2026.
 */

export type AIProvider = 'openai' | 'gemini';

export const AI_MODELS = {
  // Sidecar runs on Gemini; OpenAI is the fallback when no Gemini key is set.
  DEFAULT_PROVIDER: 'gemini' as AIProvider,
  // Used for content generation and analysis (newest Flash; good quality at low cost)
  GEMINI_DEFAULT: 'gemini-3.8-flash',
  // Cheapest Gemini, used for anonymous public tools
  GEMINI_LIGHT: 'gemini-3.5-flash-lite',
  OPENAI_DEFAULT: 'gpt-6.1-sol',
  OPENAI_LIGHT: 'gpt-6-luna',
  EMBEDDING: 'text-embedding-3-small',
} as const;

// OpenAI models that are retired, scheduled for shutdown, or no longer worth using.
const RETIRED_OPENAI_PREFIXES: string[] = ['gpt-3', 'gpt-4', 'gpt-5', 'o1', 'o3', 'o4'];

// Gemini models that are shut down or superseded.
const RETIRED_GEMINI_PREFIXES: string[] = ['gemini-1', 'gemini-2', 'gemini-3-', 'gemini-3.1-pro'];

/** Returns the stored admin choice if it is still a current model, otherwise the default. */
export function resolveOpenAIModel(stored: string | undefined | null): string {
  if (!stored || RETIRED_OPENAI_PREFIXES.some((prefix) => stored.startsWith(prefix))) {
    return AI_MODELS.OPENAI_DEFAULT;
  }
  return stored;
}

export function resolveGeminiModel(stored: string | undefined | null): string {
  if (!stored || RETIRED_GEMINI_PREFIXES.some((prefix) => stored.startsWith(prefix))) {
    return AI_MODELS.GEMINI_DEFAULT;
  }
  return stored;
}

// USD per 1M tokens
const PRICING_PER_MILLION: Record<string, { input: number; output: number }> = {
  'gpt-6-astra': { input: 10, output: 50 },
  'gpt-6.1-sol': { input: 2, output: 10 },
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  // Argon intro price is $2/$10 until Nov 30 2026; this is the standard price from Dec 1.
  'gemini-4-argon': { input: 4, output: 20 },
  // Flash intro price is $0.75/$3.75 until Dec 31 2026; this is the standard price from Jan 1.
  'gemini-3.8-flash': { input: 1.5, output: 7.5 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
};

export function estimateCostUSD(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = PRICING_PER_MILLION[model];
  if (!pricing) {
    return 0;
  }
  return (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output;
}

export interface ModelOption {
  value: string;
  label: string;
}

/** Models an admin can pick in the dashboard. Defaults first. */
export const ADMIN_MODEL_OPTIONS: { openai: ModelOption[]; gemini: ModelOption[] } = {
  openai: [
    { value: 'gpt-6.1-sol', label: 'GPT-6.1 Sol - $2 in / $10 out per 1M tokens' },
    { value: 'gpt-6-luna', label: 'GPT-6 Luna (cheapest) - $0.10 in / $0.50 out per 1M tokens' },
    { value: 'gpt-6-astra', label: 'GPT-6 Astra (most capable, expensive) - $10 in / $50 out per 1M tokens' },
  ],
  gemini: [
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (default) - $1.50 in / $7.50 out per 1M tokens' },
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (cheapest) - $0.30 in / $2.50 out per 1M tokens' },
    { value: 'gemini-4-argon', label: 'Gemini 4 Argon (most capable) - $4 in / $20 out per 1M tokens' },
  ],
};
