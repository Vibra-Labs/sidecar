import React, { useState } from 'react';
import {
  Stack,
  Group,
  Text,
  Button,
  Textarea,
  Alert,
  Paper,
  UnstyledButton,
} from '@mantine/core';
import { IconSparkles, IconAlertCircle } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import aiTextGenerationService from '../../services/aiTextGeneration';

type AIAction = 'write' | 'improve';

export interface AIErrorInfo {
  message: string;
  canRetry: boolean;
}

interface AIPanelError extends AIErrorInfo {
  action: AIAction;
}

export interface AIAssistantPanelProps {
  postText: string;
  accountId: string | null;
  platform: string;
  onApply: (text: string) => void;
  t: TFunction;
}

/**
 * Turn an AI request error into a short message that tells the user what to do.
 * Returns { message, canRetry }.
 */
export function getAIErrorInfo(error: unknown, t: TFunction): AIErrorInfo {
  const { message: rawMessage, code } = (error || {}) as { message?: unknown; code?: unknown };
  const message = String(rawMessage || '');
  const raw = `${code || ''} ${message}`;
  if (raw.includes('FREE_TIER_CONTENT_EXHAUSTED') || raw.includes('CONTENT_LIMIT_EXCEEDED')) {
    return {
      message: t('postCreator.noCreditsMsg', { defaultValue: 'You\'ve used all your AI post credits. Upgrade to get more.' }),
      canRetry: false,
    };
  }
  if (raw.includes('BRAND_PROFILE_REQUIRED')) {
    return {
      message: t('postCreator.brandProfileRequiredMsg', { defaultValue: 'Please complete your brand profile in Settings first.' }),
      canRetry: false,
    };
  }
  if (raw.includes('AI_SERVICE_UNAVAILABLE') || raw.includes('503')) {
    return {
      message: t('postCreator.aiUnavailable', { defaultValue: 'The AI service is temporarily unavailable. Try again in a minute.' }),
      canRetry: true,
    };
  }
  // Backend messages are written for users; bare HTTP status text is not
  const isReadable = message && !message.startsWith('HTTP ') && message !== 'Network error';
  return {
    message: isReadable ? message : t('postCreator.aiFailed', { defaultValue: 'Couldn\'t generate text. Try again.' }),
    canRetry: true,
  };
}

/**
 * Optional AI help for the composer: write a post from a prompt / brand profile,
 * or suggest improved versions of the current text.
 */
export function AIAssistantPanel({ postText, accountId, platform, onApply, t }: AIAssistantPanelProps): JSX.Element {
  const [mode, setMode] = useState<'write' | null>(null);
  const [prompt, setPrompt] = useState<string>('');
  const [loadingAction, setLoadingAction] = useState<AIAction | null>(null);
  // The improve endpoint returns plain-text suggestions
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [error, setError] = useState<AIPanelError | null>(null);

  const runWrite = async (): Promise<void> => {
    setLoadingAction('write');
    setError(null);
    try {
      const result = await aiTextGenerationService.generateSinglePost(accountId, {
        prompt: prompt.trim() || undefined,
        maxLength: 500,
        includeEmojis: true,
        includeHashtags: true,
        platform,
      });
      if (!result?.post) {
        throw new Error('Empty AI response');
      }
      onApply(result.post as string);
      setPrompt('');
      setMode(null);
    } catch (err) {
      console.error('AI write failed:', err);
      setError({ ...getAIErrorInfo(err, t), action: 'write' });
    } finally {
      setLoadingAction(null);
    }
  };

  const runImprove = async (): Promise<void> => {
    setLoadingAction('improve');
    setError(null);
    setSuggestions([]);
    try {
      const result = await aiTextGenerationService.improveText(postText, {
        maxLength: 500,
        improvements: ['engagement', 'clarity', 'tone'],
        includeEmojis: true,
        includeHashtags: true,
      });
      if (!Array.isArray(result) || result.length === 0) {
        throw new Error('Empty AI response');
      }
      setSuggestions(result.slice(0, 3) as string[]);
    } catch (err) {
      console.error('AI improve failed:', err);
      setError({ ...getAIErrorInfo(err, t), action: 'improve' });
    } finally {
      setLoadingAction(null);
    }
  };

  const handleUseSuggestion = (text: string): void => {
    onApply(text);
    setSuggestions([]);
  };

  const isBusy = loadingAction !== null;

  return (
    <Stack gap="xs">
      <Group gap="xs">
        <Button
          size="xs"
          variant="default"
          leftSection={<IconSparkles size={14} />}
          onClick={() => setMode(mode === 'write' ? null : 'write')}
          disabled={isBusy}
        >
          {t('postCreator.writeWithAI', { defaultValue: 'Write with AI' })}
        </Button>
        <Button
          size="xs"
          variant="default"
          onClick={runImprove}
          loading={loadingAction === 'improve'}
          disabled={!postText.trim() || (isBusy && loadingAction !== 'improve')}
        >
          {t('postCreator.fixIt', { defaultValue: 'Improve' })}
        </Button>
      </Group>

      {mode === 'write' && (
        <Stack gap="xs">
          <Textarea
            label={t('postCreator.promptHint', { defaultValue: 'What should the post be about?' })}
            description={t('postCreator.promptOptional', { defaultValue: 'Optional. Leave empty to write from your brand profile.' })}
            placeholder={t('postCreator.promptPlaceholder', { defaultValue: 'e.g. 3 tips for staying focused when working from home' })}
            value={prompt}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setPrompt(e.currentTarget.value)}
            minRows={2}
            maxRows={4}
            autosize
          />
          <Group gap="xs">
            <Button size="xs" onClick={runWrite} loading={loadingAction === 'write'}>
              {t('postCreator.generate', { defaultValue: 'Generate' })}
            </Button>
            <Button size="xs" variant="subtle" color="gray" onClick={() => setMode(null)} disabled={isBusy}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
          </Group>
        </Stack>
      )}

      {error && (
        <Alert color="red" variant="light" icon={<IconAlertCircle size={16} />} p="xs">
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Text size="sm">{error.message}</Text>
            {error.canRetry && (
              <Button size="xs" variant="light" color="red" onClick={error.action === 'write' ? runWrite : runImprove} loading={isBusy}>
                {t('common.retry', { defaultValue: 'Retry' })}
              </Button>
            )}
          </Group>
        </Alert>
      )}

      {suggestions.length > 0 && (
        <Stack gap="xs">
          <Group justify="space-between">
            <Text size="xs" c="dimmed">
              {t('postCreator.captionSuggestions', { defaultValue: 'Click a suggestion to use it:' })}
            </Text>
            <Button size="xs" variant="subtle" color="gray" onClick={() => setSuggestions([])}>
              {t('common.close', { defaultValue: 'Close' })}
            </Button>
          </Group>
          {suggestions.map((suggestion, idx) => (
            <UnstyledButton key={idx} onClick={() => handleUseSuggestion(suggestion)}>
              <Paper p="xs" withBorder radius="md">
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{suggestion}</Text>
              </Paper>
            </UnstyledButton>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
