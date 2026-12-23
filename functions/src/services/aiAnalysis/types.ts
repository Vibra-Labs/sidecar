/**
 * AI Analysis Types
 *
 * Shared types and interfaces for AI analysis functionality.
 */

export interface AIAnalysisResult {
  summary: string;
  strengths: string[];
  improvements: string[];
  contentStrategy: string;
  engagementInsights: string;
  topPerformingPosts: {
    text: string;
    reason: string;
    metrics: { likes: number; replies: number; reposts: number; views: number };
  }[];
  recommendations: string[];
  score: number; // 0-100
}

export interface UsageRecord {
  userId: string;
  type: string; // 'analysis' or 'content_generation'
  count: number;
  lastUsed: Date;
}

export interface GeneratedContent {
  id: string;
  content: string;
  reasoning: string;
  confidence: number; // 1-100
  suggestedTiming?: string;
  topics?: string[];
  embedding?: number[];
}

export interface ContentWithMetadata {
  content: string;
  timestamp: Date;
  embedding?: number[];
  topics?: string[];
  source: 'scheduled' | 'generated' | 'published';
  docRef?: any; // Firestore doc reference for auto-embedding
  collectionName?: string; // Collection name for logging
}

export interface SemanticSimilarityResult {
  isSimilar: boolean;
  similarityScore: number; // 0-1
  matchedContent?: string;
  matchedSource?: string;
}

export interface TopicAnalysis {
  topics: string[];
  recentTopicHistory: { topic: string; count: number; lastUsed: Date }[];
  repeatedTopics: string[];
}

export type AIProvider = 'gemini' | 'openai';

export interface UsageLimitResult {
  allowed: boolean;
  remaining: number;
  used: number;
  limit: number;
  periodEnd?: string;
}

export interface ReservationResult {
  reserved: boolean;
  used: number;
  remaining: number;
  limit: number;
  periodEnd: string;
}

// Constants
export const SEMANTIC_SIMILARITY_THRESHOLD = 0.85; // 85% similar = too similar
export const TOPIC_REPEAT_WINDOW_DAYS = 14; // Don't repeat topics within 14 days
