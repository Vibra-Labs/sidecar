import { FirestoreDAO } from '../dao/firestore';
import { AI_MODELS, AIProvider, resolveGeminiModel, resolveOpenAIModel } from '../config/aiModels';
import logger from '../utils/logger';

export interface AIModelConfig {
  provider: AIProvider;
  openaiModel: string;
  geminiModel: string;
}

/** Normalizes a stored admin config so retired model IDs behave as the current defaults. */
export function normalizeAIModelConfig(stored: Record<string, unknown> | null | undefined): AIModelConfig {
  const data = stored || {};
  return {
    provider: data.provider === 'openai' || data.provider === 'gemini' ? data.provider : AI_MODELS.DEFAULT_PROVIDER,
    openaiModel: resolveOpenAIModel(typeof data.openaiModel === 'string' ? data.openaiModel : undefined),
    geminiModel: resolveGeminiModel(typeof data.geminiModel === 'string' ? data.geminiModel : undefined),
  };
}

/** Reads the admin-selected AI config (config/ai-model). Falls back to defaults on error. */
export async function loadAIModelConfig(dao: FirestoreDAO): Promise<AIModelConfig> {
  try {
    return normalizeAIModelConfig(await dao.getConfigDoc('ai-model'));
  } catch (error) {
    logger.warn('Failed to load AI model config, using defaults:', error);
    return normalizeAIModelConfig(null);
  }
}

/** aiClient options for the admin-selected provider and model. */
export function toClientOptions(config: AIModelConfig): { provider: AIProvider; model: string } {
  return {
    provider: config.provider,
    model: config.provider === 'gemini' ? config.geminiModel : config.openaiModel,
  };
}

/**
 * aiClient options for cheap, high-volume or anonymous work (public tools, batch tagging).
 * Gemini Light when Gemini is configured, otherwise OpenAI Light. Never the default model.
 */
export function lightModelOptions(): { provider: AIProvider; model: string } {
  return process.env.GEMINI_API_KEY || !process.env.OPENAI_API_KEY
    ? { provider: 'gemini', model: AI_MODELS.GEMINI_LIGHT }
    : { provider: 'openai', model: AI_MODELS.OPENAI_LIGHT };
}
