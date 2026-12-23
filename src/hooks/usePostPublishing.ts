import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import { notifications } from '@mantine/notifications';
import analyticsService from '../services/analyticsService';
import aiAnalysisService from '../services/aiAnalysisService';
import type { PostingError, ScheduledPost } from '../services/aiAnalysisService';
import mediaUploadService from '../services/mediaUploadService';
import type { UploadedMedia } from '../services/mediaUploadService';
import progressTrackingService from '../services/progressTracking';
import type { CHANNEL_TYPES as CHANNEL_TYPES_MAP } from '../services/channelApi';
import { getFirstPostMessage, getMotivationalMessage } from '../utils/celebrations';
import type { PostData, SetPostData } from './useMediaManager';
import type { ComposerAccount, ComposerChannelConfig } from './usePlatformCustomization';
import { getAppLocale } from '../utils/locale';

export type ScheduleMode = 'now' | 'queue' | 'scheduled';

/** An account whose post text is over its channel's limit. */
export interface ExceedingLimitAccount extends ComposerAccount {
  maxLength: number;
  channelName: string;
}

export interface PostCreatedEvent {
  type: ScheduleMode;
  data: PostData;
  scheduledFor: Date | null;
  accountIds: string[];
}

export interface UploadMediaResult {
  media: UploadedMedia[];
  videoMedia: UploadedMedia | null;
}

/** Publish errors as the API reports them; violations nest per post. */
interface PublishError extends Omit<PostingError, 'violations'> {
  violations?: { violations?: { violationType?: string }[] }[];
}

export interface UsePostPublishingParams {
  t: TFunction;
  currentUser: { uid: string } | null;
  postData: PostData;
  setPostData: SetPostData;
  selectedAccountIds: Set<string>;
  threadsAccounts: ComposerAccount[];
  scheduleMode: ScheduleMode;
  scheduledFor: Date | null;
  customizationMode: boolean;
  getTextForPlatform: (channelType: string) => string;
  platformIncludesMedia: (channelType: string) => boolean;
  engagementPrediction: unknown;
  showCelebration: (message: string, isFirstPost?: boolean) => void;
  onClose: () => void;
  onPostCreated?: (event: PostCreatedEvent) => void;
  CHANNEL_TYPES: Partial<typeof CHANNEL_TYPES_MAP>;
  CHANNEL_CONFIG: ComposerChannelConfig;
  emailVerificationRequired?: boolean;
  resendVerificationEmail?: () => Promise<unknown>;
}

export interface UsePostPublishingResult {
  saving: boolean;
  uploadingImages: boolean;
  customizeModalOpen: boolean;
  setCustomizeModalOpen: Dispatch<SetStateAction<boolean>>;
  channelsToCustomize: ExceedingLimitAccount[];
  setChannelsToCustomize: Dispatch<SetStateAction<ExceedingLimitAccount[]>>;
  customizedContent: Record<string, string>;
  setCustomizedContent: Dispatch<SetStateAction<Record<string, string>>>;
  limitReached: string | null;
  clearLimitReached: () => void;
  handlePublish: () => Promise<void>;
  cleanupAndClose: () => void;
  uploadMedia: () => Promise<UploadMediaResult>;
  schedulePost: (scheduleTime: Date, accountsToPost: ComposerAccount[], media: UploadedMedia[], videoMedia: UploadedMedia | null) => Promise<ScheduledPost[]>;
}

/**
 * Hook for post publishing and scheduling logic
 */
export function usePostPublishing({
  t,
  currentUser,
  postData,
  setPostData,
  selectedAccountIds,
  threadsAccounts,
  scheduleMode,
  scheduledFor,
  customizationMode,
  getTextForPlatform,
  platformIncludesMedia,
  engagementPrediction,
  showCelebration,
  onClose,
  onPostCreated,
  CHANNEL_TYPES,
  CHANNEL_CONFIG,
  emailVerificationRequired = false,
  resendVerificationEmail,
}: UsePostPublishingParams): UsePostPublishingResult {
  const [saving, setSaving] = useState<boolean>(false);
  const [uploadingImages, setUploadingImages] = useState<boolean>(false);
  // The composer is only reachable when signed in
  const userId = currentUser?.uid as string;

  // For exceeded limits modal
  const [customizeModalOpen, setCustomizeModalOpen] = useState<boolean>(false);
  const [channelsToCustomize, setChannelsToCustomize] = useState<ExceedingLimitAccount[]>([]);
  const [customizedContent, setCustomizedContent] = useState<Record<string, string>>({});

  // Set when the API rejects because of a free-plan ceiling; the modal shows an upgrade prompt
  const [limitReached, setLimitReached] = useState<string | null>(null);
  const clearLimitReached = (): void => setLimitReached(null);

  // Upload media (images or video)
  const uploadMedia = async (): Promise<UploadMediaResult> => {
    let media: UploadedMedia[] = [];
    let videoMedia: UploadedMedia | null = null;

    if (postData.videoFile) {
      setUploadingImages(true);
      notifications.show({
        id: 'video-upload',
        title: 'Uploading video...',
        message: postData.isReel ? 'Preparing your Reel...' : 'Preparing your video...',
        loading: true,
        autoClose: false,
      });

      try {
        videoMedia = await mediaUploadService.uploadVideo(postData.videoFile, userId, {
          isReel: postData.isReel,
        });
        media = [videoMedia];
        notifications.hide('video-upload');
        notifications.show({
          title: 'Video uploaded',
          message: postData.isReel ? 'Reel ready to publish' : 'Video ready to publish',
          color: 'green',
          autoClose: 2000,
        });
      } catch (uploadError) {
        notifications.hide('video-upload');
        notifications.show({
          title: 'Upload failed',
          message: (uploadError as Error).message || 'Could not upload video',
          color: 'red',
        });
        throw uploadError;
      } finally {
        setUploadingImages(false);
      }
    } else if (postData.imageFiles?.length) {
      setUploadingImages(true);
      notifications.show({
        id: 'image-upload',
        title: t('postCreator.uploadingImages', { defaultValue: 'Uploading images...' }),
        message: t('postCreator.uploadingImagesMsg', { defaultValue: 'Uploading {{count}} image(s)', count: postData.imageFiles.length }),
        loading: true,
        autoClose: false,
      });

      try {
        media = await mediaUploadService.uploadImages(postData.imageFiles, userId);
        notifications.hide('image-upload');
        notifications.show({
          title: t('postCreator.imagesUploaded', { defaultValue: 'Images uploaded' }),
          message: t('postCreator.imagesUploadedMsg', { defaultValue: '{{count}} image(s) ready to publish', count: media.length }),
          color: 'green',
          autoClose: 2000,
        });
      } catch (uploadError) {
        notifications.hide('image-upload');
        notifications.show({
          title: t('postCreator.uploadFailedTitle', { defaultValue: 'Upload failed' }),
          message: (uploadError as Error).message || t('postCreator.uploadFailedMsg', { defaultValue: 'Could not upload images' }),
          color: 'red',
        });
        throw uploadError;
      } finally {
        setUploadingImages(false);
      }
    }

    return { media, videoMedia };
  };


  // Schedule for later
  const schedulePost = async (
    scheduleTime: Date,
    accountsToPost: ComposerAccount[],
    media: UploadedMedia[],
    videoMedia: UploadedMedia | null,
  ): Promise<ScheduledPost[]> => {
    const isMultiAccount = accountsToPost.length > 1;
    const crossPostGroupId = isMultiAccount ? crypto.randomUUID() : null;

    const postsToSchedule: ScheduledPost[] = accountsToPost.map(account => {
      const content = customizationMode
        ? getTextForPlatform(account.channelType)
        : postData.text;

      let accountMedia: UploadedMedia[];
      if (videoMedia) {
        accountMedia = account.channelType === CHANNEL_TYPES.INSTAGRAM ? media : [];
      } else if (customizationMode && !platformIncludesMedia(account.channelType)) {
        accountMedia = [];
      } else {
        accountMedia = media;
      }

      const accId = (account.accountId || (account as { id?: string }).id) as string;

      return {
        id: `post_${Date.now()}_${accId}_${Math.random().toString(36).substr(2, 9)}`,
        content,
        scheduledFor: scheduleTime.toISOString(),
        accountId: accId,
        channelType: account.channelType || CHANNEL_TYPES.THREADS,
        reasoning: customizationMode ? 'User-created post (per-platform customized)' : 'User-created post',
        confidence: 100,
        topics: [],
        media: accountMedia,
        ...(postData.isReel && account.channelType === CHANNEL_TYPES.INSTAGRAM ? { isReel: true } : {}),
        ...(crossPostGroupId ? { crossPostGroupId } : {}),
      };
    });

    await aiAnalysisService.scheduleGeneratedPosts(postsToSchedule);

    // Track scheduling
    try {
      await progressTrackingService.trackMilestone(userId, 'firstScheduledPost');
      await progressTrackingService.trackAppUsage(userId, 'totalScheduledPosts', postsToSchedule.length);
    } catch (error) {
      console.warn('Failed to track progress:', error);
    }

    return postsToSchedule;
  };

  // Unverified email/password users cannot publish or schedule
  const showVerificationRequired = (): void => {
    notifications.show({
      title: t('postCreator.verifyEmailTitle', { defaultValue: 'Verify your email to publish' }),
      message: t('postCreator.verifyEmailMsg', {
        defaultValue: 'Check your inbox for the verification link. Click here to resend it.',
      }),
      color: 'orange',
      autoClose: 8000,
      onClick: async () => {
        try {
          await resendVerificationEmail?.();
          notifications.show({
            title: t('postCreator.verifyEmailSentTitle', { defaultValue: 'Email sent' }),
            message: t('postCreator.verifyEmailSentMsg', { defaultValue: 'Verification email sent. Check your inbox.' }),
            color: 'green',
          });
        } catch (error) {
          console.error('Failed to resend verification email:', error);
        }
      },
    });
  };

  // Main publish handler
  const handlePublish = async (): Promise<void> => {
    if (emailVerificationRequired) {
      showVerificationRequired();
      return;
    }

    if (!postData.text.trim() && postData.images.length === 0 && !postData.video) {
      notifications.show({
        title: t('postCreator.emptyPostTitle', { defaultValue: 'Empty post' }),
        message: t('postCreator.emptyPostMsg', { defaultValue: 'Please add some text or media' }),
        color: 'orange',
      });
      return;
    }

    if (selectedAccountIds.size === 0) {
      notifications.show({
        title: t('postCreator.noAccountTitle', { defaultValue: 'No account selected' }),
        message: t('postCreator.noAccountMsg', { defaultValue: 'Please select at least one account' }),
        color: 'orange',
      });
      return;
    }

    // Separate channels into within limits and exceeding
    const withinLimitAccounts: ComposerAccount[] = [];
    const exceedingLimitAccounts: ExceedingLimitAccount[] = [];

    const selectedAccounts = threadsAccounts.filter(acc =>
      selectedAccountIds.has(acc.accountId) || selectedAccountIds.has((acc as { id?: string }).id as string)
    );
    selectedAccounts.forEach(account => {
      const maxLength = CHANNEL_CONFIG[account.channelType]?.maxLength || 500;
      if (postData.text.length <= maxLength) {
        withinLimitAccounts.push(account);
      } else {
        exceedingLimitAccounts.push({
          ...account,
          maxLength,
          channelName: CHANNEL_CONFIG[account.channelType]?.name || account.channelType,
        });
      }
    });

    setSaving(true);
    try {
      if (withinLimitAccounts.length > 0) {
        // Read before scheduling. Stays null if the check fails, so nobody gets a false "first post".
        let hadPostsBefore: boolean | null = null;
        try {
          hadPostsBefore = await progressTrackingService.hasScheduledAnyPost(userId);
        } catch (error) {
          console.warn('Failed to check post history:', error);
        }

        const { media, videoMedia } = await uploadMedia();

        if (scheduleMode === 'now') {
          // Use async scheduling instead of sync publish for better mobile UX
          // The scheduler runs every 2 minutes and will send email on failure
          await schedulePost(new Date(), withinLimitAccounts, media, videoMedia);

          const channelNames = [...new Set(withinLimitAccounts.map(acc => CHANNEL_CONFIG[acc.channelType]?.name || acc.channelType))].join(', ');
          notifications.show({
            title: t('postCreator.postQueuedTitle', { defaultValue: 'Post Queued!' }),
            message: t('postCreator.postQueuedMsg', {
              defaultValue: 'Your post will be published to {{channels}} within 2 minutes. You\'ll receive an email if anything goes wrong.',
              channels: channelNames,
            }),
            color: 'green',
          });
        } else {
          // Publishing is disabled in the composer until a time is picked
          const scheduleTime = scheduledFor as Date;
          await schedulePost(scheduleTime, withinLimitAccounts, media, videoMedia);

          notifications.show({
            title: t('postCreator.scheduledTitle', { defaultValue: 'Scheduled!' }),
            message: `Post scheduled to ${withinLimitAccounts.length} account(s) for ${scheduleTime.toLocaleString(getAppLocale())}`,
            color: 'green',
          });
        }

        // Track progress
        try {
          await progressTrackingService.trackMilestone(userId, 'firstGeneratedContent');
          await progressTrackingService.trackAppUsage(userId, 'totalGeneratedContent', 1);
        } catch (error) {
          console.warn('Failed to track progress:', error);
        }

        // First post is the activation event
        if (hadPostsBefore === false) {
          analyticsService.trackFirstPostCreated();
          showCelebration(getFirstPostMessage(), true);
        } else {
          showCelebration(getMotivationalMessage(), false);
        }
      }

      // Handle exceeded channels
      if (exceedingLimitAccounts.length > 0) {
        const initialContent: Record<string, string> = {};
        exceedingLimitAccounts.forEach(acc => {
          initialContent[acc.accountId] = postData.text;
        });
        setCustomizedContent(initialContent);
        setChannelsToCustomize(exceedingLimitAccounts);
        setCustomizeModalOpen(true);
      } else {
        // All done, close modal
        cleanupAndClose();
      }

    } catch (error) {
      handlePublishError(error);
    } finally {
      setSaving(false);
    }
  };

  // Cleanup blob URLs and close
  const cleanupAndClose = (): void => {
    postData.images.forEach(url => {
      if (url?.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
    });
    if (postData.video?.startsWith('blob:')) {
      URL.revokeObjectURL(postData.video);
    }
    setPostData({ text: '', images: [], imageFiles: [], video: null, videoFile: null, videoDuration: null, isReel: false });
    onClose();

    if (onPostCreated) {
      onPostCreated({
        type: scheduleMode,
        data: postData,
        scheduledFor,
        accountIds: Array.from(selectedAccountIds),
      });
    }
  };

  // Handle publish errors
  const handlePublishError = (caught: unknown): void => {
    const error = caught as PublishError;
    if (error.code === 'FREE_TIER_SCHEDULE_LIMIT') {
      setLimitReached('scheduledPosts');
      return;
    }
    if (error.code === 'PLATFORM_LIMITS_EXCEEDED') {
      const hasImageSizeViolation = error.violations?.some(v =>
        v.violations?.some(viol => viol.violationType === 'IMAGE_TOO_LARGE')
      );

      notifications.show({
        title: hasImageSizeViolation
          ? t('postCreator.imageTooLargeTitle', { defaultValue: 'Image too large' })
          : t('postCreator.platformLimitsTitle', { defaultValue: 'Platform limits exceeded' }),
        message: error.message,
        color: 'red',
        autoClose: 8000,
      });
    } else {
      notifications.show({
        title: t('postCreator.publishFailedTitle', { defaultValue: 'Publishing failed' }),
        message: error.message || t('postCreator.publishFailedMsg', { defaultValue: 'Failed to publish. Please try again.' }),
        color: 'red',
      });
    }
  };

  return {
    // State
    saving,
    uploadingImages,
    customizeModalOpen,
    setCustomizeModalOpen,
    channelsToCustomize,
    setChannelsToCustomize,
    customizedContent,
    setCustomizedContent,

    limitReached,
    clearLimitReached,

    // Handlers
    handlePublish,
    cleanupAndClose,

    // Helpers
    uploadMedia,
    schedulePost,
  };
}
