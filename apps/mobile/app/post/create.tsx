import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform as RNPlatform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';

import { useAccount } from '../../contexts/AccountContext';
import { useHaptics, useToast } from '../../hooks';
import { useThemeColors } from '../../hooks/useThemeColors';
import { apiService, getErrorMessage } from '../../services/api';
import { deleteDraft, getDraft, saveDraft } from '../../services/drafts';
import { logger } from '../../services/logger';
import { UploadResult } from '../../services/media';
import { getPlatformLimit } from '../../lib/platformLimits';
import { Platform, PlatformLimitsMap, ScheduledPostStatus, ThreadsAccount } from '../../types';
import { AccountSwitcher } from '../../components/AccountSwitcher';
import { MediaPicker } from '../../components/MediaLibrary/MediaPicker';
import { BottomSheetRef } from '../../components/ui/BottomSheet';
import { ErrorState } from '../../components/ui/ErrorState';
import { PlatformIcon, PLATFORM_LABELS, toPlatformKey } from '../../components/ui/PlatformIcon';
import { ShimmerSkeleton } from '../../components/ui/Skeleton';
import { SuccessBurst } from '../../components/ui/SuccessBurst';
import { Text } from '../../components/ui/Text';
import { AISheet } from '../../components/compose/AISheet';
import { ComposeToolbar } from '../../components/compose/ComposeToolbar';
import { MediaStrip } from '../../components/compose/MediaStrip';
import { PostPreview } from '../../components/compose/PostPreview';
import { ScheduleSheet } from '../../components/compose/ScheduleSheet';
import {
  formatScheduleChip,
  formatScheduledMessage,
  getActionLabel,
  getCharInfo,
  getSubmitBlocker,
  isSameMinute,
} from '../../components/compose/composeLogic';

type LoadState = 'ready' | 'loading' | 'error';

interface InitialSnapshot {
  text: string;
  mediaCount: number;
  scheduledFor: Date | null;
}

interface ComposeParams {
  editId?: string | string[];
  draftId?: string | string[];
  scheduledFor?: string | string[];
  prompt?: string | string[];
}

const AUTOSAVE_DELAY_MS = 1000;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseDate(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export default function CreatePostScreen() {
  const params = useLocalSearchParams() as ComposeParams;
  const editId: string | undefined = firstParam(params.editId);
  const draftIdParam: string | undefined = firstParam(params.draftId);
  const scheduledForParam: string | undefined = firstParam(params.scheduledFor);
  const promptParam: string | undefined = firstParam(params.prompt);
  const isEdit: boolean = Boolean(editId);

  const colors = useThemeColors();
  const haptics = useHaptics();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const headerHeight: number = useHeaderHeight();
  const { accounts, selectedAccount } = useAccount();

  // Editor state
  const [text, setText] = useState<string>('');
  const [media, setMedia] = useState<UploadResult[]>([]);
  const [existingMedia, setExistingMedia] = useState<string[]>([]);
  const [scheduledFor, setScheduledFor] = useState<Date | null>(() => {
    const parsed = parseDate(scheduledForParam);
    return parsed && parsed.getTime() > Date.now() ? parsed : null;
  });
  const [accountId, setAccountId] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState<boolean>(false);

  // Screen state
  const [loadState, setLoadState] = useState<LoadState>(isEdit || draftIdParam ? 'loading' : 'ready');
  const [loadError, setLoadError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [burst, setBurst] = useState<{ visible: boolean; message: string }>({ visible: false, message: '' });
  const [showMediaPicker, setShowMediaPicker] = useState<boolean>(false);
  const [showAccountSwitcher, setShowAccountSwitcher] = useState<boolean>(false);
  const [rootHeight, setRootHeight] = useState<number>(0);
  const [remoteLimits, setRemoteLimits] = useState<PlatformLimitsMap | null>(null);
  const [reloadKey, setReloadKey] = useState<number>(0);

  // Refs
  const inputRef = useRef<TextInput>(null);
  const aiSheetRef = useRef<BottomSheetRef>(null);
  const timeSheetRef = useRef<BottomSheetRef>(null);
  const activeSheetRef = useRef<BottomSheetRef | null>(null);
  const initialRef = useRef<InitialSnapshot>({ text: '', mediaCount: 0, scheduledFor: null });
  const draftIdRef = useRef<string | undefined>(draftIdParam);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const draftsLockedRef = useRef<boolean>(false);
  const loadedStatusRef = useRef<ScheduledPostStatus | null>(null);

  // Derived
  const activeAccount: ThreadsAccount | null =
    accounts.find((a) => a.id === accountId) ?? (isEdit ? null : selectedAccount);
  const platform: Platform = activeAccount?.platform ?? 'threads';
  const platformKey = toPlatformKey(platform);
  const limitInfo = getPlatformLimit(platform, remoteLimits);
  const charLimit: number = limitInfo.charLimit;
  const charInfo = getCharInfo(text.length, charLimit);
  const mediaUrls: string[] = isEdit ? existingMedia : media.map((m) => m.url);
  const hasMedia: boolean = mediaUrls.length > 0;
  const hasContent: boolean = text.trim().length > 0 || hasMedia;
  const isDirty: boolean =
    text !== initialRef.current.text ||
    media.length !== initialRef.current.mediaCount ||
    (isEdit && !isSameMinute(scheduledFor, initialRef.current.scheduledFor));
  const needsReauth: boolean = Boolean(activeAccount?.needsReauth);

  const blocker: string | null = useMemo(
    () =>
      needsReauth
        ? 'Reconnect this account in Settings to post'
        : getSubmitBlocker({
            text,
            hasAccount: Boolean(activeAccount),
            isOverLimit: charInfo.status === 'over',
            requiresMedia: limitInfo.requiresMedia,
            hasMedia,
            isSubmitting,
            isEdit,
            scheduledFor,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, activeAccount, charInfo.status, limitInfo.requiresMedia, hasMedia, isSubmitting, isEdit, scheduledFor, needsReauth]
  );

  // -------------------------------------------------------------------------
  // Loading: platform limits, scheduled post (edit) or draft
  // -------------------------------------------------------------------------

  useEffect(() => {
    apiService
      .getPlatformLimits()
      .then(setRemoteLimits)
      .catch((error: unknown) => logger.error('Compose', 'Failed to load platform limits, using defaults:', error));
  }, []);

  useEffect(() => {
    if (!editId && !draftIdParam) return;
    let cancelled = false;

    const load = async (): Promise<void> => {
      setLoadState('loading');
      try {
        if (editId) {
          const post = await apiService.getScheduledPost(editId);
          if (cancelled) return;
          if (!post) {
            setLoadError('This scheduled post could not be found. It may have already been published.');
            setLoadState('error');
            return;
          }
          const when = parseDate(post.scheduledFor);
          setText(post.content);
          setScheduledFor(when);
          setExistingMedia((post.media ?? []).map((m) => m.url));
          setAccountId(post.accountId);
          loadedStatusRef.current = post.status;
          initialRef.current = { text: post.content, mediaCount: 0, scheduledFor: when };
        } else if (draftIdParam) {
          const draft = await getDraft(draftIdParam);
          if (cancelled) return;
          if (draft) {
            setText(draft.text);
            setMedia(draft.mediaUris.map((url) => ({ url, path: '', width: 0, height: 0 })));
            setAccountId(draft.accountId);
            initialRef.current = { text: draft.text, mediaCount: draft.mediaUris.length, scheduledFor: null };
          } else {
            draftIdRef.current = undefined;
            toast.info('Draft not found', 'Starting a new post instead.');
          }
        }
        setLoadState('ready');
      } catch (error: unknown) {
        logger.error('Compose', 'Failed to load post for composer:', error);
        if (cancelled) return;
        setLoadError(getErrorMessage(error, 'Could not load this post.'));
        setLoadState('error');
      }
    };

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, draftIdParam, reloadKey]);

  // Open the AI sheet when launched with a prompt
  useEffect(() => {
    if (!promptParam || loadState !== 'ready') return;
    const timer = setTimeout(() => openSheet(aiSheetRef), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptParam, loadState]);

  // -------------------------------------------------------------------------
  // Draft auto-save (new posts only), serialized so delete-after-send cannot race a save
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (isEdit || loadState !== 'ready' || !isDirty) return;
    if (!hasContent && !draftIdRef.current) return;

    const timer = setTimeout(() => {
      saveChainRef.current = saveChainRef.current.then(async () => {
        if (draftsLockedRef.current) return;
        try {
          if (!hasContent) {
            // Content was cleared: drop the saved draft instead of keeping a ghost
            if (draftIdRef.current) await deleteDraft(draftIdRef.current);
            draftIdRef.current = undefined;
            return;
          }
          const saved = await saveDraft({
            id: draftIdRef.current,
            text,
            mediaUris: media.map((m) => m.url),
            accountId: activeAccount?.id ?? null,
            platform: activeAccount?.platform ?? null,
          });
          draftIdRef.current = saved.id;
        } catch (error: unknown) {
          logger.error('Compose', 'Draft auto-save failed:', error);
        }
      });
    }, AUTOSAVE_DELAY_MS);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, media, activeAccount?.id, isEdit, loadState]);

  /** Stops auto-save, waits for any in-flight save, then optionally deletes the draft. */
  const settleDraft = useCallback(async (shouldDelete: boolean): Promise<void> => {
    draftsLockedRef.current = true;
    await saveChainRef.current;
    if (shouldDelete && draftIdRef.current) {
      try {
        await deleteDraft(draftIdRef.current);
      } catch (error: unknown) {
        logger.error('Compose', 'Failed to delete draft:', error);
      }
    }
  }, []);

  // -------------------------------------------------------------------------
  // Sheets
  // -------------------------------------------------------------------------

  const openSheet = (ref: React.RefObject<BottomSheetRef | null>): void => {
    Keyboard.dismiss();
    activeSheetRef.current = ref.current;
    ref.current?.open();
  };

  const handleSheetClosed = useCallback((): void => {
    activeSheetRef.current = null;
    setTimeout(() => inputRef.current?.focus(), 100);
  }, []);

  const handleApplyAiText = (next: string): void => {
    const previous: string = text;
    setText(next);
    haptics.lightImpact();
    toast.show({
      title: 'Text replaced',
      variant: 'info',
      duration: 6000,
      action: { label: 'Undo', onPress: () => setText(previous) },
    });
  };

  // -------------------------------------------------------------------------
  // Closing
  // -------------------------------------------------------------------------

  const handleClose = useCallback((): void => {
    haptics.lightImpact();

    if (isEdit) {
      if (!isDirty) {
        router.back();
        return;
      }
      Alert.alert('Discard changes?', 'Your edits to this scheduled post will be lost.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard changes', style: 'destructive', onPress: () => router.back() },
      ]);
      return;
    }

    if (!hasContent || (!isDirty && draftIdRef.current)) {
      // Nothing worth asking about (empty, or an untouched draft that is already saved).
      // An emptied draft is deleted so it doesn't linger as a blank entry.
      settleDraft(!hasContent).finally(() => router.back());
      return;
    }

    const existingDraft: boolean = Boolean(draftIdRef.current);
    Alert.alert(
      'Save as draft?',
      existingDraft
        ? 'Save your changes to this draft, or delete the draft for good.'
        : 'Keep this post in Drafts to finish later, or discard it for good.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            settleDraft(true).finally(() => router.back());
          },
        },
        {
          text: 'Save draft',
          onPress: () => {
            draftsLockedRef.current = true;
            saveChainRef.current
              .then(() =>
                saveDraft({
                  id: draftIdRef.current,
                  text,
                  mediaUris: media.map((m) => m.url),
                  accountId: activeAccount?.id ?? null,
                  platform: activeAccount?.platform ?? null,
                })
              )
              .then(() => toast.success('Draft saved'))
              .catch((error: unknown) => {
                logger.error('Compose', 'Failed to save draft:', error);
                toast.error('Could not save draft');
              })
              .finally(() => router.back());
          },
        },
      ]
    );
  }, [isEdit, isDirty, hasContent, text, media, activeAccount, haptics, settleDraft, toast]);

  // Android hardware back: close an open sheet first, otherwise run the discard flow
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeSheetRef.current) {
        activeSheetRef.current.close();
        return true;
      }
      handleClose();
      return true;
    });
    return () => subscription.remove();
  }, [handleClose]);

  // -------------------------------------------------------------------------
  // Submit
  // -------------------------------------------------------------------------

  const handleBurstDone = useCallback((): void => {
    setBurst((prev) => ({ ...prev, visible: false }));
    router.back();
  }, []);

  const handleSubmit = async (): Promise<void> => {
    if (!activeAccount) return;
    const freshBlocker: string | null = needsReauth
      ? 'Reconnect this account in Settings to post'
      : getSubmitBlocker({
          text,
          hasAccount: true,
          isOverLimit: charInfo.status === 'over',
          requiresMedia: limitInfo.requiresMedia,
          hasMedia,
          isSubmitting: false,
          isEdit,
          scheduledFor,
        });
    if (freshBlocker) {
      setSubmitError(freshBlocker);
      haptics.notificationError();
      return;
    }

    Keyboard.dismiss();
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const content: string = text.trim();
      let message: string;

      if (isEdit && editId) {
        const timeChanged: boolean = !isSameMinute(scheduledFor, initialRef.current.scheduledFor);
        await apiService.updateScheduledPost(editId, {
          text: content,
          scheduledTime: timeChanged && scheduledFor ? scheduledFor : undefined,
          // "Edit & retry": a failed post must be put back in the queue
          status: loadedStatusRef.current === 'failed' ? 'scheduled' : undefined,
        });
        message = timeChanged && scheduledFor ? formatScheduledMessage(scheduledFor) : 'Changes saved';
      } else if (scheduledFor) {
        await apiService.schedulePost(activeAccount.id, content, scheduledFor.toISOString(), platform, mediaUrls);
        message = formatScheduledMessage(scheduledFor);
      } else {
        await apiService.createPost(activeAccount.id, content, platform, mediaUrls);
        message = 'Posted';
      }

      await settleDraft(true);
      setBurst({ visible: true, message });
    } catch (error: unknown) {
      logger.error('Compose', 'Failed to send post:', error);
      haptics.notificationError();
      setSubmitError(
        getErrorMessage(error, 'Something went wrong. Your text is safe, please try again.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const canSwitchAccount: boolean = !isEdit && accounts.length > 1;
  const timeLabel: string = formatScheduleChip(scheduledFor);
  const hasUnsavedWork: boolean = isEdit ? isDirty : hasContent;

  return (
    <View className="flex-1 bg-background" onLayout={(e) => setRootHeight(e.nativeEvent.layout.height)}>
      <Stack.Screen
        options={{
          headerShown: true,
          headerTitle: isEdit ? 'Edit post' : 'New post',
          headerTitleAlign: 'center',
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerTitleStyle: { color: colors.foreground, fontSize: 17, fontWeight: '600' },
          gestureEnabled: !hasUnsavedWork,
          headerLeft: () => (
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Close composer"
              hitSlop={8}
              className="h-11 w-11 items-center justify-center"
            >
              <Ionicons name="close" size={26} color={colors.foreground} />
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              onPress={() => setShowPreview((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={showPreview ? 'Hide preview' : 'Show preview'}
              accessibilityState={{ selected: showPreview }}
              hitSlop={8}
              className="h-11 w-11 items-center justify-center"
            >
              <Ionicons
                name={showPreview ? 'eye' : 'eye-outline'}
                size={24}
                color={showPreview ? colors.primary : colors.foreground}
              />
            </Pressable>
          ),
        }}
      />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={RNPlatform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={RNPlatform.OS === 'ios' ? headerHeight : 0}
      >
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          {loadState === 'loading' && (
            <View className="gap-3" accessibilityLabel="Loading post">
              <ShimmerSkeleton height={32} width="45%" borderRadius={16} />
              <ShimmerSkeleton height={20} />
              <ShimmerSkeleton height={20} width="85%" />
              <ShimmerSkeleton height={20} width="60%" />
            </View>
          )}

          {loadState === 'error' && (
            <ErrorState message={loadError} onRetry={editId || draftIdParam ? () => setReloadKey((k) => k + 1) : undefined} />
          )}

          {loadState === 'ready' && (
            <>
              {activeAccount && (
                <View className="mb-3 flex-row">
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setShowAccountSwitcher(true);
                    }}
                    disabled={!canSwitchAccount}
                    accessibilityRole="button"
                    accessibilityLabel={`Posting as @${activeAccount.username} on ${PLATFORM_LABELS[platformKey]}${
                      canSwitchAccount ? '. Change account' : ''
                    }`}
                    accessibilityState={{ disabled: !canSwitchAccount }}
                    className="min-h-[44px] flex-row items-center gap-2 rounded-full bg-muted py-1.5 pl-2 pr-3"
                  >
                    <PlatformIcon platform={platform} size={26} />
                    <Text variant="subheadline" className="font-medium" numberOfLines={1}>
                      @{activeAccount.username}
                    </Text>
                    {canSwitchAccount && <Ionicons name="chevron-down" size={16} color={colors.mutedForeground} />}
                  </Pressable>
                </View>
              )}

              {showPreview ? (
                <PostPreview
                  text={text}
                  platform={platform}
                  username={activeAccount?.username ?? 'you'}
                  displayName={activeAccount?.displayName}
                  avatarUrl={activeAccount?.profilePictureUrl}
                  mediaUrls={mediaUrls}
                />
              ) : (
                <>
                  <TextInput
                    ref={inputRef}
                    value={text}
                    onChangeText={(next: string) => {
                      setText(next);
                      if (submitError) setSubmitError(null);
                    }}
                    placeholder="What's on your mind?"
                    placeholderTextColor={colors.placeholder}
                    multiline
                    autoFocus={!promptParam}
                    scrollEnabled={false}
                    accessibilityLabel="Post text"
                    className="min-h-[220px] text-[20px] leading-7 text-foreground"
                    style={{ textAlignVertical: 'top' }}
                  />
                  <MediaStrip
                    urls={mediaUrls}
                    onRemove={isEdit ? undefined : (index) => setMedia((prev) => prev.filter((_, i) => i !== index))}
                    note={isEdit ? "Media can't be changed after a post is scheduled." : undefined}
                  />
                </>
              )}
            </>
          )}
        </ScrollView>

        {submitError && (
          <View
            className="mx-4 mb-2 flex-row items-start gap-2 rounded-control bg-destructive/10 p-3"
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
          >
            <Ionicons name="alert-circle" size={18} color={colors.destructive} />
            <Text variant="footnote" className="flex-1 text-destructive-text">
              {submitError}
            </Text>
          </View>
        )}

        {loadState === 'ready' && (
          <ComposeToolbar
            onMedia={() => {
              Keyboard.dismiss();
              setShowMediaPicker(true);
            }}
            onAI={() => openSheet(aiSheetRef)}
            onTime={() => openSheet(timeSheetRef)}
            timeLabel={timeLabel}
            isScheduled={scheduledFor !== null}
            mediaCount={mediaUrls.length}
            mediaDisabled={isEdit}
            charCount={text.length}
            charLimit={charLimit}
            actionLabel={getActionLabel(isEdit, scheduledFor)}
            onAction={handleSubmit}
            actionDisabled={blocker !== null}
            isSubmitting={isSubmitting}
            hint={blocker && (text.trim().length > 0 || limitInfo.requiresMedia) ? blocker : null}
            bottomInset={insets.bottom}
          />
        )}
      </KeyboardAvoidingView>

      <AISheet
        ref={aiSheetRef}
        accountId={activeAccount?.id ?? null}
        platform={platform}
        charLimit={charLimit}
        currentText={text}
        initialPrompt={promptParam}
        maxHeight={rootHeight}
        onApply={handleApplyAiText}
        onClose={handleSheetClosed}
      />

      <ScheduleSheet
        ref={timeSheetRef}
        accountId={activeAccount?.id ?? null}
        platform={platform}
        scheduledFor={scheduledFor}
        allowNow={!isEdit}
        maxHeight={rootHeight}
        onSelect={setScheduledFor}
        onClose={handleSheetClosed}
      />

      <MediaPicker
        visible={showMediaPicker}
        onClose={() => {
          setShowMediaPicker(false);
          handleSheetClosed();
        }}
        onMediaSelected={(results: UploadResult[]) =>
          setMedia((prev) => [...prev, ...results].slice(0, limitInfo.maxImages))
        }
        multiSelect={limitInfo.maxImages > 1}
        maxSelection={Math.max(1, limitInfo.maxImages - media.length)}
        maxHeight={rootHeight}
      />

      <AccountSwitcher
        visible={showAccountSwitcher}
        onClose={() => setShowAccountSwitcher(false)}
        accounts={accounts}
        selectedAccountId={activeAccount?.id}
        onSelectAccount={(account: ThreadsAccount) => setAccountId(account.id)}
      />

      <SuccessBurst visible={burst.visible} message={burst.message} onDone={handleBurstDone} />
    </View>
  );
}
