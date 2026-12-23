import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Text,
  Title,
  Stack,
  Group,
  Button,
  Skeleton,
  UnstyledButton,
} from '@mantine/core';
import aiAnalysisService from '../services/aiAnalysisService';
import { getAppLocale } from '../utils/locale';

const PREVIEW_COUNT = 5;

/** One saved analysis as returned by the history endpoint. */
export interface AnalysisHistoryItem {
  id: string;
  createdAt?: string | number;
  postsAnalyzed?: number;
  analysis?: { summary?: unknown } | null;
}

export type AnalysisDateInput = string | number | Date | null | undefined;

export const formatAnalysisDate = (value: AnalysisDateInput): string => {
  // Missing values fall through to Date's own parsing, as before
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(getAppLocale(), { year: 'numeric', month: 'short', day: 'numeric' });
};

// Strip markdown so the preview reads as one plain sentence
export const getAnalysisPreview = (analysis: AnalysisHistoryItem['analysis']): string => {
  const summary = typeof analysis?.summary === 'string' ? analysis.summary : '';
  return summary.replace(/\*\*/g, '').replace(/^#+\s*/gm, '').replace(/\s+/g, ' ').trim();
};

/**
 * AnalysisHistory - short list of past AI analyses with a link to the full list.
 */
const AnalysisHistory = (): JSX.Element => {
  const navigate = useNavigate();
  const [history, setHistory] = useState<AnalysisHistoryItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await aiAnalysisService.getAnalysisHistory(20);
      setHistory(Array.isArray(result?.history) ? (result.history as AnalysisHistoryItem[]) : []);
    } catch (err) {
      console.error('Failed to load analysis history:', err);
      setError((err as Error).message || 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  return (
    <section className="sc-card" style={{ padding: 20 }}>
      <Group justify="space-between" mb="sm">
        <Title order={2} fz={16} lh="24px" fw={600}>Past AI analyses</Title>
        {history.length > PREVIEW_COUNT && (
          <Button variant="subtle" size="xs" onClick={() => navigate('/app/analytics/all-analyses')}>
            View all ({history.length})
          </Button>
        )}
      </Group>

      {loading && (
        <Stack gap="xs">
          {[1, 2, 3].map((i) => <Skeleton key={i} height={44} radius="sm" />)}
        </Stack>
      )}

      {!loading && error && (
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Text size="sm" c="red">Could not load past analyses: {error}</Text>
          <Button size="xs" variant="default" onClick={loadHistory}>Retry</Button>
        </Group>
      )}

      {!loading && !error && history.length === 0 && (
        <Text size="sm" c="dimmed">No analyses yet. Your AI analyses will be listed here once you run one.</Text>
      )}

      {!loading && !error && history.length > 0 && (
        <Stack gap={0}>
          {history.slice(0, PREVIEW_COUNT).map((item) => (
            <UnstyledButton
              key={item.id}
              component={Link}
              to={`/app/analysis/${item.id}`}
              py="xs"
              style={{ borderTop: '1px solid var(--line)' }}
            >
              <Group justify="space-between" wrap="nowrap" gap="sm">
                <Text size="sm" lineClamp={1} style={{ flex: 1, minWidth: 0 }}>
                  {getAnalysisPreview(item.analysis) || 'AI analysis'}
                </Text>
                <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                  {formatAnalysisDate(item.createdAt)}
                  {typeof item.postsAnalyzed === 'number' ? ` · ${item.postsAnalyzed} posts` : ''}
                </Text>
              </Group>
            </UnstyledButton>
          ))}
        </Stack>
      )}
    </section>
  );
};

export default AnalysisHistory;
