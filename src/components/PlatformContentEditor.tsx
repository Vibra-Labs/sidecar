import React from 'react';
import {
  Stack,
  Group,
  Text,
  Textarea,
  Button,
  Tooltip,
  Alert,
  Checkbox,
} from '@mantine/core';
import {
  IconRefresh,
  IconSparkles,
  IconAlertTriangle,
  IconLock,
} from '@tabler/icons-react';
import PlatformMark from './PlatformMark';
import { CHANNEL_TYPES, CHANNEL_CONFIG } from '../services/channelApi';
import type { ChannelConfig, ChannelType } from '../services/channelApi';

export interface PlatformContentEditorProps {
  account: { channelType: string; handle?: string };
  text: string;
  sharedText?: string;
  isCustomized: boolean;
  onTextChange: (text: string) => void;
  onSyncFromShared: () => void;
  onAIShorten?: () => void;
  onMediaToggle?: (include: boolean) => void;
  disabled?: boolean;
  mediaIncluded?: boolean;
  hasMedia?: boolean;
  images?: string[];
}

/**
 * Per-platform content editor (shown under the composer's per-network tabs).
 * Text editor for one platform with its character limit and sync controls.
 */
const PlatformContentEditor = ({
  account,
  text,
  sharedText,
  isCustomized,
  onTextChange,
  onSyncFromShared,
  onAIShorten,
  onMediaToggle,
  disabled = false,
  mediaIncluded = true,
  hasMedia = false,
  images = [],
}: PlatformContentEditorProps): JSX.Element => {
  const channelConfig: Partial<ChannelConfig> = CHANNEL_CONFIG[account.channelType as ChannelType] || {};
  const maxLength = channelConfig.maxLength || 500;
  const channelName = channelConfig.name || account.channelType;
  const isExceeded = text.length > maxLength;

  // Instagram requires media warning
  const showInstagramMediaWarning =
    account.channelType === CHANNEL_TYPES.INSTAGRAM && !hasMedia;

  return (
    <div className="pc-network-editor" style={{ opacity: disabled ? 0.6 : 1 }}>
      <Stack gap="sm">
        {/* Account and character count */}
        <Group justify="space-between" align="center" wrap="nowrap">
          <Group gap="xs" wrap="nowrap">
            <PlatformMark channelType={account.channelType} size="sm" />
            <Text size="sm" fw={550} c="var(--ink)">{channelName}</Text>
            <Text size="xs" c="var(--ink-muted)">@{account.handle}</Text>
          </Group>

          <Group gap="xs" wrap="nowrap">
            <span className={`sc-count${isExceeded ? ' sc-count-over' : ''}`}>
              {text.length}/{maxLength}
            </span>
            <span className={`sc-badge sc-badge-plain${isCustomized ? ' sc-badge-accent' : ''}`}>
              {isCustomized ? 'Edited' : 'Synced'}
            </span>
          </Group>
        </Group>

        {/* Text editor */}
        <Textarea
          value={text}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onTextChange(e.target.value)}
          placeholder={`Write content for ${channelName}...`}
          aria-label={`Text for ${channelName}`}
          minRows={3}
          maxRows={8}
          autosize
          disabled={disabled}
          error={isExceeded ? `Exceeds ${maxLength} character limit` : null}
          styles={{
            input: {
              backgroundColor: 'var(--surface)',
              color: 'var(--ink)',
              borderColor: isExceeded ? 'var(--danger)' : 'var(--line)',
            },
          }}
        />

        {/* Inline media toggle - show when there are images */}
        {hasMedia && images.length > 0 && (
          <Group gap="sm" justify="space-between" align="center" className="pc-network-media">
            <Group gap="xs">
              {images.slice(0, 2).map((img, idx) => (
                <img key={idx} src={img} alt="" className="pc-network-thumb" />
              ))}
              {images.length > 2 && (
                <Text size="xs" c="var(--ink-muted)">+{images.length - 2}</Text>
              )}
            </Group>

            {account.channelType === CHANNEL_TYPES.INSTAGRAM ? (
              <Tooltip label="Instagram requires media">
                <span className="sc-badge sc-badge-plain">
                  <IconLock size={10} aria-hidden="true" />
                  Media required
                </span>
              </Tooltip>
            ) : (
              <Checkbox
                checked={mediaIncluded}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => onMediaToggle?.(e.currentTarget.checked)}
                size="xs"
                label={
                  <Text size="xs" c={mediaIncluded ? 'var(--ink)' : 'var(--ink-muted)'}>
                    Include {images.length} image{images.length > 1 ? 's' : ''}
                  </Text>
                }
                disabled={disabled}
              />
            )}
          </Group>
        )}

        {/* Instagram media warning - only when NO images at all */}
        {showInstagramMediaWarning && (
          <Alert
            icon={<IconAlertTriangle size={14} />}
            color="orange"
            variant="light"
            p="xs"
          >
            <Text size="xs">Instagram requires at least 1 image or video</Text>
          </Alert>
        )}

        {/* Action buttons - only show when needed */}
        {(isCustomized || (isExceeded && onAIShorten)) && (
          <Group gap="xs">
            {isCustomized && (
              <Tooltip label="Reset to shared content and resume auto-sync">
                <Button
                  size="xs"
                  variant="subtle"
                  color="gray"
                  leftSection={<IconRefresh size={12} />}
                  onClick={onSyncFromShared}
                  disabled={disabled}
                >
                  Reset to shared
                </Button>
              </Tooltip>
            )}
            {isExceeded && onAIShorten && (
              <Tooltip label="Use AI to shorten for this platform">
                <Button
                  size="xs"
                  variant="light"
                  leftSection={<IconSparkles size={12} />}
                  onClick={onAIShorten}
                  disabled={disabled}
                >
                  AI Shorten
                </Button>
              </Tooltip>
            )}
          </Group>
        )}
      </Stack>
    </div>
  );
};

export default PlatformContentEditor;
