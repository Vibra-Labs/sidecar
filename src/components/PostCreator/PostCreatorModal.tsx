import React, { useState, useEffect, useMemo } from 'react';
import {
  Text,
  Group,
  Button,
  Textarea,
  FileInput,
  Alert,
  Popover,
  Modal,
  Menu,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useNavigate } from 'react-router-dom';
import {
  IconAlertTriangle,
  IconMoodSmile,
  IconPhoto,
  IconChevronDown,
  IconFileImport,
  IconSparkles,
} from '@tabler/icons-react';
import data from '@emoji-mart/data';
import Picker from '@emoji-mart/react';
import { useTranslation } from 'react-i18next';

// Contexts
import { useAuth } from '../../contexts/AuthContext';
import { useAccount } from '../../contexts/AccountContext';
import { useBrandSets } from '../../contexts/BrandSetContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useCelebration } from '../../contexts/CelebrationContext';
import type { ChannelAccount } from '../../services/channelApi';

// Hooks
import { useMediaManager } from '../../hooks/useMediaManager';
import { usePlatformCustomization } from '../../hooks/usePlatformCustomization';
import { usePostPublishing } from '../../hooks/usePostPublishing';
import type { PostData } from '../../hooks/useMediaManager';
import type { PostCreatedEvent, ScheduleMode } from '../../hooks/usePostPublishing';
import type { ComposerAccount } from '../../hooks/usePlatformCustomization';
import type { QueuePost } from '../../utils/queueCalendar';

// Components
import ResponsiveModal from '../ResponsiveModal';
import ImageCropperModal from '../ImageCropperModal';
import PlatformContentEditor from '../PlatformContentEditor';
import PostPreviewModal from '../PostPreviewModal';
import { getPlatformName } from '../PlatformMark';

// PostCreator components
import { MediaPreview } from './MediaPreview';
import { ScheduleSelector, PublishSplitButton } from './ScheduleSelector';
import { CharacterCounter } from './CharacterCounter';
import { AIAssistantPanel } from './AIAssistantPanel';
import { AccountSelector, NetworksButton } from './AccountSelector';
import type { SelectableAccount } from './AccountSelector';
import { hasUnsavedContent } from './hasUnsavedContent';
import './PostCreator.css';
import { useConfirmModal } from '../ConfirmModal';
import UpgradeModal from '../UpgradeModal';

// Services
import { CHANNEL_TYPES, CHANNEL_CONFIG } from '../../services/channelApi';

const ACCOUNT_SELECTION_CACHE_KEY = 'postCreator_selectedAccounts';
const BLUESKY_MAX_IMAGE_SIZE = 1 * 1024 * 1024; // 1MB
const EMPTY_POST: PostData = { text: '', images: [], imageFiles: [], video: null, videoFile: null, videoDuration: null, isReel: false };

const getRoundedNow = (): Date => {
  const date = new Date();
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  return date;
};

/** An emoji as @emoji-mart/react passes it to onEmojiSelect. */
interface EmojiSelection {
  native: string;
}

export interface PostCreatorModalProps {
  opened: boolean;
  onClose: () => void;
  onPostCreated?: (event: PostCreatedEvent) => void;
  /** Opens the composer in "Schedule" mode at this time */
  suggestedTime?: { scheduledDate?: string | number | Date | null } | null;
  preferredAccountId?: string | null;
  /** Already scheduled posts, so "Add to queue" skips taken slots */
  scheduledPosts?: QueuePost[];
  initialText?: string;
  onOpenBulkUpload?: () => void;
  onOpenAIGenerate?: () => void;
}

/**
 * The post composer: pick accounts → write → (optional media / AI) → post now, queue or schedule.
 */
export function PostCreatorModal({
  opened,
  onClose,
  onPostCreated,
  suggestedTime,
  preferredAccountId,
  scheduledPosts = [],
  initialText = '',
  onOpenBulkUpload,
  onOpenAIGenerate,
}: PostCreatorModalProps): JSX.Element {
  const navigate = useNavigate();
  const { currentUser, isEmailPasswordUser, emailVerified, resendVerificationEmail } = useAuth();
  const { accounts } = useAccount();
  const { selectedSet, hasBrandSets } = useBrandSets();
  const { colorScheme } = useTheme();
  const { t } = useTranslation();
  const { showCelebration } = useCelebration();
  const { confirm: confirmDiscard, ConfirmDialog: DiscardDialog } = useConfirmModal();
  const isMobile = useMediaQuery('(max-width: 768px)');

  const [postData, setPostData] = useState<PostData>(EMPTY_POST);
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('now');
  const [scheduledFor, setScheduledFor] = useState<Date | null>(null);
  const [threadsAccounts, setThreadsAccounts] = useState<SelectableAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<Set<string>>(new Set());
  const [emojiPickerOpened, setEmojiPickerOpened] = useState<boolean>(false);
  const [networksOpen, setNetworksOpen] = useState<boolean>(false);
  const [aiOpen, setAiOpen] = useState<boolean>(false);
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [activeNetwork, setActiveNetwork] = useState<string | null>(null);

  const platformCustomization = usePlatformCustomization({
    postData,
    selectedAccountIds,
    threadsAccounts,
    CHANNEL_CONFIG,
    CHANNEL_TYPES,
  });

  const mediaManager = useMediaManager({ t, postData, setPostData });

  const publishing = usePostPublishing({
    t,
    currentUser,
    postData,
    setPostData,
    selectedAccountIds,
    threadsAccounts,
    scheduleMode,
    scheduledFor,
    customizationMode: platformCustomization.customizationMode,
    getTextForPlatform: platformCustomization.getTextForPlatform,
    platformIncludesMedia: platformCustomization.platformIncludesMedia,
    engagementPrediction: null,
    showCelebration,
    onClose,
    onPostCreated,
    CHANNEL_TYPES,
    CHANNEL_CONFIG,
    emailVerificationRequired: Boolean(isEmailPasswordUser && !emailVerified),
    resendVerificationEmail,
  });

  const selectedAccounts = threadsAccounts.filter(acc => selectedAccountIds.has(acc.accountId));
  const hasInstagram = selectedAccounts.some(acc => acc.channelType === CHANNEL_TYPES.INSTAGRAM);
  const hasBlueskyAccount = selectedAccounts.some(acc => acc.channelType === CHANNEL_TYPES.BLUESKY);
  const hasMedia = postData.images.length > 0 || !!postData.video;

  const instagramWarning = useMemo(() => {
    if (!hasInstagram) return null;
    if (!hasMedia) return t('postCreator.instagramNeedsMedia', { defaultValue: 'Instagram needs at least 1 image or video.' });
    if (!platformCustomization.platformIncludesMedia(CHANNEL_TYPES.INSTAGRAM)) {
      return t('postCreator.instagramMediaOff', { defaultValue: 'Media is turned off for Instagram.' });
    }
    return null;
  }, [hasInstagram, hasMedia, platformCustomization, t]);

  const oversizedImagesForBluesky = postData.imageFiles?.filter(
    file => file && file.size > BLUESKY_MAX_IMAGE_SIZE
  ) || [];
  const hasOversizedBlueskyImages = hasBlueskyAccount && oversizedImagesForBluesky.length > 0;

  const firstSelected = selectedAccounts[0];
  const aiPlatform = firstSelected?.channelType === CHANNEL_TYPES.BLUESKY ? 'bluesky' : 'threads';

  // Reset the form and load accounts when the modal opens
  useEffect(() => {
    if (!opened) return;
    loadAccounts();
    platformCustomization.resetCustomization();
    setNetworksOpen(false);
    setAiOpen(false);
    setPreviewOpen(false);

    if (suggestedTime?.scheduledDate) {
      setScheduleMode('scheduled');
      setScheduledFor(new Date(suggestedTime.scheduledDate));
    } else {
      setScheduleMode('now');
      setScheduledFor(null);
    }

    // Media handed over from the Media Library
    const prefillMedia = sessionStorage.getItem('prefillMedia');
    if (prefillMedia) {
      sessionStorage.removeItem('prefillMedia');
      try {
        const mediaItems = JSON.parse(prefillMedia);
        if (Array.isArray(mediaItems) && mediaItems.length > 0) {
          setPostData({ ...EMPTY_POST, images: mediaItems.map((m: { url: string }) => m.url) });
          return;
        }
      } catch (e) {
        console.warn('Failed to read prefilled media:', e);
      }
    }
    setPostData({ ...EMPTY_POST, text: initialText });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, suggestedTime, accounts, selectedSet?.id, hasBrandSets, preferredAccountId]);

  // Pick a default time when switching to "Schedule"
  useEffect(() => {
    if (scheduleMode === 'scheduled' && !scheduledFor) {
      setScheduledFor(getRoundedNow());
    }
  }, [scheduleMode, scheduledFor]);

  const loadAccounts = (): void => {
    // Connected accounts always carry an accountId
    let filteredAccounts = accounts as (ChannelAccount & ComposerAccount)[];
    if (hasBrandSets && selectedSet?.slots) {
      const brandAccountIds = Object.values(selectedSet.slots).filter(Boolean);
      filteredAccounts = filteredAccounts.filter(acc =>
        brandAccountIds.includes(acc.accountId) || brandAccountIds.includes((acc as { id?: string }).id)
      );
    }
    setThreadsAccounts(filteredAccounts);
    if (filteredAccounts.length === 0) return;

    // Check if preferredAccountId matches an account in this brand
    const preferredAcc = preferredAccountId && preferredAccountId !== 'all' && preferredAccountId !== '_all_accounts_'
      ? filteredAccounts.find(acc => acc.accountId === preferredAccountId || (acc as { id?: string }).id === preferredAccountId)
      : null;

    if (preferredAcc) {
      setSelectedAccountIds(new Set([(preferredAcc.accountId || (preferredAcc as { id?: string }).id) as string]));
      return;
    }

    // Per-brand cache key so selection in one brand doesn't pollute another brand
    const cacheKey = `${ACCOUNT_SELECTION_CACHE_KEY}_${selectedSet?.id || 'default'}`;
    try {
      const cached: string[] = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      const validCachedIds = cached.filter(id =>
        filteredAccounts.some(acc => acc.accountId === id || (acc as { id?: string }).id === id)
      );
      if (validCachedIds.length > 0) {
        setSelectedAccountIds(new Set(validCachedIds));
        return;
      }
    } catch (e) {
      console.warn('Failed to restore cached account selection:', e);
    }
    setSelectedAccountIds(new Set([(filteredAccounts[0].accountId || (filteredAccounts[0] as { id?: string }).id) as string]));
  };

  const handleAccountSelectionChange = (newSelection: Set<string>): void => {
    setSelectedAccountIds(newSelection);
    const cacheKey = `${ACCOUNT_SELECTION_CACHE_KEY}_${selectedSet?.id || 'default'}`;
    try {
      localStorage.setItem(cacheKey, JSON.stringify(Array.from(newSelection)));
    } catch (e) {
      console.warn('Failed to cache account selection:', e);
    }
  };

  const handleEmojiSelect = (emoji: EmojiSelection): void => {
    setPostData(prev => ({ ...prev, text: prev.text + emoji.native }));
    setEmojiPickerOpened(false);
  };

  const handleApplyAIText = (text: string): void => {
    setPostData(prev => ({ ...prev, text }));
  };

  // The publish hook checks the shared text against each platform's limit,
  // so an over-limit post can't go out until it's shortened.
  const isPublishDisabled = (
    (!postData.text.trim() && !hasMedia) ||
    selectedAccountIds.size === 0 ||
    platformCustomization.hasExceededChannels ||
    Boolean(instagramWarning) ||
    (scheduleMode !== 'now' && !scheduledFor)
  );

  const publishLabel = scheduleMode === 'now'
    ? t('postCreator.postNow', { defaultValue: 'Post now' })
    : scheduleMode === 'queue'
      ? t('postCreator.addToQueue', { defaultValue: 'Add to queue' })
      : t('postCreator.schedulePost', { defaultValue: 'Schedule' });

  const requestClose = async (): Promise<void> => {
    if (!hasUnsavedContent(postData)) {
      onClose();
      return;
    }
    try {
      const confirmed = await confirmDiscard({
        title: t('postCreator.discardTitle', { defaultValue: 'Discard this post?' }),
        message: t('postCreator.discardMessage', { defaultValue: 'Your text and media will be lost.' }),
        confirmLabel: t('postCreator.discardConfirm', { defaultValue: 'Discard' }),
        cancelLabel: t('postCreator.discardCancel', { defaultValue: 'Keep editing' }),
        dangerous: true,
      });
      if (confirmed) onClose();
    } catch (e) {
      console.error('Discard confirmation failed:', e);
    }
  };

  const handleBulkUploadClick = async (): Promise<void> => {
    if (hasUnsavedContent(postData)) {
      const confirmed = await confirmDiscard({
        title: t('postCreator.discardTitle', { defaultValue: 'Discard this post?' }),
        message: t('postCreator.discardMessage', { defaultValue: 'Your text and media will be lost.' }),
        confirmLabel: t('postCreator.discardConfirm', { defaultValue: 'Discard' }),
        cancelLabel: t('postCreator.discardCancel', { defaultValue: 'Keep editing' }),
        dangerous: true,
      });
      if (!confirmed) return;
    }
    onClose();
    if (onOpenBulkUpload) {
      onOpenBulkUpload();
    } else {
      navigate('/app/queue', { state: { openCSVUpload: true } });
    }
  };

  const handleAIGenerateClick = async (): Promise<void> => {
    if (hasUnsavedContent(postData)) {
      const confirmed = await confirmDiscard({
        title: t('postCreator.discardTitle', { defaultValue: 'Discard this post?' }),
        message: t('postCreator.discardMessage', { defaultValue: 'Your text and media will be lost.' }),
        confirmLabel: t('postCreator.discardConfirm', { defaultValue: 'Discard' }),
        cancelLabel: t('postCreator.discardCancel', { defaultValue: 'Keep editing' }),
        dangerous: true,
      });
      if (!confirmed) return;
    }
    onClose();
    if (onOpenAIGenerate) {
      onOpenAIGenerate();
    } else {
      navigate('/app/queue', { state: { openAIGenerate: true } });
    }
  };

  const openFilePicker = (): void => mediaManager.mobileFileInputRef.current?.click();

  // Per-network tabs (only when editing per network)
  const accountsByNetwork = platformCustomization.getSelectedAccountsByChannelType();
  const networkTypes = Object.keys(accountsByNetwork);
  const currentNetwork = activeNetwork && networkTypes.includes(activeNetwork) ? activeNetwork : networkTypes[0];
  const canEditPerNetwork = selectedAccountIds.size > 1;
  const showNetworkTabs = platformCustomization.customizationMode && networkTypes.length > 0;

  const title = t('postCreator.newPost', { defaultValue: 'New post' });

  return (
    <ResponsiveModal
      opened={opened}
      onClose={requestClose}
      closeOnClickOutside={false}
      size={680}
      radius={16}
      padding={0}
      fullScreenOnMobile={true}
      withCloseButton={false}
      classNames={{
        content: 'pc-modal-content',
        body: isMobile ? 'pc-modal-body-mobile' : 'pc-modal-body',
      }}
    >
      {/* Header: title, bulk create menu, networks pill, close */}
      <div className="pc-header">
        <Modal.Title>{title}</Modal.Title>
        <Menu position="bottom-start" withinPortal>
          <Menu.Target>
            <Button
              variant="subtle"
              size="xs"
              color="gray"
              leftSection={<IconFileImport size={14} />}
              rightSection={<IconChevronDown size={12} />}
              styles={{ root: { height: 28, padding: '0 8px', fontWeight: 500 } }}
              aria-label={t('postCreator.bulkCreateAria', { defaultValue: 'Bulk creation options' })}
            >
              {t('postCreator.bulkCreate', { defaultValue: 'Bulk create' })}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconFileImport size={16} />}
              onClick={handleBulkUploadClick}
            >
              {t('queue.buttons.importCsv', { defaultValue: 'Import CSV (Bulk upload)' })}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconSparkles size={16} />}
              onClick={handleAIGenerateClick}
            >
              {t('queue.buttons.aiGenerate', { defaultValue: 'AI generate drafts' })}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
        <span className="pc-spacer" />
        {threadsAccounts.length > 0 && (
          <NetworksButton
            selectedAccounts={selectedAccounts}
            expanded={networksOpen}
            onClick={() => setNetworksOpen(o => !o)}
            controlsId="pc-accounts"
            t={t}
          />
        )}
        <Modal.CloseButton aria-label={t('common.close', { defaultValue: 'Close' })} />
      </div>

      {threadsAccounts.length === 0 ? (
        <div className="pc-accounts">
          <Alert color="orange" variant="light" icon={<IconAlertTriangle size={16} />}>
            {t('postCreator.noAccounts', { defaultValue: 'Connect a social account in Settings to start posting.' })}
          </Alert>
        </div>
      ) : (networksOpen || selectedAccountIds.size === 0) && (
        <AccountSelector
          id="pc-accounts"
          accounts={threadsAccounts}
          selectedAccountIds={selectedAccountIds}
          onSelectionChange={handleAccountSelectionChange}
          t={t}
        />
      )}

      <div className={isMobile ? 'pc-body pc-body-mobile' : 'pc-body'}>
        {/* Per-network tabs: the shared text is edited below, each tab overrides one network */}
        {showNetworkTabs && (
          <div className="pc-network-tabs">
            <div className="sc-tabs" role="tablist" aria-label={t('postCreator.editPerNetwork', { defaultValue: 'Edit per network' })}>
              {networkTypes.map(type => (
                <button
                  key={type}
                  type="button"
                  role="tab"
                  id={`pc-tab-${type}`}
                  aria-selected={type === currentNetwork}
                  aria-controls="pc-network-panel"
                  className="sc-tab"
                  onClick={() => setActiveNetwork(type)}
                >
                  {getPlatformName(type)}
                  {platformCustomization.perPlatformText[type]?.isCustomized && (
                    <span className="sc-edited" role="img" aria-label={t('postCreator.edited', { defaultValue: 'edited' })} />
                  )}
                </button>
              ))}
            </div>
            <div role="tabpanel" id="pc-network-panel" aria-labelledby={`pc-tab-${currentNetwork}`}>
              <PlatformContentEditor
                key={currentNetwork}
                account={accountsByNetwork[currentNetwork][0]}
                text={platformCustomization.perPlatformText[currentNetwork]?.text ?? postData.text}
                sharedText={postData.text}
                isCustomized={platformCustomization.perPlatformText[currentNetwork]?.isCustomized ?? false}
                onTextChange={(newText: string) => platformCustomization.handlePerPlatformTextChange(currentNetwork, newText)}
                onSyncFromShared={() => platformCustomization.syncPlatformFromShared(currentNetwork)}
                onMediaToggle={(include: boolean) => platformCustomization.handleMediaToggle(currentNetwork, include)}
                hasMedia={hasMedia}
                mediaIncluded={platformCustomization.platformIncludesMedia(currentNetwork)}
                images={postData.images}
              />
            </div>
          </div>
        )}

        <Textarea
          aria-label={t('postCreator.textLabel', { defaultValue: 'Post text' })}
          placeholder={t('postCreator.textPlaceholder', { defaultValue: 'What do you want to share?' })}
          value={postData.text}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setPostData(prev => ({ ...prev, text: e.target.value }))}
          minRows={isMobile ? 5 : 6}
          maxRows={14}
          autosize
          variant="unstyled"
          className={mediaManager.isDragging ? 'pc-textarea is-dragging' : 'pc-textarea'}
          onDragOver={mediaManager.handleDragOver}
          onDragLeave={mediaManager.handleDragLeave}
          onDrop={mediaManager.handleDrop}
        />

        <MediaPreview
          postData={postData}
          setPostData={setPostData}
          onRemoveImage={mediaManager.handleRemoveImage}
          onRemoveVideo={mediaManager.handleRemoveVideo}
          onEditImage={mediaManager.handleEditImage}
          onImageDragStart={mediaManager.handleImageDragStart}
          onImageDragOver={mediaManager.handleImageDragOver}
          onImageDrop={mediaManager.handleImageDrop}
          onImageDragEnd={mediaManager.handleImageDragEnd}
          draggedImageIndex={mediaManager.draggedImageIndex}
          hasInstagram={hasInstagram}
          t={t}
        />

        {/* Optional AI help */}
        {aiOpen && (
          <div id="pc-ai" className="sc-ai pc-ai pc-panel">
            <AIAssistantPanel
              postText={postData.text}
              accountId={firstSelected?.accountId || null}
              platform={aiPlatform}
              onApply={handleApplyAIText}
              t={t}
            />
          </div>
        )}

        {/* Problems that block or affect publishing */}
        {(platformCustomization.hasExceededChannels || instagramWarning || hasOversizedBlueskyImages) && (
          <div className="pc-notices">
            {platformCustomization.hasExceededChannels && (
              <Alert icon={<IconAlertTriangle size={16} />} color="red" variant="light" p="xs">
                <Text size="sm">
                  {t('postCreator.tooLong', {
                    defaultValue: 'Too long for {{channels}}. Shorten the post or deselect that account.',
                    channels: platformCustomization.exceededChannels.map(ch => `${ch.name} (${ch.maxLength})`).join(', '),
                  })}
                </Text>
              </Alert>
            )}

            {instagramWarning && (
              <Alert icon={<IconAlertTriangle size={16} />} color="red" variant="light" p="xs">
                <Text size="sm">{instagramWarning}</Text>
              </Alert>
            )}

            {hasOversizedBlueskyImages && (
              <Alert icon={<IconAlertTriangle size={16} />} color="orange" variant="light" p="xs">
                <Group justify="space-between" align="center" wrap="nowrap">
                  <Text size="sm">
                    {oversizedImagesForBluesky.length === 1
                      ? t('postCreator.blueskyImageTooLarge', {
                        defaultValue: 'Image too large for Bluesky ({{size}}KB, max 1MB)',
                        size: Math.round(oversizedImagesForBluesky[0].size / 1024),
                      })
                      : t('postCreator.blueskyImagesTooLarge', {
                        defaultValue: '{{count}} images exceed Bluesky\'s 1MB limit',
                        count: oversizedImagesForBluesky.length,
                      })}
                  </Text>
                  <Button
                    size="xs"
                    variant="light"
                    color="orange"
                    loading={mediaManager.compressingImages}
                    onClick={() => mediaManager.handleCompressImages(oversizedImagesForBluesky, BLUESKY_MAX_IMAGE_SIZE)}
                  >
                    {t('postCreator.compress', { defaultValue: 'Compress' })}
                  </Button>
                </Group>
              </Alert>
            )}
          </div>
        )}
      </div>

      {/* Toolbar: media, emoji, AI, per-network, preview, count */}
      <div className="pc-toolbar">
        <FileInput
          // Mantine's FileInput forwards its ref to the button that opens the picker
          ref={mediaManager.mobileFileInputRef}
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/x-m4v"
          onChange={mediaManager.handleFileInputChange}
          multiple
          style={{ display: 'none' }}
        />
        <button
          type="button"
          className="pc-ghost pc-ghost-icon"
          aria-label={t('postCreator.addMedia', { defaultValue: 'Add photo or video' })}
          title={t('postCreator.addMedia', { defaultValue: 'Add photo or video' })}
          onClick={openFilePicker}
        >
          <IconPhoto size={18} stroke={1.75} />
        </button>
        {!isMobile && (
          <Popover opened={emojiPickerOpened} onChange={setEmojiPickerOpened} position="bottom-start">
            <Popover.Target>
              <button
                type="button"
                className="pc-ghost pc-ghost-icon"
                aria-label={t('postCreator.emoji', { defaultValue: 'Emoji' })}
                title={t('postCreator.emoji', { defaultValue: 'Emoji' })}
                onClick={() => setEmojiPickerOpened(o => !o)}
              >
                <IconMoodSmile size={18} stroke={1.75} />
              </button>
            </Popover.Target>
            <Popover.Dropdown p={0}>
              <Picker data={data} onEmojiSelect={handleEmojiSelect} theme={colorScheme} />
            </Popover.Dropdown>
          </Popover>
        )}
        <button
          type="button"
          className="pc-ghost pc-ghost-ai"
          aria-expanded={aiOpen}
          aria-controls="pc-ai"
          onClick={() => setAiOpen(o => !o)}
        >
          <svg className="sc-spark" viewBox="0 0 16 16" aria-hidden="true">
            <path fill="currentColor" d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z" />
          </svg>
          {t('postCreator.improve', { defaultValue: 'Improve' })}
        </button>
        {canEditPerNetwork && (
          <button
            type="button"
            className="pc-ghost"
            aria-pressed={platformCustomization.customizationMode}
            onClick={platformCustomization.toggleCustomizationMode}
          >
            {t('postCreator.editPerNetwork', { defaultValue: 'Edit per network' })}
          </button>
        )}
        <button
          type="button"
          className="pc-ghost"
          onClick={() => setPreviewOpen(true)}
          disabled={!postData.text.trim() && !hasMedia}
        >
          {t('postCreator.preview', { defaultValue: 'Preview' })}
        </button>
        <span className="pc-spacer" />
        <CharacterCounter channelLimits={platformCustomization.channelLimits} textLength={postData.text.length} t={t} />
      </div>

      {/* Footer: when + publish */}
      <div className={isMobile ? 'pc-footer pc-footer-mobile' : 'pc-footer'}>
        <ScheduleSelector
          scheduleMode={scheduleMode}
          scheduledFor={scheduledFor}
          setScheduledFor={setScheduledFor}
          t={t}
        />
        <span className="pc-spacer" />
        <PublishSplitButton
          scheduleMode={scheduleMode}
          setScheduleMode={setScheduleMode}
          setScheduledFor={setScheduledFor}
          existingPosts={scheduledPosts}
          label={publishLabel}
          onPublish={publishing.handlePublish}
          saving={publishing.saving}
          disabled={isPublishDisabled}
          t={t}
        />
      </div>

      {previewOpen && (
        <PostPreviewModal
          opened={previewOpen}
          onClose={() => setPreviewOpen(false)}
          postData={{
            text: firstSelected ? platformCustomization.getTextForPlatform(firstSelected.channelType) : postData.text,
            images: postData.images,
          }}
          accountInfo={firstSelected}
        />
      )}
      <ImageCropperModal
        opened={mediaManager.cropperOpened}
        onClose={() => mediaManager.setCropperOpened(false)}
        imageSrc={mediaManager.imageToCrop}
        onCropComplete={mediaManager.handleCropComplete}
      />
      <DiscardDialog />
      <UpgradeModal
        opened={Boolean(publishing.limitReached)}
        onClose={publishing.clearLimitReached}
        limit={publishing.limitReached || 'scheduledPosts'}
      />
    </ResponsiveModal>
  );
}

export default PostCreatorModal;
