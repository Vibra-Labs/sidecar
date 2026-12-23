import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Container,
  Text,
  Button,
  Group,
  Stack,
  Skeleton,
  TextInput,
  Select,
} from '@mantine/core';
import { IconArrowLeft, IconSearch } from '@tabler/icons-react';
import aiAnalysisService from '../services/aiAnalysisService';
import PremiumGate from '../components/PremiumGate';
import { formatAnalysisDate, getAnalysisPreview, AnalysisHistoryItem } from '../components/AnalysisHistory';
import { useAccount } from '../contexts/AccountContext';
import { getAccountLabel } from '../utils/analysisReport';

type SortOrder = 'newest' | 'oldest';

/** A history entry as shown in the full list. */
interface AnalysisListItem extends AnalysisHistoryItem {
  accountId?: string;
  analysis?: Record<string, unknown> | null;
}

// All text in an analysis, for search. Works whether fields are strings or arrays.
const getSearchText = (analysis: AnalysisListItem['analysis']): string =>
  ['summary', 'strengths', 'improvements', 'recommendations', 'contentStrategy', 'engagementInsights']
    .map((key) => analysis?.[key])
    .flat()
    .filter((value) => typeof value === 'string')
    .join(' ')
    .toLowerCase();

const AllAnalyses = (): JSX.Element => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { accounts } = useAccount();
  const [analyses, setAnalyses] = useState<AnalysisListItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOrder>('newest');

  const loadAllAnalyses = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await aiAnalysisService.getAnalysisHistory(50);
      setAnalyses(Array.isArray(result?.history) ? (result.history as AnalysisListItem[]) : []);
    } catch (err) {
      console.error('Failed to load analysis history:', err);
      setError((err as Error).message || 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllAnalyses();
  }, []);

  const visibleAnalyses = useMemo((): AnalysisListItem[] => {
    const term = searchTerm.trim().toLowerCase();
    const filtered = term ? analyses.filter((item) => getSearchText(item.analysis).includes(term)) : analyses;
    const direction = sortBy === 'oldest' ? 1 : -1;
    return [...filtered].sort((a, b) => direction * (new Date(a.createdAt as string | number).getTime() - new Date(b.createdAt as string | number).getTime()));
  }, [analyses, searchTerm, sortBy]);

  const latestId = analyses[0]?.id;

  return (
    <PremiumGate feature="Analysis history">
      <Container size="md" px={0}>
        <Stack gap={24}>
          <Stack gap={12}>
            <Link to="/app/analytics" className="sc-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
              <IconArrowLeft size={14} aria-hidden="true" />
              {t('analysis.report.back', 'Analytics')}
            </Link>
            <div>
              <Text component="h1" m={0} fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em', color: 'var(--ink)' }}>
                {t('analysis.all.title', 'Past AI analyses')}
              </Text>
              <Text m={0} mt={4} fz={15} lh="22px" style={{ color: 'var(--ink-muted)' }}>
                {t('analysis.all.subtitle', "Every AI analysis you've run, newest first.")}
              </Text>
            </div>
          </Stack>

          <Group gap="sm" wrap="wrap">
            <TextInput
              placeholder={t('analysis.all.search', 'Search analyses')}
              aria-label={t('analysis.all.search', 'Search analyses')}
              leftSection={<IconSearch size={16} />}
              value={searchTerm}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchTerm(e.currentTarget.value)}
              style={{ flex: '1 1 200px', minWidth: 0 }}
            />
            <Select
              value={sortBy}
              onChange={(value: string | null) => setSortBy((value as SortOrder | null) || 'newest')}
              aria-label={t('analysis.all.sort', 'Sort')}
              data={[
                { value: 'newest', label: t('analysis.all.newest', 'Newest first') },
                { value: 'oldest', label: t('analysis.all.oldest', 'Oldest first') },
              ]}
              w={150}
              allowDeselect={false}
            />
          </Group>

          {loading && (
            <Stack gap={12}>
              {[1, 2, 3, 4].map((i) => <Skeleton key={i} height={84} radius={16} />)}
            </Stack>
          )}

          {!loading && error && (
            <div className="sc-card" style={{ padding: 20 }}>
              <Group justify="space-between" wrap="wrap" gap="sm">
                <Text fz={15} style={{ color: 'var(--danger)' }}>
                  {t('analysis.all.loadFailed', 'Could not load analyses:')} {error}
                </Text>
                <Button variant="default" onClick={loadAllAnalyses}>{t('analysis.report.retry', 'Retry')}</Button>
              </Group>
            </div>
          )}

          {!loading && !error && visibleAnalyses.length === 0 && (
            <div className="sc-empty">
              <Stack align="center" gap="sm">
                <Text fz={16} fw={600} style={{ color: 'var(--ink)' }}>
                  {searchTerm
                    ? t('analysis.all.noMatchesTitle', 'No matching analyses')
                    : t('analysis.all.emptyTitle', 'No analyses yet')}
                </Text>
                <Text fz={15} ta="center" style={{ color: 'var(--ink-muted)' }}>
                  {searchTerm
                    ? t('analysis.all.noMatchesText', 'Try a different search term.')
                    : t('analysis.all.emptyText', 'Run an AI analysis from Analytics to get feedback on your posts.')}
                </Text>
                {searchTerm ? (
                  <Button variant="default" onClick={() => setSearchTerm('')}>
                    {t('analysis.all.clearSearch', 'Clear search')}
                  </Button>
                ) : (
                  <Button onClick={() => navigate('/app/analytics')}>
                    {t('analysis.all.goToAnalytics', 'Go to Analytics')}
                  </Button>
                )}
              </Stack>
            </div>
          )}

          {!loading && !error && visibleAnalyses.length > 0 && (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {visibleAnalyses.map((item) => {
                const meta = [formatAnalysisDate(item.createdAt), getAccountLabel(accounts, item.accountId)]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <li key={item.id}>
                    <Link
                      to={`/app/analysis/${item.id}`}
                      className="sc-card"
                      style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 20, color: 'inherit', textDecoration: 'none' }}
                    >
                      <Group justify="space-between" wrap="nowrap" gap="sm">
                        <Text fz={13} lh="16px" fw={550} truncate style={{ minWidth: 0, color: 'var(--ink-muted)' }}>
                          {meta}
                        </Text>
                        {item.id === latestId ? (
                          <span className="sc-badge sc-badge-accent" style={{ flex: 'none' }}>
                            {t('analysis.all.latest', 'Latest')}
                          </span>
                        ) : typeof item.postsAnalyzed === 'number' && (
                          <span className="sc-badge sc-badge-plain" style={{ flex: 'none' }}>
                            {t('analysis.all.postsCount', { defaultValue: '{{count}} posts', count: item.postsAnalyzed })}
                          </span>
                        )}
                      </Group>
                      <Text fz={15} lh="22px" lineClamp={2} style={{ color: 'var(--ink)' }}>
                        {getAnalysisPreview(item.analysis) || t('analysis.all.noSummary', 'No summary')}
                      </Text>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Stack>
      </Container>
    </PremiumGate>
  );
};

export default AllAnalyses;
