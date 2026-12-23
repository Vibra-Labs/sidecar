/**
 * Media Library View Component
 *
 * Displays user's uploaded media library with grid view,
 * search, filtering, and selection for reuse in posts.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Grid,
  Card,
  Image,
  Text,
  Group,
  Stack,
  Button,
  ActionIcon,
  Badge,
  TextInput,
  TagsInput,
  Select,
  Menu,
  Checkbox,
  Modal,
  Textarea,
  Paper,
  Skeleton,
  Tooltip,
  SimpleGrid,
  Center,
  Progress,
  Alert,
} from '@mantine/core';
import {
  IconSearch,
  IconUpload,
  IconPhoto,
  IconVideo,
  IconFolderPlus,
  IconDotsVertical,
  IconTrash,
  IconEye,
  IconPlus,
  IconAlertCircle,
  IconX,
  IconSquare,
  IconSquareCheck,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useNavigate } from 'react-router-dom';
import type { User } from 'firebase/auth';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useBilling } from '../contexts/BillingContext';
import mediaLibraryService, { MediaItem, MediaFolder } from '../services/mediaLibraryService';
import mediaUploadService from '../services/mediaUploadService';
import EmptyState from './EmptyState';

// Free tier limit for media library
const FREE_TIER_MEDIA_LIMIT = 20;

/** The media item fields this view reads. */
export interface LibraryMediaItem extends MediaItem {
  url?: string;
  thumbnailUrl?: string;
  storagePath?: string;
  filename?: string;
  description?: string;
  tags?: string[];
  contentType?: string;
  size?: number;
  width?: number;
  height?: number;
  usageCount?: number;
}

type DeleteTarget =
  | { type: 'single'; item: LibraryMediaItem }
  | { type: 'bulk'; count: number };

export interface MediaLibraryViewProps {
  /** Picker mode: clicking a card toggles selection instead of opening details */
  selectionMode?: boolean;
  /** Called with the selected items, in selection order */
  onSelect?: ((media: LibraryMediaItem[]) => void) | null;
  selectedMediaIds?: string[];
  maxSelectable?: number | null;
}

const isMediaItem = (item: LibraryMediaItem | undefined): item is LibraryMediaItem => Boolean(item);

const MediaLibraryView = ({
  selectionMode = false,
  onSelect = null,
  selectedMediaIds = [],
  maxSelectable = null,
}: MediaLibraryViewProps): JSX.Element => {
  const { user } = useAuth();
  const { colorScheme } = useTheme();
  const { subscription } = useBilling();
  const navigate = useNavigate();
  const isDark = colorScheme === 'dark';
  const isPremium = subscription?.status === 'active';

  const [loading, setLoading] = useState<boolean>(true);
  const [mediaItems, setMediaItems] = useState<LibraryMediaItem[]>([]);
  const [folders, setFolders] = useState<MediaFolder[]>([]);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [lastItemId, setLastItemId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [sortBy] = useState<string>('uploadedAt');
  const [sortOrder] = useState<string>('desc');
  const [contentTypeFilter, setContentTypeFilter] = useState<string>('');

  // Selection state for grid - use array to preserve selection order
  const [selectedItems, setSelectedItems] = useState<string[]>(selectedMediaIds || []);
  const [bulkDeleting, setBulkDeleting] = useState<boolean>(false);

  // Convert to Set for quick lookup
  const selectedItemsSet = new Set(selectedItems);

  // Detail/edit modal
  const [detailModalOpen, setDetailModalOpen] = useState<boolean>(false);
  const [selectedMedia, setSelectedMedia] = useState<LibraryMediaItem | null>(null);
  const [editDescription, setEditDescription] = useState<string>('');
  const [editTags, setEditTags] = useState<string[]>([]);
  const [saving, setSaving] = useState<boolean>(false);

  // Folder modal
  const [folderModalOpen, setFolderModalOpen] = useState<boolean>(false);
  const [newFolderName, setNewFolderName] = useState<string>('');

  // Upload state
  const [uploading, setUploading] = useState<boolean>(false);

  // Delete confirmation modal
  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  const fetchMedia = useCallback(async (reset: boolean = false): Promise<void> => {
    if (!user) return;

    try {
      setLoading(true);
      const result = await mediaLibraryService.getMediaLibrary({
        limit: 50,
        startAfter: (reset ? null : lastItemId) || undefined,
        folderId: selectedFolderId,
        sortBy,
        sortOrder,
        contentType: contentTypeFilter || undefined,
      });

      const items = result.items as LibraryMediaItem[];
      if (reset) {
        setMediaItems(items);
      } else {
        setMediaItems(prev => [...prev, ...items]);
      }
      setHasMore(result.hasMore);
      if (items.length > 0) {
        setLastItemId(items[items.length - 1].id);
      }
    } catch (err) {
      console.error('Failed to fetch media:', err);
      notifications.show({
        title: 'Error',
        message: 'Failed to load media library',
        color: 'red',
      });
    } finally {
      setLoading(false);
    }
  }, [user, lastItemId, selectedFolderId, sortBy, sortOrder, contentTypeFilter]);

  const fetchFolders = useCallback(async (): Promise<void> => {
    if (!user) return;
    try {
      const result = await mediaLibraryService.getFolders();
      setFolders(result);
    } catch (err) {
      console.error('Failed to fetch folders:', err);
    }
  }, [user]);

  useEffect(() => {
    fetchMedia(true);
    fetchFolders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, selectedFolderId, sortBy, sortOrder, contentTypeFilter]);

  const handleUploadClick = (): void => {
    // Check free tier limit before allowing upload
    if (isAtMediaLimit) {
      notifications.show({
        title: 'Media Limit Reached',
        message: 'Upgrade to Premium for unlimited media storage',
        color: 'yellow',
      });
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/*,video/*';
    input.onchange = async (e: Event): Promise<void> => {
      let files = Array.from((e.target as HTMLInputElement).files || []);
      if (files.length === 0) return;

      // Check for duplicates by filename
      try {
        const filenames = files.map(f => f.name);
        const duplicates = await mediaLibraryService.checkDuplicates(filenames);

        if (duplicates.length > 0) {
          // Filter out duplicates (case-insensitive comparison)
          const originalCount = files.length;
          const duplicatesLower = duplicates.map(d => d.toLowerCase());
          files = files.filter(f => !duplicatesLower.includes(f.name.toLowerCase()));

          if (files.length === 0) {
            notifications.show({
              title: 'Duplicates Found',
              message: `All ${originalCount} file(s) already exist in your library`,
              color: 'yellow',
            });
            return;
          }

          notifications.show({
            title: 'Duplicates Skipped',
            message: `Skipped ${duplicates.length} file(s) that already exist: ${duplicates.slice(0, 3).join(', ')}${duplicates.length > 3 ? '...' : ''}`,
            color: 'yellow',
          });
        }
      } catch (err) {
        console.warn('Duplicate check failed, proceeding with upload:', err);
      }

      // Check if upload would exceed limit
      if (!isPremium && (mediaItems.length + files.length) > FREE_TIER_MEDIA_LIMIT) {
        const allowedCount = FREE_TIER_MEDIA_LIMIT - mediaItems.length;
        notifications.show({
          title: 'Limit Warning',
          message: `You can only upload ${allowedCount} more file(s) on the free tier`,
          color: 'yellow',
        });
        // Only upload allowed number
        files.splice(allowedCount);
        if (files.length === 0) return;
      }

      setUploading(true);
      try {
        // Pass registerInLibrary: false since we handle registration with folder info
        const uploads = await mediaUploadService.uploadImages(files, (user as User).uid, {
          registerInLibrary: false,
        });

        // Register each upload in the media library with folder info
        for (const upload of uploads) {
          await mediaLibraryService.registerMedia({
            url: upload.url,
            storagePath: upload.path,
            filename: files[uploads.indexOf(upload)]?.name || 'image',
            contentType: upload.contentType || 'image/jpeg',
            size: upload.size || 0,
            width: upload.width,
            height: upload.height,
            folderId: selectedFolderId,
            tags: [],
          });
        }

        notifications.show({
          title: 'Success',
          message: `Uploaded ${uploads.length} file(s)`,
          color: 'green',
        });

        fetchMedia(true);
      } catch (err) {
        console.error('Upload failed:', err);
        notifications.show({
          title: 'Error',
          message: 'Failed to upload files',
          color: 'red',
        });
      } finally {
        setUploading(false);
      }
    };
    input.click();
  };

  const handleItemClick = (item: LibraryMediaItem): void => {
    // In external selection mode, clicking anywhere selects
    if (selectionMode) {
      handleToggleSelect(item.id);
    } else {
      // In normal mode, clicking opens detail modal
      setSelectedMedia(item);
      setEditDescription(item.description || '');
      setEditTags(item.tags || []);
      setDetailModalOpen(true);
    }
  };

  const handleToggleSelect = (itemId: string): void => {
    // Use array to preserve selection order
    const currentIndex = selectedItems.indexOf(itemId);
    let newSelected: string[];

    if (currentIndex > -1) {
      // Remove from selection
      newSelected = selectedItems.filter(id => id !== itemId);
    } else {
      // Add to selection (at the end to preserve order)
      if (maxSelectable && selectedItems.length >= maxSelectable) {
        notifications.show({
          title: 'Limit reached',
          message: `You can only select up to ${maxSelectable} items`,
          color: 'yellow',
        });
        return;
      }
      newSelected = [...selectedItems, itemId];
    }

    setSelectedItems(newSelected);
    if (onSelect) {
      // Return media items in selection order
      const selectedMedia = newSelected.map(id => mediaItems.find(m => m.id === id)).filter(isMediaItem);
      onSelect(selectedMedia);
    }
  };

  const handleSaveDetails = async (): Promise<void> => {
    if (!selectedMedia) return;
    setSaving(true);
    try {
      await mediaLibraryService.updateMediaItem(selectedMedia.id, {
        description: editDescription,
        tags: editTags.filter(Boolean),
      });
      notifications.show({
        title: 'Saved',
        message: 'Media details updated',
        color: 'green',
      });
      setDetailModalOpen(false);
      fetchMedia(true);
    } catch (err) {
      console.error('Failed to save:', err);
      notifications.show({
        title: 'Error',
        message: 'Failed to save changes',
        color: 'red',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item: LibraryMediaItem): void => {
    setDeleteTarget({ type: 'single', item });
    setDeleteModalOpen(true);
  };

  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) return;

    if (deleteTarget.type === 'single') {
      // Single item delete
      try {
        await mediaLibraryService.deleteMediaItem(deleteTarget.item.id, deleteTarget.item.storagePath);
        notifications.show({
          title: 'Deleted',
          message: 'Media removed from library',
          color: 'green',
        });
        fetchMedia(true);
      } catch (err) {
        console.error('Delete failed:', err);
        notifications.show({
          title: 'Error',
          message: 'Failed to delete media',
          color: 'red',
        });
      }
    } else if (deleteTarget.type === 'bulk') {
      // Bulk delete
      setBulkDeleting(true);
      try {
        const selectedMedia = selectedItems
          .map(id => mediaItems.find(m => m.id === id))
          .filter(isMediaItem);
        let successCount = 0;
        let errorCount = 0;

        for (const item of selectedMedia) {
          try {
            await mediaLibraryService.deleteMediaItem(item.id, item.storagePath);
            successCount++;
          } catch (err) {
            console.error('Failed to delete item:', item.id, err);
            errorCount++;
          }
        }

        if (errorCount > 0) {
          notifications.show({
            title: 'Partial Success',
            message: `Deleted ${successCount} item(s), ${errorCount} failed`,
            color: 'yellow',
          });
        } else {
          notifications.show({
            title: 'Deleted',
            message: `${successCount} item(s) removed from library`,
            color: 'green',
          });
        }

        setSelectedItems([]);
        fetchMedia(true);
      } finally {
        setBulkDeleting(false);
      }
    }

    setDeleteModalOpen(false);
    setDeleteTarget(null);
  };

  const handleCreateFolder = async (): Promise<void> => {
    if (!newFolderName.trim()) return;
    try {
      await mediaLibraryService.createFolder(newFolderName.trim());
      setFolderModalOpen(false);
      setNewFolderName('');
      fetchFolders();
      notifications.show({
        title: 'Created',
        message: 'Folder created',
        color: 'green',
      });
    } catch (err) {
      console.error('Failed to create folder:', err);
      notifications.show({
        title: 'Error',
        message: 'Failed to create folder',
        color: 'red',
      });
    }
  };

  const handleCreatePost = (mediaItem: LibraryMediaItem): void => {
    // Navigate to the post creator with this media pre-selected
    // Store in sessionStorage so PostCreatorModal can pick it up
    sessionStorage.setItem('prefillMedia', JSON.stringify([{
      url: mediaItem.url,
      path: mediaItem.storagePath,
      contentType: mediaItem.contentType,
    }]));
    setDetailModalOpen(false);
    // Navigate to queue and trigger post creator
    navigate('/app/queue', { state: { openPostCreator: true } });
  };

  // Handle creating a post from multiple selected items
  const handleBulkCreatePost = (): void => {
    if (selectedItems.length === 0) return;

    // Get media in selection order (first selected = first in list)
    const selectedMedia = selectedItems
      .map(id => mediaItems.find(m => m.id === id))
      .filter(isMediaItem);

    // Store all selected media in sessionStorage (preserving order)
    sessionStorage.setItem('prefillMedia', JSON.stringify(
      selectedMedia.map(item => ({
        url: item.url,
        path: item.storagePath,
        contentType: item.contentType,
      }))
    ));

    // Clear selection and navigate
    setSelectedItems([]);
    navigate('/app/queue', { state: { openPostCreator: true } });
  };

  // Handle bulk delete - opens confirmation modal
  const handleBulkDelete = (): void => {
    if (selectedItems.length === 0) return;
    setDeleteTarget({ type: 'bulk', count: selectedItems.length });
    setDeleteModalOpen(true);
  };

  // Clear all selections
  const handleClearSelection = (): void => {
    setSelectedItems([]);
  };

  // Select/deselect all visible items
  const handleSelectAll = (): void => {
    if (selectedItems.length === filteredItems.length) {
      // All selected, deselect all
      setSelectedItems([]);
    } else {
      // Select all (in grid order)
      setSelectedItems(filteredItems.map(item => item.id));
    }
  };

  // Check if user is at free tier limit
  const isAtMediaLimit = !isPremium && mediaItems.length >= FREE_TIER_MEDIA_LIMIT;
  const mediaUsagePercent = isPremium ? 0 : (mediaItems.length / FREE_TIER_MEDIA_LIMIT) * 100;

  const filteredItems = searchQuery
    ? mediaItems.filter(item =>
        item.filename?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.tags?.some(t => t.toLowerCase().includes(searchQuery.toLowerCase()))
      )
    : mediaItems;

  const formatFileSize = (bytes: number | undefined): string => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <Box>
      {/* Free tier usage warning */}
      {!isPremium && mediaItems.length > 0 && (
        <Alert
          icon={<IconAlertCircle size={16} />}
          color={isAtMediaLimit ? 'red' : 'yellow'}
          mb="md"
          variant="light"
        >
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="sm">
              {isAtMediaLimit
                ? 'Media limit reached! Upgrade for unlimited storage.'
                : `${mediaItems.length} of ${FREE_TIER_MEDIA_LIMIT} media items used`}
            </Text>
            <Progress
              value={mediaUsagePercent}
              size="sm"
              color={isAtMediaLimit ? 'red' : mediaUsagePercent > 80 ? 'yellow' : 'blue'}
              style={{ width: 100 }}
            />
          </Group>
        </Alert>
      )}

      {/* Toolbar */}
      <Paper p="md" mb="md" withBorder radius="md">
        <Group justify="space-between" wrap="wrap" gap="md">
          <Group gap="sm">
            <TextInput
              placeholder="Search media..."
              leftSection={<IconSearch size={16} />}
              value={searchQuery}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
              style={{ width: 200 }}
            />
            <Select
              placeholder="All folders"
              data={[
                { value: '', label: 'All folders' },
                ...folders.map(f => ({ value: f.id, label: f.name as string }))
              ]}
              value={selectedFolderId || ''}
              onChange={(val: string | null) => setSelectedFolderId(val || null)}
              style={{ width: 150 }}
              clearable
            />
            <Select
              placeholder="Type"
              data={[
                { value: '', label: 'All types' },
                { value: 'image/', label: 'Images' },
                { value: 'video/', label: 'Videos' },
              ]}
              value={contentTypeFilter}
              onChange={(val: string | null) => setContentTypeFilter(val || '')}
              style={{ width: 120 }}
            />
          </Group>

          <Group gap="sm">
            <Tooltip label="Create folder">
              <ActionIcon
                variant="light"
                size="lg"
                onClick={() => setFolderModalOpen(true)}
              >
                <IconFolderPlus size={18} />
              </ActionIcon>
            </Tooltip>
            <Button
              leftSection={<IconUpload size={16} />}
              onClick={handleUploadClick}
              loading={uploading}
              disabled={isAtMediaLimit}
            >
              Upload
            </Button>
          </Group>
        </Group>
      </Paper>

      {/* Media Grid */}
      {loading && mediaItems.length === 0 ? (
        <SimpleGrid cols={{ base: 2, sm: 3, md: 4, lg: 5 }} spacing="md">
          {[...Array(10)].map((_, i) => (
            <Skeleton key={i} height={180} radius="md" />
          ))}
        </SimpleGrid>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={IconPhoto}
          title="No media yet"
          description="Upload images and videos to your library to reuse them across posts"
          actionLabel="Upload Media"
          onAction={handleUploadClick}
        />
      ) : (
        <>
          <SimpleGrid cols={{ base: 2, sm: 3, md: 4, lg: 5 }} spacing="md">
            {filteredItems.map((item) => (
              <Card
                key={item.id}
                shadow="sm"
                padding={0}
                radius="md"
                withBorder
                style={{
                  cursor: 'pointer',
                }}
                onClick={() => handleItemClick(item)}
              >
                <Card.Section>
                  <Box pos="relative">
                    <Image
                      src={item.thumbnailUrl || item.url}
                      height={140}
                      fit="cover"
                      alt={item.filename}
                    />
                    {/* Always show selection checkbox (not in external selection mode where whole card clicks) */}
                    {!selectionMode && (
                      <>
                        {/* Selection overlay - covers image when selected */}
                        {selectedItemsSet.has(item.id) && (
                          <Box
                            pos="absolute"
                            top={0}
                            left={0}
                            right={0}
                            bottom={0}
                            onClick={(e: React.MouseEvent) => {
                              e.stopPropagation();
                              handleToggleSelect(item.id);
                            }}
                            style={{
                              backgroundColor: 'rgba(124, 58, 237, 0.3)',
                              border: '3px solid #7c3aed',
                              cursor: 'pointer',
                            }}
                          />
                        )}
                        {/* Selection number badge */}
                        <Box
                          pos="absolute"
                          top={8}
                          left={8}
                          onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        >
                          {selectedItemsSet.has(item.id) ? (
                            // Show selection order number - larger and more visible
                            <Tooltip label={`#${selectedItems.indexOf(item.id) + 1} in carousel - Click to deselect`}>
                              <Box
                                onClick={() => handleToggleSelect(item.id)}
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius: 6,
                                  backgroundColor: '#7c3aed',
                                  color: 'white',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: 16,
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  boxShadow: '0 2px 8px rgba(124, 58, 237, 0.5)',
                                  border: '2px solid white',
                                }}
                              >
                                {selectedItems.indexOf(item.id) + 1}
                              </Box>
                            </Tooltip>
                          ) : (
                            // Show empty checkbox - larger
                            <Tooltip label="Click to select">
                              <Box
                                onClick={() => handleToggleSelect(item.id)}
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 6,
                                  backgroundColor: 'rgba(0,0,0,0.6)',
                                  border: '2px solid rgba(255,255,255,0.9)',
                                  cursor: 'pointer',
                                  boxShadow: '0 2px 4px rgba(0,0,0,0.4)',
                                }}
                              />
                            </Tooltip>
                          )}
                        </Box>
                      </>
                    )}
                    {/* In external selection mode, use standard checkbox */}
                    {selectionMode && (
                      <Box
                        pos="absolute"
                        top={8}
                        left={8}
                      >
                        <Checkbox
                          checked={selectedItemsSet.has(item.id)}
                          onChange={() => handleToggleSelect(item.id)}
                          onClick={(e: React.MouseEvent) => e.stopPropagation()}
                          styles={{
                            input: {
                              backgroundColor: 'rgba(0,0,0,0.5)',
                              borderColor: 'rgba(255,255,255,0.8)',
                            }
                          }}
                        />
                      </Box>
                    )}
                    {item.contentType?.startsWith('video/') && (
                      <Box pos="absolute" top={8} right={8}>
                        <Badge size="xs" color="dark">
                          <IconVideo size={12} />
                        </Badge>
                      </Box>
                    )}
                    {!selectionMode && (
                      <Box
                        pos="absolute"
                        top={8}
                        right={8}
                        onClick={(e: React.MouseEvent) => e.stopPropagation()}
                      >
                        <Menu position="bottom-end">
                          <Menu.Target>
                            <ActionIcon
                              variant="filled"
                              color="dark"
                              size="sm"
                              style={{ opacity: 0.8 }}
                            >
                              <IconDotsVertical size={14} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            <Menu.Item
                              leftSection={<IconPlus size={14} />}
                              onClick={() => handleCreatePost(item)}
                            >
                              Create Post
                            </Menu.Item>
                            <Menu.Item
                              leftSection={<IconEye size={14} />}
                              onClick={() => handleItemClick(item)}
                            >
                              View details
                            </Menu.Item>
                            <Menu.Divider />
                            <Menu.Item
                              leftSection={<IconTrash size={14} />}
                              color="red"
                              onClick={() => handleDelete(item)}
                            >
                              Delete
                            </Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      </Box>
                    )}
                  </Box>
                </Card.Section>
                <Stack gap={4} p="xs">
                  <Text size="xs" truncate fw={500}>
                    {item.filename}
                  </Text>
                  <Group gap="xs">
                    {(item.usageCount ?? 0) > 0 && (
                      <Badge size="xs" variant="light">
                        Used {item.usageCount}x
                      </Badge>
                    )}
                    <Text size="xs" c="dimmed">
                      {formatFileSize(item.size)}
                    </Text>
                  </Group>
                </Stack>
              </Card>
            ))}
          </SimpleGrid>

          {hasMore && (
            <Center mt="xl">
              <Button
                variant="light"
                onClick={() => fetchMedia(false)}
                loading={loading}
              >
                Load More
              </Button>
            </Center>
          )}
        </>
      )}

      {/* Detail Modal */}
      <Modal
        opened={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        title="Media Details"
        size="lg"
      >
        {selectedMedia && (
          <Stack>
            <Image
              src={selectedMedia.url}
              height={300}
              fit="contain"
              radius="md"
            />
            <Grid>
              <Grid.Col span={6}>
                <Text size="sm" c="dimmed">Filename</Text>
                <Text>{selectedMedia.filename}</Text>
              </Grid.Col>
              <Grid.Col span={6}>
                <Text size="sm" c="dimmed">Size</Text>
                <Text>{formatFileSize(selectedMedia.size)}</Text>
              </Grid.Col>
              <Grid.Col span={6}>
                <Text size="sm" c="dimmed">Dimensions</Text>
                <Text>
                  {selectedMedia.width && selectedMedia.height
                    ? `${selectedMedia.width} x ${selectedMedia.height}`
                    : 'Unknown'}
                </Text>
              </Grid.Col>
              <Grid.Col span={6}>
                <Text size="sm" c="dimmed">Used in posts</Text>
                <Text>{selectedMedia.usageCount || 0}</Text>
              </Grid.Col>
            </Grid>
            <Textarea
              label="Description (alt text)"
              placeholder="Describe this image..."
              value={editDescription}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setEditDescription(e.target.value)}
            />
            <TagsInput
              label="Tags"
              placeholder="Press Enter to add tag"
              value={editTags}
              onChange={setEditTags}
              clearable
              description="Type a tag and press Enter to add it"
            />
            <Group justify="space-between" mt="md">
              <Button
                variant="light"
                color="blue"
                leftSection={<IconPlus size={16} />}
                onClick={() => handleCreatePost(selectedMedia)}
              >
                Create Post
              </Button>
              <Group>
                <Button variant="light" onClick={() => setDetailModalOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={handleSaveDetails} loading={saving}>
                  Save
                </Button>
              </Group>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* Create Folder Modal */}
      <Modal
        opened={folderModalOpen}
        onClose={() => setFolderModalOpen(false)}
        title="Create Folder"
        size="sm"
      >
        <Stack>
          <TextInput
            label="Folder name"
            placeholder="My images"
            value={newFolderName}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewFolderName(e.target.value)}
          />
          <Group justify="flex-end">
            <Button variant="light" onClick={() => setFolderModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateFolder}>
              Create
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        opened={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setDeleteTarget(null);
        }}
        title="Confirm Delete"
        size="sm"
        centered
      >
        <Stack>
          <Text>
            {deleteTarget?.type === 'single'
              ? 'Are you sure you want to delete this media? This cannot be undone.'
              : `Are you sure you want to delete ${deleteTarget?.count} selected item${(deleteTarget?.count ?? 0) > 1 ? 's' : ''}? This cannot be undone.`
            }
          </Text>
          <Group justify="flex-end" mt="md">
            <Button
              variant="light"
              onClick={() => {
                setDeleteModalOpen(false);
                setDeleteTarget(null);
              }}
            >
              Cancel
            </Button>
            <Button
              color="red"
              onClick={confirmDelete}
              loading={bulkDeleting}
            >
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Floating Action Bar for bulk operations - shows when items are selected */}
      {!selectionMode && selectedItems.length > 0 && (
        <Paper
          shadow="lg"
          radius="lg"
          p="md"
          style={{
            position: 'fixed',
            bottom: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            backgroundColor: isDark ? 'var(--mantine-color-dark-6)' : 'white',
            border: `1px solid ${isDark ? 'var(--mantine-color-dark-4)' : 'var(--mantine-color-gray-3)'}`,
          }}
        >
          <Group gap="xs">
            <Tooltip label={selectedItems.length === filteredItems.length ? 'Deselect all' : 'Select all'}>
              <ActionIcon
                variant="light"
                size="lg"
                onClick={handleSelectAll}
              >
                {selectedItems.length === filteredItems.length
                  ? <IconSquareCheck size={20} />
                  : <IconSquare size={20} />
                }
              </ActionIcon>
            </Tooltip>
            <Badge size="lg" variant="light" color="violet">
              {selectedItems.length} selected
            </Badge>
          </Group>

          <Group gap="sm">
            <Tooltip label={selectedItems.length > 10 ? 'Max 10 images for carousel' : ''}>
              <Button
                variant="light"
                color="blue"
                leftSection={<IconPlus size={16} />}
                onClick={handleBulkCreatePost}
                disabled={selectedItems.length > 10}
              >
                Create Post
              </Button>
            </Tooltip>
            <Button
              variant="light"
              color="red"
              leftSection={<IconTrash size={16} />}
              onClick={handleBulkDelete}
              loading={bulkDeleting}
            >
              Delete
            </Button>
            <Button
              variant="subtle"
              color="gray"
              leftSection={<IconX size={16} />}
              onClick={handleClearSelection}
            >
              Clear
            </Button>
          </Group>
        </Paper>
      )}
    </Box>
  );
};

export default MediaLibraryView;
