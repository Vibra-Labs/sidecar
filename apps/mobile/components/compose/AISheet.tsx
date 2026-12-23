import * as React from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BottomSheet, BottomSheetRef } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { ShimmerSkeleton } from '../ui/Skeleton';
import { Text } from '../ui/Text';
import { useThemeColors } from '../../hooks/useThemeColors';
import { apiService, isApiError } from '../../services/api';
import { logger } from '../../services/logger';
import { Platform } from '../../types';
import { openUrl } from '../../lib/navigation';
import { SheetBody } from './SheetBody';
import {
  AI_TONES,
  AiErrorInfo,
  MIN_POLISH_LENGTH,
  POLISH_OPTIONS,
  getAiErrorInfo,
} from './composeLogic';

type AiMode = 'write' | 'polish';

interface Quota {
  remaining: number;
  limit: number;
}

interface AISheetProps {
  accountId: string | null;
  platform: Platform;
  charLimit: number;
  currentText: string;
  /** Prefilled "Write for me" prompt (from the `prompt` route param) */
  initialPrompt?: string;
  maxHeight: number;
  /** Replace the editor text with the chosen result (the screen keeps the previous text for Undo) */
  onApply: (text: string) => void;
  onClose?: () => void;
}

interface ChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

function Chip({ label, selected, onPress }: ChipProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      className={`min-h-[44px] justify-center rounded-full px-4 ${selected ? 'bg-primary' : 'bg-muted'}`}
    >
      <Text variant="subheadline" className={`font-medium ${selected ? 'text-primary-foreground' : 'text-foreground'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** AI helper: "Write for me" (generate) and "Polish" (improve existing text). */
export const AISheet = React.forwardRef<BottomSheetRef, AISheetProps>(function AISheet(
  { accountId, platform, charLimit, currentText, initialPrompt, maxHeight, onApply, onClose },
  ref
) {
  const colors = useThemeColors();
  const innerRef = React.useRef<BottomSheetRef>(null);
  const hasText: boolean = currentText.trim().length >= MIN_POLISH_LENGTH;

  const [mode, setMode] = React.useState<AiMode>('write');
  const [prompt, setPrompt] = React.useState<string>(initialPrompt ?? '');
  const [tone, setTone] = React.useState<string | null>(null);
  const [polishIds, setPolishIds] = React.useState<string[]>([]);
  const [isLoading, setIsLoading] = React.useState<boolean>(false);
  const [results, setResults] = React.useState<string[]>([]);
  const [error, setError] = React.useState<AiErrorInfo | null>(null);
  const [quota, setQuota] = React.useState<Quota | null>(null);

  React.useEffect(() => {
    if (initialPrompt) setPrompt(initialPrompt);
  }, [initialPrompt]);

  React.useImperativeHandle(
    ref,
    () => ({
      open: (point) => {
        setResults([]);
        setError(null);
        setMode(hasText && !prompt ? 'polish' : 'write');
        innerRef.current?.open(point ?? 0.9);
      },
      close: () => innerRef.current?.close(),
      snapTo: (point) => innerRef.current?.snapTo(point),
    }),
    [hasText, prompt]
  );

  const switchMode = (next: AiMode): void => {
    setMode(next);
    setResults([]);
    setError(null);
  };

  const togglePolish = (id: string): void => {
    setPolishIds((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  };

  const handleError = (err: unknown): void => {
    logger.error('AISheet', 'AI request failed:', err);
    if (isApiError(err)) {
      setError(getAiErrorInfo(err.code, err.message));
    } else {
      setError(getAiErrorInfo(undefined, 'Something went wrong. Please try again.'));
    }
  };

  const run = async (): Promise<void> => {
    if (!accountId || isLoading) return;
    setIsLoading(true);
    setError(null);
    setResults([]);
    try {
      if (mode === 'write') {
        const generated = await apiService.generatePost({
          accountId,
          platform,
          prompt: prompt.trim() || undefined,
          tone: tone ?? undefined,
          maxLength: charLimit,
        });
        setResults(generated.text ? [generated.text] : []);
        if (generated.contentLimit > 0) setQuota({ remaining: generated.postsRemaining, limit: generated.contentLimit });
      } else {
        const improvements = POLISH_OPTIONS.filter((o) => polishIds.includes(o.id)).map((o) => o.instruction);
        const improved = await apiService.improveText({
          originalText: currentText,
          improvements: improvements.length > 0 ? improvements : undefined,
          tone: tone ?? undefined,
          maxLength: charLimit,
          platform,
        });
        setResults(improved.suggestions);
        if (improved.improvementLimit > 0 && improved.improvementsRemaining >= 0) {
          setQuota({ remaining: improved.improvementsRemaining, limit: improved.improvementLimit });
        }
      }
    } catch (err: unknown) {
      handleError(err);
    } finally {
      setIsLoading(false);
    }
  };

  const apply = (text: string): void => {
    onApply(text);
    innerRef.current?.close();
  };

  const runLabel: string = mode === 'write' ? (results.length > 0 ? 'Write another' : 'Write for me') : results.length > 0 ? 'Try again' : 'Polish';
  const polishBlocked: boolean = mode === 'polish' && !hasText;

  return (
    <BottomSheet ref={innerRef} snapPoints={[0.9]} defaultSnapPoint={0.9} onClose={onClose} keyboardAware={false}>
      <SheetBody snap={0.9} maxHeight={maxHeight}>
        <View className="mb-4 flex-row items-center gap-2">
          <Ionicons name="sparkles" size={20} color={colors.primary} />
          <Text variant="headline" className="flex-1">
            AI assistant
          </Text>
          {quota && (
            <Text variant="caption1" className="text-muted-foreground" accessibilityLabel={`${quota.remaining} of ${quota.limit} AI uses left`}>
              {quota.remaining} of {quota.limit} left
            </Text>
          )}
        </View>

        <View className="mb-4 flex-row gap-2" accessibilityRole="tablist">
          <Chip label="Write for me" selected={mode === 'write'} onPress={() => switchMode('write')} />
          <Chip label="Polish" selected={mode === 'polish'} onPress={() => switchMode('polish')} />
        </View>

        {mode === 'write' ? (
          <>
            <Text variant="overline" className="mb-2">
              What should it be about? (optional)
            </Text>
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              placeholder="e.g. a behind-the-scenes look at my morning routine"
              placeholderTextColor={colors.placeholder}
              multiline
              accessibilityLabel="What the post should be about"
              className="mb-4 min-h-[72px] rounded-control bg-muted px-3 py-3 text-[16px] text-foreground"
              style={{ textAlignVertical: 'top' }}
            />
          </>
        ) : (
          <>
            {polishBlocked && (
              <Text variant="footnote" className="mb-3 text-muted-foreground">
                Write at least a few words in the editor, then come back to polish them.
              </Text>
            )}
            <Text variant="overline" className="mb-2">
              What should change?
            </Text>
            <View className="mb-4 flex-row flex-wrap gap-2">
              {POLISH_OPTIONS.map((option) => (
                <Chip
                  key={option.id}
                  label={option.label}
                  selected={polishIds.includes(option.id)}
                  onPress={() => togglePolish(option.id)}
                />
              ))}
            </View>
          </>
        )}

        <Text variant="overline" className="mb-2">
          Tone
        </Text>
        <View className="mb-4 flex-row flex-wrap gap-2">
          {AI_TONES.map((t) => (
            <Chip key={t} label={capitalize(t)} selected={tone === t} onPress={() => setTone(tone === t ? null : t)} />
          ))}
        </View>

        <Button
          variant="filled"
          onPress={run}
          loading={isLoading}
          disabled={!accountId || polishBlocked}
          accessibilityLabel={runLabel}
        >
          {runLabel}
        </Button>

        {isLoading && (
          <View className="mt-4 gap-2" accessibilityLabel="Generating" accessibilityLiveRegion="polite">
            <ShimmerSkeleton height={16} />
            <ShimmerSkeleton height={16} width="92%" />
            <ShimmerSkeleton height={16} width="70%" />
          </View>
        )}

        {error && !isLoading && (
          <View className="mt-4 gap-3 rounded-control bg-destructive/10 p-3" accessibilityLiveRegion="polite">
            <Text variant="subheadline" className="text-destructive-text">
              {error.message}
            </Text>
            {error.ctaUrl && error.ctaLabel && (
              <Button variant="tinted" size="sm" onPress={() => openUrl(error.ctaUrl as string)}>
                {error.ctaLabel}
              </Button>
            )}
            {error.kind === 'retry' && (
              <Button variant="tinted" size="sm" onPress={run}>
                Try again
              </Button>
            )}
          </View>
        )}

        {results.length > 0 && !isLoading && (
          <View className="mt-4 gap-3">
            <Text variant="overline">Tap to use</Text>
            {results.map((text, index) => (
              <Pressable
                key={`${index}-${text.slice(0, 12)}`}
                onPress={() => apply(text)}
                accessibilityRole="button"
                accessibilityLabel={`Use this text: ${text}`}
                className="rounded-control border border-border bg-card p-3"
              >
                <Text variant="body">{text}</Text>
                <View className="mt-2 flex-row items-center justify-between">
                  <Text variant="caption1" className={text.length > charLimit ? 'text-destructive-text' : 'text-muted-foreground'}>
                    {text.length} / {charLimit}
                  </Text>
                  <Text variant="labelSmall" className="text-primary">
                    Use this
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </SheetBody>
    </BottomSheet>
  );
});
