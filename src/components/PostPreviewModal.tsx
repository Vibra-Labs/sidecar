import React from 'react';
import {
  Modal,
  Stack,
  Group,
  Avatar,
  Text,
  Box,
  ActionIcon,
  SimpleGrid,
  Image,
  Paper,
  Divider,
} from '@mantine/core';
import {
  IconHeart,
  IconMessageCircle,
  IconRepeat,
  IconShare,
} from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { getThemeColors } from '../theme/colors';
import { useThemeAwareColors } from '../utils/themeHelpers';
import { useTranslation } from 'react-i18next';

/** An attached image: a URL, or an uploaded media object. */
export type PreviewImage = string | { url?: string; preview?: string };

export interface PreviewPostData {
  text?: string;
  images?: PreviewImage[];
  image?: PreviewImage;
}

export interface PreviewAccountInfo {
  avatarUrl?: string | null;
  profilePictureUrl?: string;
  photoURL?: string;
  displayName?: string;
  verified?: boolean;
  handle?: string;
  username?: string;
}

export interface PostPreviewModalProps {
  opened: boolean;
  onClose: () => void;
  postData?: PreviewPostData | null;
  accountInfo?: PreviewAccountInfo | null;
}

const PostPreviewModal = ({ opened, onClose, postData, accountInfo }: PostPreviewModalProps): JSX.Element => {
  const { currentUser } = useAuth();
  const { colorScheme } = useTheme();
  const themeColors = getThemeColors(colorScheme);
  const { bg, text, border } = useThemeAwareColors();
  const isDark = colorScheme === 'dark';
  const { t } = useTranslation();

  const linkColor = isDark ? '#4A9EFF' : '#0095F6';

  // Format post text with mentions and hashtags
  const formatPostText = (text: string): JSX.Element[] | null => {
    if (!text) return null;

    const parts = text.split(/(@\w+|#\w+|https?:\/\/[^\s]+)/g);
    return parts.map((part, index) => {
      if (part.startsWith('@')) {
        return (
          <Text
            key={index}
            component="span"
            fw={600}
            style={{ color: linkColor }}
          >
            {part}
          </Text>
        );
      }
      if (part.startsWith('#')) {
        return (
          <Text
            key={index}
            component="span"
            fw={600}
            style={{ color: linkColor }}
          >
            {part}
          </Text>
        );
      }
      if (part.startsWith('http')) {
        return (
          <Text
            key={index}
            component="span"
            style={{ color: linkColor }}
          >
            {part}
          </Text>
        );
      }
      return <Text key={index} component="span">{part}</Text>;
    });
  };

  // Get character count with color coding
  const getCharacterCount = (): { length: number; maxLength: number; color: string } => {
    const length = postData?.text?.length || 0;
    const maxLength = 500;
    const color = length > maxLength ? 'red' : length > maxLength * 0.9 ? 'orange' : 'dimmed';
    return { length, maxLength, color };
  };

  const charCount = getCharacterCount();

  // Determine image grid layout
  const getImageGridCols = (imageCount: number): number => {
    if (imageCount === 1) return 1;
    if (imageCount === 2) return 2;
    if (imageCount === 3) return 3;
    return 2; // 4+ images in 2x2 grid
  };

  const images: PreviewImage[] = postData?.images || (postData?.image ? [postData.image] : []);

  const avatarSrc = accountInfo?.avatarUrl
    || accountInfo?.profilePictureUrl
    || accountInfo?.photoURL
    || currentUser?.photoURL
    || null;

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Group gap="xs">
          <Text fw={600} size="lg">{t('postPreview.title')}</Text>
          <Text size="sm" c="dimmed">
            ({charCount.length}/{charCount.maxLength} {t('postPreview.characters')})
          </Text>
        </Group>
      }
      size="lg"
      styles={{
        header: {
          borderBottom: `1px solid ${themeColors.border.primary}`,
        },
      }}
    >
      <Stack gap="lg">
        {/* Character count warning */}
        {charCount.length > charCount.maxLength * 0.9 && (
          <Paper
            p="sm"
            withBorder
            style={{
              backgroundColor: charCount.color === 'red'
                ? (isDark ? '#3d2a2a' : '#FFF5F5')
                : (isDark ? '#3d3520' : '#FFF9E6'),
              borderColor: charCount.color === 'red'
                ? (isDark ? '#fb7185' : '#FFC9C9')
                : (isDark ? '#fbbf24' : '#FFE066'),
            }}
          >
            <Text size="sm" c={charCount.color}>
              {charCount.length > charCount.maxLength
                ? t('postPreview.exceedsLimit', { count: charCount.length - charCount.maxLength })
                : t('postPreview.approachingLimit', { count: charCount.maxLength - charCount.length })
              }
            </Text>
          </Paper>
        )}

        {/* Threads-style Post Preview */}
        <Paper
          p="lg"
          radius="md"
          withBorder
          style={{
            backgroundColor: bg.card,
            borderColor: border.secondary,
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          }}
        >
          <Stack gap="md">
            {/* Post Header */}
            <Group gap="sm" wrap="nowrap">
              <Avatar
                src={avatarSrc}
                alt={accountInfo?.displayName || currentUser?.displayName || undefined}
                size={40}
                radius="xl"
                style={{
                  border: `2px solid ${border.secondary}`,
                }}
              />
              <Box style={{ flex: 1 }}>
                <Group gap={4}>
                  <Text
                    fw={600}
                    size="sm"
                    style={{ color: text.primary }}
                  >
                    {accountInfo?.displayName || currentUser?.displayName || 'User'}
                  </Text>
                  {accountInfo?.verified && (
                    <Box
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        backgroundColor: '#0095F6',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text size="8px" c="white" fw={700}>✓</Text>
                    </Box>
                  )}
                </Group>
                <Text
                  size="sm"
                  c="dimmed"
                  style={{ marginTop: -2 }}
                >
                  @{accountInfo?.handle || accountInfo?.username || 'username'}
                </Text>
              </Box>
              <Text size="xs" c="dimmed">{t('postPreview.justNow')}</Text>
            </Group>

            {/* Post Content */}
            {postData?.text && (
              <Box>
                <Text
                  size="sm"
                  style={{
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    lineHeight: 1.5,
                    color: text.primary,
                  }}
                >
                  {formatPostText(postData.text)}
                </Text>
              </Box>
            )}

            {/* Media Preview */}
            {images.length > 0 && (
              <Box>
                <SimpleGrid
                  cols={getImageGridCols(images.length)}
                  spacing="xs"
                  style={{
                    borderRadius: 12,
                    overflow: 'hidden',
                  }}
                >
                  {images.slice(0, 4).map((img, index) => (
                    <Box
                      key={index}
                      style={{
                        position: 'relative',
                        paddingBottom: images.length === 1 ? '75%' : '100%',
                        overflow: 'hidden',
                        borderRadius: 8,
                        backgroundColor: bg.hover,
                      }}
                    >
                      <Image
                        src={typeof img === 'string' ? img : img.url || img.preview}
                        alt={`Preview ${index + 1}`}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                        }}
                      />
                      {index === 3 && images.length > 4 && (
                        <Box
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: '100%',
                            backgroundColor: 'rgba(0, 0, 0, 0.5)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text size="xl" fw={700} c="white">
                            +{images.length - 4}
                          </Text>
                        </Box>
                      )}
                    </Box>
                  ))}
                </SimpleGrid>
              </Box>
            )}

            {/* Action Buttons (non-functional, just visual) */}
            <Group gap="lg" pt="sm">
              <ActionIcon
                variant="subtle"
                color="gray"
                size="lg"
                radius="xl"
                style={{ cursor: 'default' }}
              >
                <IconHeart size={20} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="lg"
                radius="xl"
                style={{ cursor: 'default' }}
              >
                <IconMessageCircle size={20} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="lg"
                radius="xl"
                style={{ cursor: 'default' }}
              >
                <IconRepeat size={20} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="lg"
                radius="xl"
                style={{ cursor: 'default' }}
              >
                <IconShare size={20} />
              </ActionIcon>
            </Group>

            <Divider />

            {/* Engagement preview (placeholder) */}
            <Group gap="xs">
              <Text size="sm" c="dimmed">{t('postPreview.likes')}</Text>
              <Text size="sm" c="dimmed">•</Text>
              <Text size="sm" c="dimmed">{t('postPreview.replies')}</Text>
            </Group>
          </Stack>
        </Paper>

        {/* Preview Info */}
        <Paper p="sm" withBorder style={{ backgroundColor: bg.secondary }}>
          <Group gap="xs">
            <Text size="xs" c="dimmed" style={{ fontStyle: 'italic' }}>
              {t('postPreview.disclaimer')}
            </Text>
          </Group>
        </Paper>
      </Stack>
    </Modal>
  );
};

export default PostPreviewModal;
