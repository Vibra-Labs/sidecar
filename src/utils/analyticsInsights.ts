// Pure helpers for the Analytics page: per-network totals, rankings, AI summary and CSV rows.
import { getPlatformName } from '../components/PlatformMark';

/** Date-like value as stored on posts (ISO string, epoch ms or Date). */
export type DateInput = string | number | Date;

/** The parts of a published post these helpers read. Metric values may arrive as strings. */
export interface MetricPost {
  metrics?: Record<string, unknown> | null;
  channelType?: string;
  publishedAt?: DateInput | null;
  accountHandle?: string;
  text?: string;
  url?: string;
  permalink?: string;
}

const NETWORK_METRICS = ['views', 'likes', 'replies', 'reposts'] as const;
const DEFAULT_SENTENCE_LENGTH = 220;

export interface NetworkBreakdownRow {
  channelType: string;
  posts: number;
  views: number;
  likes: number;
  replies: number;
  reposts: number;
  engagements: number;
}

// A type alias (not an interface) so rows can be passed straight to downloadCSV.
export type PostCsvRow = {
  date: DateInput;
  network: string;
  account: string;
  text: string;
  views: number;
  likes: number;
  replies: number;
  reposts: number;
  engagements: number;
  url: string;
};

export const getEngagements = (post: MetricPost): number =>
  Number(post.metrics?.likes || 0) + Number(post.metrics?.replies || 0) + Number(post.metrics?.reposts || 0);

export const getPostMetric = (post: MetricPost, metric: string): number =>
  metric === 'engagements' ? getEngagements(post) : Number(post.metrics?.[metric] || 0);

// Totals per network (channelType), busiest network first
export function getNetworkBreakdown(posts: MetricPost[]): NetworkBreakdownRow[] {
  const byNetwork: Record<string, NetworkBreakdownRow> = {};
  posts.forEach((post) => {
    const channelType = post.channelType || 'threads';
    if (!byNetwork[channelType]) {
      byNetwork[channelType] = { channelType, posts: 0, views: 0, likes: 0, replies: 0, reposts: 0, engagements: 0 };
    }
    const row = byNetwork[channelType];
    row.posts += 1;
    NETWORK_METRICS.forEach((metric) => {
      row[metric] += getPostMetric(post, metric);
    });
    row.engagements += getEngagements(post);
  });
  return Object.values(byNetwork).sort((a, b) => b.engagements - a.engagements || b.posts - a.posts);
}

export const rankTopPosts = <T extends MetricPost>(posts: T[], metric: string = 'engagements'): T[] =>
  [...posts].sort((a, b) => getPostMetric(b, metric) - getPostMetric(a, metric));

// First sentence of an AI summary as plain text, shortened if it runs long
export function getFirstSentence(text: unknown, maxLength: number = DEFAULT_SENTENCE_LENGTH): string {
  if (typeof text !== 'string') return '';
  const plain = text
    .replace(/^#+\s*summary\s*$/gim, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const match = plain.match(/^.+?[.!?](?=\s|$)/);
  const sentence = match ? match[0] : plain;
  if (sentence.length <= maxLength) return sentence;
  return `${sentence.slice(0, maxLength).replace(/\s+\S*$/, '')}…`;
}

export const toPostsCsvRows = (posts: MetricPost[]): PostCsvRow[] =>
  posts.map((post) => ({
    date: post.publishedAt || '',
    network: getPlatformName(post.channelType),
    account: post.accountHandle || '',
    text: post.text || '',
    views: getPostMetric(post, 'views'),
    likes: getPostMetric(post, 'likes'),
    replies: getPostMetric(post, 'replies'),
    reposts: getPostMetric(post, 'reposts'),
    engagements: getEngagements(post),
    url: post.url || post.permalink || '',
  }));
