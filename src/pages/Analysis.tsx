import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Container,
  Text,
  Button,
  Group,
  Stack,
  Skeleton,
  Modal,
  NumberInput,
} from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';

import AIAnalysisDisplay, { AnalysisContent, AnalysisMetadata } from '../components/AIAnalysisDisplay';
import { formatAnalysisDate } from '../components/AnalysisHistory';
import { getAccountLabel } from '../utils/analysisReport';
import aiAnalysisService from '../services/aiAnalysisService';
import apiService from '../services/api';
import analyticsService from '../services/analyticsService';
import threadsApiService from '../services/threadsApi';
import { useBilling } from '../contexts/BillingContext';
import { useAuth } from '../contexts/AuthContext';
import { useAccount } from '../contexts/AccountContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import type { GeneratedPostInput } from '../services/api';

interface ReportMetadata extends AnalysisMetadata {
  accountId?: string;
}

/** A history entry as returned by the analysis history endpoint. */
interface AnalysisHistoryEntry {
  id: string;
  analysis?: AnalysisContent | null;
  postsAnalyzed?: number;
  createdAt?: string | number;
  accountId?: string;
}

interface GenerateWithContentResult {
  generatedContent?: GeneratedPostInput[];
}

const Analysis = (): JSX.Element => {
  const { analysisId } = useParams<{ analysisId: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { isPremium } = useBilling();
  const { currentUser } = useAuth();
  const { accounts, selectedAccountId } = useAccount();
  const { selectedSetId } = useBrandSets();
  const [analysis, setAnalysis] = useState<AnalysisContent | null>(null);
  const [metadata, setMetadata] = useState<ReportMetadata | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [generateModalOpen, setGenerateModalOpen] = useState<boolean>(false);
  const [postsToGenerate, setPostsToGenerate] = useState<number | string>(5);
  const [generating, setGenerating] = useState<boolean>(false);

  // Prefer the selected account, then the analysis' account, then the first connected account
  const resolveAccountId = async (analysisAccountId: string | undefined): Promise<void> => {
    try {
      const accountsData = await threadsApiService.getAccounts();
      const accounts = accountsData?.accounts || [];
      if (selectedAccountId && accounts.some((acc) => acc.accountId === selectedAccountId)) {
        setAccountId(selectedAccountId);
      } else if (accounts.some((acc) => acc.accountId === analysisAccountId)) {
        setAccountId(analysisAccountId ?? null);
      } else if (accounts.length > 0) {
        setAccountId(accounts[0].accountId);
      }
    } catch (err) {
      console.warn('Failed to load accounts:', err);
    }
  };

  const loadAnalysis = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await aiAnalysisService.getAnalysisHistory(50);
      const history = (result?.history || []) as AnalysisHistoryEntry[];
      const item = history.find((entry) => entry.id === analysisId);
      if (!item || !item.analysis) {
        setError(t('analysis.report.notFound', 'This analysis could not be found. It may have been deleted.'));
        return;
      }
      setAnalysis(item.analysis);
      setMetadata({
        postsAnalyzed: item.postsAnalyzed,
        generatedAt: item.createdAt,
        accountId: item.accountId,
      });
      await resolveAccountId(item.accountId);
    } catch (err) {
      console.error('Failed to load analysis:', err);
      setError((err as Error).message || t('analysis.report.loadFailed', 'Could not load this analysis.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisId]);

  const handleGenerateContent = async (): Promise<void> => {
    setGenerateModalOpen(false);
    setGenerating(true);
    try {
      if (!accountId) {
        throw new Error('Connect an account before generating posts.');
      }
      // NumberInput may hand back a string; the service receives it as-is, as before
      const result = (await aiAnalysisService.generateAIAnalysisWithContent(
        accountId, postsToGenerate as number, {}, selectedSetId
      )) as GenerateWithContentResult;
      await apiService.saveGeneratedPosts(result.generatedContent || [], {
        userId: currentUser?.uid,
        accountId,
      });
      const count = (result.generatedContent?.length || postsToGenerate) as number;
      analyticsService.trackContentGeneration(count, 'ai_generated_from_analysis', true);
      notifications.show({
        title: 'Post ideas ready',
        message: `${count} ideas were added to your Queue.`,
        color: 'green',
      });
      navigate('/app/queue', { state: { switchToGenerated: true } });
    } catch (err) {
      console.error('Content generation error:', err);
      notifications.show({
        title: 'Generation failed',
        message: (err as Error).message || 'Please try again.',
        color: 'red',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleUpgradeClick = (): void => {
    analyticsService.trackUpgradePrompt('analysis_generate_content');
    navigate('/app/upgrade');
  };

  const handleGenerateClick = (): void => {
    analyticsService.trackButtonClick('generate_content_from_analysis');
    setGenerateModalOpen(true);
  };

  const backLink = (
    <Link to="/app/analytics" className="sc-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
      <IconArrowLeft size={14} aria-hidden="true" />
      {t('analysis.report.back', 'Analytics')}
    </Link>
  );

  if (loading) {
    return (
      <Container size="md" px={0}>
        <Stack gap={24}>
          <Skeleton height={16} width={90} />
          <div>
            <Skeleton height={34} width={220} />
            <Skeleton height={18} width={280} mt={8} />
          </div>
          <Skeleton height={140} radius={16} />
          <Skeleton height={200} radius={16} />
        </Stack>
      </Container>
    );
  }

  if (error || !analysis) {
    return (
      <Container size="md" px={0}>
        <Stack gap={24}>
          {backLink}
          <div className="sc-empty">
            <Stack align="center" gap="sm">
              <Text fz={16} fw={600} style={{ color: 'var(--ink)' }}>
                {t('analysis.report.errorTitle', 'Could not open this analysis')}
              </Text>
              <Text fz={15} ta="center" style={{ color: 'var(--ink-muted)' }}>{error}</Text>
              <Group gap="sm" justify="center">
                <Button variant="default" onClick={loadAnalysis}>{t('analysis.report.retry', 'Retry')}</Button>
                <Button onClick={() => navigate('/app/analytics')}>
                  {t('analysis.report.backToAnalytics', 'Back to Analytics')}
                </Button>
              </Group>
            </Stack>
          </div>
        </Stack>
      </Container>
    );
  }

  const actions = isPremium ? (
    <Button
      onClick={handleGenerateClick}
      loading={generating}
      disabled={!accountId}
      title={accountId ? undefined : t('analysis.report.connectFirst', 'Connect an account first')}
    >
      {t('analysis.generatePosts', 'Generate posts from this')}
    </Button>
  ) : (
    <Button variant="light" onClick={handleUpgradeClick}>
      {t('analysis.upgradeToGenerate', 'Upgrade to generate posts')}
    </Button>
  );

  const accountLabel = getAccountLabel(accounts, metadata?.accountId);
  const metaLine = [
    formatAnalysisDate(metadata?.generatedAt),
    accountLabel,
    typeof metadata?.postsAnalyzed === 'number'
      && t('analysis.report.postsAnalyzed', { defaultValue: '{{count}} posts analyzed', count: metadata.postsAnalyzed }),
  ].filter(Boolean).join(' · ');

  return (
    <Container size="md" px={0}>
      <Stack gap={24}>
        <Stack gap={12}>
          {backLink}
          <Group justify="space-between" align="flex-end" wrap="wrap" gap={16}>
            <div style={{ minWidth: 0 }}>
              <Text component="h1" m={0} fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em', color: 'var(--ink)' }}>
                {t('analysis.report.title', 'AI analysis')}
              </Text>
              {metaLine && (
                <Text m={0} mt={4} fz={15} lh="22px" style={{ color: 'var(--ink-muted)' }}>{metaLine}</Text>
              )}
            </div>
            {actions}
          </Group>
        </Stack>

        <AIAnalysisDisplay
          analysis={analysis}
          metadata={metadata}
          locked={!isPremium}
          onUnlock={handleUpgradeClick}
          layout="report"
        />
      </Stack>

      <Modal
        opened={generateModalOpen}
        onClose={() => setGenerateModalOpen(false)}
        title={t('analysis.report.generateTitle', 'Generate posts from this analysis')}
        centered
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            {t('analysis.report.generateHint', 'New post ideas are saved to your Queue so you can edit and schedule them.')}
          </Text>
          <NumberInput
            label={t('analysis.report.numberOfPosts', 'Number of posts')}
            value={postsToGenerate}
            onChange={setPostsToGenerate}
            min={1}
            max={20}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setGenerateModalOpen(false)}>{t('common.cancel', 'Cancel')}</Button>
            <Button onClick={handleGenerateContent} loading={generating}>{t('analysis.report.generate', 'Generate')}</Button>
          </Group>
        </Stack>
      </Modal>
    </Container>
  );
};

export default Analysis;
