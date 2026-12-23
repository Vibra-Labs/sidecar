/**
 * Content Variation Service
 *
 * Generates AI-powered variations of evergreen content for recycling.
 * Maintains the core message while changing wording, structure, and presentation.
 */

import { BrandProfile } from '../dao/firestore';
import { ChannelType, CHANNEL_CONFIGS } from '../types/channel';
import { generateJSON, isAIConfigured } from './aiClient';
import {
  DATA_SAFETY_RULE,
  HUMAN_VOICE_RULES,
  formatBrandProfileBlock,
  sanitizeForPrompt,
  trimToLimit,
  wrapTag,
} from './aiAnalysis/promptKit';
import logger from '../utils/logger';

interface VariationRequest {
  originalContent: string;
  brandProfile?: BrandProfile;
  platform: ChannelType;
  variationCount?: number;
  tone?: string;
}

interface VariationResult {
  variations: string[];
  selectedIndex: number;
  confidence: number;
}

export interface VariationPromptParams {
  originalContent: string;
  brandProfile?: BrandProfile;
  platformName: string;
  maxLength: number;
  variationCount: number;
  tone?: string;
}

/** Builds the system + user prompt for rewriting an evergreen post. */
export function buildVariationPrompt(params: VariationPromptParams): { system: string; prompt: string } {
  const { originalContent, brandProfile, platformName, maxLength, variationCount, tone } = params;

  const system = `You rewrite a post that already performed well so it can be published again without feeling like a repeat. Followers who saw the original should find the new version fresh.

For each rewrite:
- Keep the same core message, facts and intent. Don't add new claims, numbers or stories.
- Change the opening line and the sentence structure; each rewrite takes a different approach (new hook, new format, or a new angle on the same point).
- Stay under ${maxLength} characters (the ${platformName} limit).
- Keep hashtags only if the original has them, and don't add more than it had.
- Match the original's emoji use.
- Don't label it as a repost ("Reminder:", "ICYMI", "Throwback").

${HUMAN_VOICE_RULES}

${DATA_SAFETY_RULE}

Return JSON: {"variations": ["...", "..."]} with exactly ${variationCount} distinct rewrites.`;

  const sections = [
    `Platform: ${platformName}`,
    tone ? `Requested tone: ${sanitizeForPrompt(tone)}` : '',
    formatBrandProfileBlock(brandProfile),
    `Original post:\n${wrapTag('post', originalContent)}`,
  ];

  return { system, prompt: sections.filter(Boolean).join('\n\n') };
}

/**
 * Validates the model output: keeps distinct non-empty strings that differ from the original,
 * trimmed to the platform limit at a sentence/word boundary.
 */
export function normalizeVariations(raw: unknown, original: string, maxLength: number, expectedCount: number): string[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).variations)
      ? ((raw as Record<string, unknown>).variations as unknown[])
      : [];

  const originalKey = original.trim().toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of list) {
    if (typeof item !== 'string') continue;
    const text = trimToLimit(item, maxLength);
    const key = text.toLowerCase();
    if (!text || key === originalKey || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }

  return result.slice(0, expectedCount);
}

export class ContentVariationService {
  /**
   * Generate variations of content for recycling
   */
  async generateVariations(request: VariationRequest): Promise<VariationResult> {
    const { originalContent, brandProfile, platform, variationCount = 3, tone } = request;

    const maxLength = CHANNEL_CONFIGS[platform]?.maxPostLength || 500;
    const platformName = CHANNEL_CONFIGS[platform]?.displayName || platform;

    try {
      if (!isAIConfigured()) {
        throw new Error('No AI service configured. Set GEMINI_API_KEY or OPENAI_API_KEY.');
      }

      const { system, prompt } = buildVariationPrompt({
        originalContent,
        brandProfile,
        platformName,
        maxLength,
        variationCount,
        tone,
      });

      const { data } = await generateJSON<unknown>({ system, prompt });
      const variations = normalizeVariations(data, originalContent, maxLength, variationCount);

      if (variations.length === 0) {
        throw new Error('AI returned no usable variations');
      }

      return {
        variations,
        selectedIndex: this.selectBestVariation(variations, originalContent),
        confidence: 85,
      };
    } catch (error) {
      logger.error('[ContentVariation] Error generating variations:', error);
      // Fallback: reuse the original unchanged
      return {
        variations: [originalContent],
        selectedIndex: 0,
        confidence: 50,
      };
    }
  }

  /**
   * Select the best variation from the generated options
   * Criteria: uniqueness from original, appropriate length
   */
  private selectBestVariation(variations: string[], original: string): number {
    if (variations.length <= 1) return 0;

    const scores = variations.map((variation, index) => {
      const similarity = this.calculateSimilarity(variation, original);
      const lengthPenalty = Math.abs(variation.length - original.length) / Math.max(1, original.length);
      // Lower score is better (less similar to original, similar length)
      return { index, score: similarity + lengthPenalty * 0.3 };
    });

    scores.sort((a, b) => a.score - b.score);
    return scores[0].index;
  }

  /**
   * Calculate Jaccard similarity between two strings
   */
  private calculateSimilarity(a: string, b: string): number {
    const wordsA = new Set(a.toLowerCase().split(/\s+/));
    const wordsB = new Set(b.toLowerCase().split(/\s+/));

    const intersection = new Set([...wordsA].filter(x => wordsB.has(x)));
    const union = new Set([...wordsA, ...wordsB]);

    return intersection.size / union.size;
  }
}

// Singleton instance
let instance: ContentVariationService | null = null;

export function getContentVariationService(): ContentVariationService {
  if (!instance) {
    instance = new ContentVariationService();
  }
  return instance;
}
