/**
 * Prompt builders and response normalizers for AIAnalysisService.
 * Pure functions only: build the prompt, then validate whatever the model returns.
 */

import { PLATFORM_LIMITS } from '../../config/platformLimits';
import { AIAnalysisResult, GeneratedContent, TopicAnalysis } from './types';
import {
  DATA_SAFETY_RULE,
  HUMAN_VOICE_RULES,
  NO_FABRICATION_RULES,
  PromptBrandProfile,
  clampScore,
  formatBrandProfileBlock,
  sanitizeForPrompt,
  threadsHashtagRule,
  toStringArray,
  toText,
  trimToLimit,
  wrapTag,
} from './promptKit';

export interface PromptPair {
  system: string;
  prompt: string;
}

export const THREADS_CHAR_LIMIT = PLATFORM_LIMITS.threads.charLimit;

// ---------------------------------------------------------------------------
// Account analysis
// ---------------------------------------------------------------------------

export interface AnalysisPost {
  text: string;
  date: Date;
  likes: number;
  replies: number;
  reposts: number;
  views: number;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_POSTS_IN_ANALYSIS_PROMPT = 40;

export function engagementOf(post: AnalysisPost): number {
  return post.likes + post.replies + post.reposts;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function average(values: number[]): number {
  return values.length ? Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10) / 10 : 0;
}

/** Facts computed in code so the model never has to (or gets to) invent them. */
export function computeAnalysisStats(posts: AnalysisPost[]): string {
  const byDate = [...posts].sort((a, b) => a.date.getTime() - b.date.getTime());
  const first = byDate[0]?.date;
  const last = byDate[byDate.length - 1]?.date;
  const spanDays = first && last ? Math.max(1, Math.round((last.getTime() - first.getTime()) / 86_400_000)) : 1;
  const engagement = posts.map(engagementOf);
  const withViews = posts.filter((p) => p.views > 0);

  const buckets: Array<{ label: string; test: (len: number) => boolean }> = [
    { label: 'under 100 chars', test: (len) => len < 100 },
    { label: '100-249 chars', test: (len) => len >= 100 && len < 250 },
    { label: '250+ chars', test: (len) => len >= 250 },
  ];
  const lengthLines = buckets
    .map(({ label, test }) => {
      const group = posts.filter((p) => test(p.text.length));
      return group.length ? `  - ${label}: ${group.length} posts, avg engagement ${average(group.map(engagementOf))}` : '';
    })
    .filter(Boolean);

  const questionPosts = posts.filter((p) => p.text.includes('?'));
  const otherPosts = posts.filter((p) => !p.text.includes('?'));

  return [
    `Posts analyzed: ${posts.length}`,
    first && last ? `Date range: ${first.toISOString().slice(0, 10)} to ${last.toISOString().slice(0, 10)} (${spanDays} days, about ${Math.round((posts.length / spanDays) * 7 * 10) / 10} posts per week)` : '',
    `Engagement per post (likes + replies + reposts): average ${average(engagement)}, median ${median(engagement)}`,
    `Average likes ${average(posts.map((p) => p.likes))}, replies ${average(posts.map((p) => p.replies))}, reposts ${average(posts.map((p) => p.reposts))}`,
    withViews.length ? `Average views (posts with view data): ${average(withViews.map((p) => p.views))}` : 'View counts: not available',
    `Engagement by length:\n${lengthLines.join('\n')}`,
    questionPosts.length && otherPosts.length
      ? `Posts with a question: ${questionPosts.length} (avg engagement ${average(questionPosts.map(engagementOf))}) vs without: ${otherPosts.length} (avg ${average(otherPosts.map(engagementOf))})`
      : '',
  ].filter(Boolean).join('\n');
}

export function formatPostForPrompt(post: AnalysisPost, id: number): string {
  const day = WEEKDAYS[post.date.getUTCDay()];
  const attrs = `id="${id}" date="${post.date.toISOString().slice(0, 10)}" day="${day}" likes="${post.likes}" replies="${post.replies}" reposts="${post.reposts}"${post.views ? ` views="${post.views}"` : ''}`;
  return wrapTag('post', post.text || '[media only, no text]', attrs);
}

/**
 * Posts must be sorted by engagement (highest first); ids in the prompt are 1-based positions in that order.
 */
export function buildAnalysisPrompt(
  postsByEngagement: AnalysisPost[],
  accountInfo?: { handle?: string; displayName?: string }
): PromptPair {
  const handle = sanitizeForPrompt(accountInfo?.handle) || 'the user';
  const shown = postsByEngagement.slice(0, MAX_POSTS_IN_ANALYSIS_PROMPT);

  const system = `You are a social media strategist reviewing a creator's or small business's Threads account. The person reading your analysis runs the account themselves and wants to know what to post next and why.

Ground every claim in the posts and numbers provided. Quote or reference specific posts by their content when you explain a pattern. Never invent metrics, follower counts, posting times or benchmarks that are not in the data. Timestamps are UTC and the account's time zone is unknown, so only discuss timing if the day-of-week data shows a clear pattern. If the sample is small, say so and keep conclusions modest.

Write in plain language with no filler or consultant jargon. Every recommendation should be something they can do this week.

${DATA_SAFETY_RULE}

Return JSON with exactly these fields:
{
  "summary": "2-3 sentences: how the account is doing and the single biggest opportunity",
  "strengths": ["3-5 specific things that are working, each tied to example posts"],
  "improvements": ["3-5 specific changes, each with the reason from the data"],
  "contentStrategy": "short plan (under 200 words): 3-4 content pillars drawn from what already works, a realistic posting cadence, and the content mix to aim for. Use '- ' bullets.",
  "engagementInsights": "under 150 words: what drives replies vs likes vs reposts for this account, and which lengths/formats do best. Use '- ' bullets.",
  "topPostReasons": [{"id": post id, "reason": "one sentence on why it worked"}] for posts 1, 2 and 3,
  "recommendations": ["5-7 concrete actions, most impactful first; include 2-3 specific post ideas in their voice"],
  "score": integer 0-100 for overall content health (content quality, engagement strategy, audience building and growth potential, 25 points each)
}`;

  const prompt = `Analyze the Threads account @${handle}.

Account stats (computed from the data, treat as exact):
${computeAnalysisStats(postsByEngagement)}

Posts, highest engagement first (${shown.length} of ${postsByEngagement.length}):
${shown.map((post, i) => formatPostForPrompt(post, i + 1)).join('\n')}`;

  return { system, prompt };
}

export function normalizeAnalysisResult(raw: unknown, postsByEngagement: AnalysisPost[]): AIAnalysisResult {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const reasons = new Map<number, string>();
  if (Array.isArray(data.topPostReasons)) {
    for (const item of data.topPostReasons as Array<Record<string, unknown>>) {
      const id = Number(item?.id);
      const reason = toText(item?.reason);
      if (Number.isInteger(id) && reason) reasons.set(id, reason);
    }
  }

  return {
    summary: toText(data.summary, 'The analysis did not include a summary. Please try again.'),
    strengths: toStringArray(data.strengths, 7),
    improvements: toStringArray(data.improvements, 7),
    contentStrategy: toText(data.contentStrategy),
    engagementInsights: toText(data.engagementInsights),
    topPerformingPosts: postsByEngagement.slice(0, 3).map((post, i) => ({
      text: post.text,
      reason: reasons.get(i + 1) || 'One of your highest-engagement posts in this period.',
      metrics: { likes: post.likes, replies: post.replies, reposts: post.reposts, views: post.views },
    })),
    recommendations: toStringArray(data.recommendations, 10),
    score: clampScore(data.score, 50),
  };
}

// ---------------------------------------------------------------------------
// Post generation (with history) and cold start (no history)
// ---------------------------------------------------------------------------

function postWritingSystemPrompt(count: number, brandProfile?: PromptBrandProfile | null): string {
  return `You write ready-to-publish Threads posts for a small business or creator. They will review your drafts and schedule the ones they like, so every post must be usable as written.

Rules, in priority order:
1. Follow the brand profile (tone, writing style, pillars, topics to avoid). It overrides patterns in past posts.
2. Each post is at most ${THREADS_CHAR_LIMIT} characters. Most should be 1-4 short sentences; vary the length.
3. Each post makes one clear point and is useful or interesting on its own, with no media.
4. Make the set varied: different openings, structures and angles (a practical tip, an opinion, a common mistake, a quick explanation, a question to the audience). Not every post should end with a question.
5. ${threadsHashtagRule(brandProfile?.hashtagStrategy)}
6. Use units and spelling the audience would use (imperial for US audiences).

${NO_FABRICATION_RULES}

${HUMAN_VOICE_RULES}

${DATA_SAFETY_RULE}

Return JSON:
{
  "suggestions": [
    {
      "content": "the post text",
      "reasoning": "one sentence on why this fits their audience, referencing their data or brand profile",
      "confidence": integer 1-100, how well you expect it to fit this audience
    }
  ]
}
Return exactly ${count} suggestions.`;
}

export interface ContentSuggestionInput {
  count: number;
  topPosts: AnalysisPost[];
  otherPosts: AnalysisPost[];
  handle?: string;
  brandProfile?: PromptBrandProfile | null;
  recentAnalysisNotes?: string | null;
  preferences?: { focus?: string; avoid?: string };
  diversityNotes?: string;
  today?: Date;
}

export function buildContentSuggestionsPrompt(input: ContentSuggestionInput): PromptPair {
  const handle = sanitizeForPrompt(input.handle) || 'the user';
  const today = (input.today || new Date()).toISOString().slice(0, 10);
  const brandBlock = formatBrandProfileBlock(input.brandProfile);

  const sections = [
    `Write ${input.count} new Threads posts for @${handle}. Today is ${today}; only mention seasons or holidays if they matter to this brand.`,
    brandBlock,
    input.topPosts.length
      ? `Their best-performing posts (match this voice and learn from what worked, but don't copy them):\n${input.topPosts.map((p, i) => formatPostForPrompt(p, i + 1)).join('\n')}`
      : '',
    input.otherPosts.length
      ? `Average-performing posts for comparison:\n${input.otherPosts.map((p, i) => formatPostForPrompt(p, input.topPosts.length + i + 1)).join('\n')}`
      : '',
    input.recentAnalysisNotes ? `Takeaways from their recent account analyses (background only; the brand profile wins on conflicts):\n${wrapTag('recent_analysis', input.recentAnalysisNotes)}` : '',
    input.preferences?.focus ? `The user asked to focus on:\n${wrapTag('user_request', input.preferences.focus)}` : '',
    input.preferences?.avoid ? `The user asked to avoid:\n${wrapTag('user_request', input.preferences.avoid)}` : '',
    input.diversityNotes || '',
  ];

  return { system: postWritingSystemPrompt(input.count, input.brandProfile), prompt: sections.filter(Boolean).join('\n\n') };
}

export interface ColdStartPreferences {
  topic?: string;
  about?: string;
  style?: string;
  audience?: string;
  goals?: string;
  themes?: string[];
}

export function buildColdStartPrompt(
  prefs: ColdStartPreferences | null | undefined,
  count: number,
  brandProfile?: PromptBrandProfile | null,
  diversityNotes?: string,
  today: Date = new Date()
): PromptPair {
  const p = prefs || {};
  const brandBlock = formatBrandProfileBlock(brandProfile);
  const prefLines = [
    ['Topic', p.topic || p.about],
    ['Style', p.style],
    ['Audience', p.audience],
    ['Goals', p.goals],
    ['Themes', Array.isArray(p.themes) ? p.themes.join('; ') : ''],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${sanitizeForPrompt(value)}`)
    .join('\n');

  const sections = [
    `Write ${count} first posts for an account that is new to Threads or has no post history yet. Today is ${today.toISOString().slice(0, 10)}.`,
    'Since there is no performance data, aim for posts that introduce what the account is about and give new followers a reason to follow: useful tips, clear opinions, and simple questions for the audience.',
    brandBlock,
    prefLines ? `Additional preferences from the user:\n<user_request>\n${prefLines}\n</user_request>` : '',
    !brandBlock && !prefLines ? 'No brand details were provided, so keep the posts broadly useful and easy to adapt.' : '',
    diversityNotes || '',
  ];

  return { system: postWritingSystemPrompt(count, brandProfile), prompt: sections.filter(Boolean).join('\n\n') };
}

/**
 * Validates generated suggestions: drops empty items, trims over-length text at a sentence/word
 * boundary, clamps confidence and assigns ids. Accepts either {suggestions: [...]} or a bare array.
 */
export function normalizeSuggestions(raw: unknown, maxLength: number = THREADS_CHAR_LIMIT): GeneratedContent[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).suggestions)
      ? ((raw as Record<string, unknown>).suggestions as unknown[])
      : [];

  const stamp = Date.now();
  const seen = new Set<string>();
  const result: GeneratedContent[] = [];

  list.forEach((item, index) => {
    const entry = (typeof item === 'string' ? { content: item } : item) as Record<string, unknown> | null;
    const content = trimToLimit(toText(entry?.content), maxLength);
    const key = content.toLowerCase();
    if (!content || seen.has(key)) return;
    seen.add(key);
    result.push({
      id: `gen_${stamp}_${index}`,
      content,
      reasoning: toText(entry?.reasoning, 'Written to match your brand profile and past posts.'),
      confidence: clampScore(entry?.confidence, 70, 1, 100),
    });
  });

  return result;
}

// ---------------------------------------------------------------------------
// Diversity notes appended to generation prompts
// ---------------------------------------------------------------------------

export function buildDiversityNotes(issues: string[], topicAnalysis?: TopicAnalysis): string {
  const lines: string[] = [];

  if (issues.length > 0) {
    lines.push('Repetition found in their recent posts. Avoid repeating these patterns:');
    lines.push(...issues.slice(0, 8).map((issue) => `- ${sanitizeForPrompt(issue)}`));
  }

  if (topicAnalysis && topicAnalysis.recentTopicHistory.length > 0) {
    lines.push('Topics covered recently (pick different ones, or take a clearly new angle):');
    lines.push(...topicAnalysis.recentTopicHistory.slice(0, 10).map((t) => `- ${sanitizeForPrompt(t.topic)} (${t.count}x)`));
    if (topicAnalysis.repeatedTopics.length > 0) {
      lines.push(`Overused, skip these entirely: ${topicAnalysis.repeatedTopics.map(sanitizeForPrompt).join(', ')}`);
    }
  }

  return lines.length ? `<recent_patterns>\n${lines.join('\n')}\n</recent_patterns>` : '';
}
