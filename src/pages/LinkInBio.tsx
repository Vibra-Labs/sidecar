import React, { useState, useEffect, useRef, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Container,
  Text,
  Button,
  Group,
  Stack,
  TextInput,
  Textarea,
  Modal,
  ActionIcon,
  Avatar,
  Switch,
  ColorSwatch,
  ColorPicker,
  Select,
  SimpleGrid,
  Paper,
  Tooltip,
  CopyButton,
  Loader,
  Center,
  Divider,
  FileButton,
  Popover,
  UnstyledButton,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { useTranslation } from 'react-i18next';
import {
  IconPlus,
  IconPencil,
  IconTrash,
  IconLink,
  IconGripVertical,
  IconExternalLink,
  IconCopy,
  IconCheck,
  IconUpload,
  IconQrcode,
  IconDownload,
  IconLock,
} from '@tabler/icons-react';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '../contexts/AuthContext';
import { useBilling } from '../contexts/BillingContext';
import linkInBioService from '../services/linkInBioService';
import analyticsService from '../services/analyticsService';
import mediaUploadService from '../services/mediaUploadService';
import LinkInBioView, { LinkInBioLink, LinkInBioPageView } from '../components/linkInBio/LinkInBioView';
import {
  DEFAULT_LINK_THEME,
  FREE_THEME_COUNT,
  getClickRate,
  getLinkLimit,
  getPageLimit,
  isThemeLocked,
  normalizeLinkUrl,
  LinkAnalyticsSummary,
  ThemePreset,
} from '../utils/linkInBio';
import './LinkInBio.css';

export type LinkInBioProps = Record<string, never>;

/** A link as the editor sees it (adds owner-only fields to the public shape). */
interface EditorLink extends LinkInBioLink {
  isActive?: boolean;
  clicks?: number;
}

/** A Link in bio page as returned by the owner API. */
interface EditorPage extends LinkInBioPageView {
  id: string;
  slug: string;
  isPublished?: boolean;
  links?: EditorLink[];
  seoTitle?: string;
  seoDescription?: string;
}

interface PageAnalytics {
  summary?: LinkAnalyticsSummary;
  topLinks?: EditorLink[];
}

type LinkForm = {
  title: string;
  url: string;
  thumbnailUrl: string;
};

interface UpdatePageOptions {
  silent?: boolean;
}

type ThemeColorKey = 'backgroundColor' | 'textColor' | 'buttonColor' | 'buttonTextColor';
type SlugStatus = null | 'checking' | 'taken';
type MobileView = 'edit' | 'preview';

interface PresetAvatar {
  id: string;
  url: string;
}

interface CustomColorField {
  key: ThemeColorKey;
  label: string;
  default: string;
}

// Preset avatars - abstract/illustrated profile pictures
const PRESET_AVATARS: PresetAvatar[] = [
  { id: 'gradient-1', url: 'https://api.dicebear.com/7.x/shapes/svg?seed=felix&backgroundColor=b6e3f4' },
  { id: 'gradient-2', url: 'https://api.dicebear.com/7.x/shapes/svg?seed=aneka&backgroundColor=c0aede' },
  { id: 'gradient-3', url: 'https://api.dicebear.com/7.x/shapes/svg?seed=mimi&backgroundColor=ffd5dc' },
  { id: 'gradient-4', url: 'https://api.dicebear.com/7.x/shapes/svg?seed=leo&backgroundColor=d1f4d1' },
  { id: 'gradient-5', url: 'https://api.dicebear.com/7.x/shapes/svg?seed=zara&backgroundColor=ffdfba' },
  { id: 'gradient-6', url: 'https://api.dicebear.com/7.x/shapes/svg?seed=nova&backgroundColor=bae1ff' },
  { id: 'initials-1', url: 'https://api.dicebear.com/7.x/initials/svg?seed=AB&backgroundColor=7c3aed' },
  { id: 'initials-2', url: 'https://api.dicebear.com/7.x/initials/svg?seed=XY&backgroundColor=059669' },
  { id: 'abstract-1', url: 'https://api.dicebear.com/7.x/thumbs/svg?seed=happy&backgroundColor=ffd93d' },
  { id: 'abstract-2', url: 'https://api.dicebear.com/7.x/thumbs/svg?seed=cool&backgroundColor=6bcb77' },
  { id: 'abstract-3', url: 'https://api.dicebear.com/7.x/thumbs/svg?seed=star&backgroundColor=ff6b6b' },
  { id: 'abstract-4', url: 'https://api.dicebear.com/7.x/thumbs/svg?seed=love&backgroundColor=4d96ff' },
];

// Defaults and swatches for the color pickers are the user's page colors, not app chrome
const CUSTOM_COLOR_FIELDS: CustomColorField[] = [
  { key: 'backgroundColor', label: 'Background', default: DEFAULT_LINK_THEME.backgroundColor },
  { key: 'textColor', label: 'Text', default: DEFAULT_LINK_THEME.textColor },
  { key: 'buttonColor', label: 'Button', default: DEFAULT_LINK_THEME.buttonColor },
  { key: 'buttonTextColor', label: 'Button text', default: DEFAULT_LINK_THEME.buttonTextColor },
];
const COLOR_SWATCHES: string[] = ['#ffffff', '#000000', '#7c3aed', '#059669', '#dc2626', '#f59e0b', '#3b82f6', '#ec4899', '#6366f1', '#14b8a6'];

const BUTTON_STYLES: { value: string; label: string }[] = [
  { value: 'rounded', label: 'Rounded' },
  { value: 'pill', label: 'Pill' },
  { value: 'square', label: 'Square' },
];

const getErrorMessage = (error: unknown): string | undefined => (error as Error | null)?.message;

const EMPTY_LINK_FORM: LinkForm = { title: '', url: '', thumbnailUrl: '' };

const LinkInBio = (): JSX.Element => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isPremium } = useBilling();

  const [pages, setPages] = useState<EditorPage[]>([]);
  const [selectedPage, setSelectedPage] = useState<EditorPage | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [analytics, setAnalytics] = useState<PageAnalytics | null>(null);

  // Modal states
  const [createModalOpen, { open: openCreateModal, close: closeCreateModal }] = useDisclosure(false);
  const [linkModalOpen, { open: openLinkModal, close: closeLinkModal }] = useDisclosure(false);
  const [avatarModalOpen, { open: openAvatarModal, close: closeAvatarModal }] = useDisclosure(false);
  const [qrModalOpen, { open: openQrModal, close: closeQrModal }] = useDisclosure(false);
  const [editingLink, setEditingLink] = useState<EditorLink | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState<boolean>(false);
  const [mobileView, setMobileView] = useState<MobileView>('edit');
  const qrRef = useRef<HTMLDivElement>(null);

  // Form states
  const [newPageTitle, setNewPageTitle] = useState<string>('');
  const [newPageSlug, setNewPageSlug] = useState<string>('');
  const [linkForm, setLinkForm] = useState<LinkForm>(EMPTY_LINK_FORM);
  const [slugDraft, setSlugDraft] = useState<string>('');
  const [slugStatus, setSlugStatus] = useState<SlugStatus>(null);

  // Track component mount state to prevent state updates after unmount
  const isMounted = useRef<boolean>(true);

  const loadPages = useCallback(async (): Promise<void> => {
    try {
      setLoading(true);
      const result = await linkInBioService.getPages();

      if (!isMounted.current) return;

      const loaded = (result.pages || []) as EditorPage[];
      setPages(loaded);
      // Keep the current selection (refreshed from the server), or pick the first page
      setSelectedPage((prev) => loaded.find((p) => p.id === prev?.id) || loaded[0] || null);
    } catch (error) {
      console.error('[LinkInBio] Failed to load pages:', error);
      if (isMounted.current) {
        notifications.show({
          title: 'Error',
          message: 'Failed to load your Link in Bio pages.',
          color: 'red',
        });
      }
    } finally {
      if (isMounted.current) {
        setLoading(false);
      }
    }
  }, []);

  // Load pages on mount
  useEffect(() => {
    isMounted.current = true;
    loadPages();
    analyticsService.trackEvent('link_in_bio', { action: 'page_view', label: 'link_in_bio_dashboard' });

    return (): void => {
      isMounted.current = false;
    };
  }, [loadPages]);

  const selectedPageId = selectedPage?.id;
  const savedSlug = selectedPage?.slug;

  // Load analytics when a different page is selected (not on every edit)
  useEffect(() => {
    if (!selectedPageId) return;
    setAnalytics(null);
    linkInBioService.getAnalytics(selectedPageId, 30)
      .then((result) => {
        if (isMounted.current) setAnalytics(result as PageAnalytics);
      })
      .catch((error: unknown) => {
        console.error('[LinkInBio] Failed to load analytics:', error);
      });
  }, [selectedPageId]);

  // Keep the slug field in sync with the saved slug
  useEffect(() => {
    setSlugDraft(savedSlug || '');
    setSlugStatus(null);
  }, [selectedPageId, savedSlug]);

  const linkCount = selectedPage?.links?.length || 0;
  const linkLimit = getLinkLimit(isPremium);
  const isAtLinkLimit = linkCount >= linkLimit;
  const canCreatePage = pages.length > 0 && pages.length < getPageLimit(isPremium);

  const replaceSelectedPage = (updatedPage: EditorPage): void => {
    setSelectedPage(updatedPage);
    setPages((prev) => prev.map((p) => (p.id === updatedPage.id ? updatedPage : p)));
  };

  const handleCreatePage = async (): Promise<void> => {
    if (!newPageTitle.trim()) {
      notifications.show({ title: 'Error', message: 'Title is required', color: 'red' });
      return;
    }

    try {
      setSaving(true);
      const result = await linkInBioService.createPage({
        title: newPageTitle,
        slug: newPageSlug || undefined,
        // photoURL may be null; it is sent as-is (null), as before
        avatarUrl: user?.photoURL as string | undefined,
      });
      const createdPage = result.page as EditorPage;

      setPages([createdPage, ...pages]);
      setSelectedPage(createdPage);
      closeCreateModal();
      setNewPageTitle('');
      setNewPageSlug('');

      notifications.show({
        title: 'Page Created',
        message: 'Your Link in Bio page has been created!',
        color: 'green',
      });

      analyticsService.trackEvent('link_in_bio', { action: 'page_created', label: createdPage.slug });
    } catch (error) {
      console.error('Failed to create page:', error);
      notifications.show({
        title: 'Error',
        message: getErrorMessage(error) || 'Failed to create page.',
        color: 'red',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePage = async (updates: Partial<EditorPage>, { silent = false }: UpdatePageOptions = {}): Promise<void> => {
    if (!selectedPage) return;

    try {
      setSaving(true);
      await linkInBioService.updatePage(selectedPage.id, updates);
      replaceSelectedPage({ ...selectedPage, ...updates });

      // Only show notification for non-silent updates
      if (!silent) {
        notifications.show({
          title: 'Saved',
          message: 'Your changes have been saved.',
          color: 'green',
        });
      }
    } catch (error) {
      console.error('Failed to update page:', error);
      notifications.show({
        title: 'Error',
        message: getErrorMessage(error) || 'Failed to save changes.',
        color: 'red',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSlugBlur = async (): Promise<void> => {
    if (!selectedPage) return;
    const nextSlug = linkInBioService.generateSlug(slugDraft);

    if (!nextSlug || nextSlug === selectedPage.slug) {
      setSlugDraft(selectedPage.slug);
      setSlugStatus(null);
      return;
    }

    try {
      setSlugStatus('checking');
      const { available } = (await linkInBioService.checkSlugAvailability(nextSlug)) as { available?: boolean };
      if (!isMounted.current) return;
      if (!available) {
        setSlugStatus('taken');
        return;
      }

      const result = (await linkInBioService.updatePage(selectedPage.id, { slug: nextSlug })) as { page?: { slug?: string } };
      if (!isMounted.current) return;
      replaceSelectedPage({ ...selectedPage, slug: result?.page?.slug || nextSlug });
      setSlugStatus(null);
      notifications.show({ title: 'Saved', message: 'Your page URL has been updated.', color: 'green' });
    } catch (error) {
      console.error('[LinkInBio] Failed to update slug:', error);
      if (!isMounted.current) return;
      setSlugStatus(null);
      notifications.show({
        title: 'Error',
        message: getErrorMessage(error) || 'Failed to update the page URL.',
        color: 'red',
      });
    }
  };

  const handleTogglePublish = async (): Promise<void> => {
    if (!selectedPage) {
      console.warn('[LinkInBio] handleTogglePublish called without selectedPage');
      return;
    }

    const pageId = selectedPage.id;
    const newPublishState = !selectedPage.isPublished;

    try {
      setSaving(true);
      await linkInBioService.togglePublish(pageId, newPublishState);

      // Only update state if component is still mounted
      if (!isMounted.current) return;

      const updated: EditorPage = { ...selectedPage, isPublished: newPublishState };
      setSelectedPage(updated);
      setPages((prevPages) => prevPages.map((p) => (p.id === pageId ? updated : p)));

      notifications.show({
        title: newPublishState ? 'Published' : 'Unpublished',
        message: newPublishState
          ? 'Your page is now live!'
          : 'Your page is no longer visible.',
        color: newPublishState ? 'green' : 'orange',
      });
    } catch (error) {
      console.error('[LinkInBio] Failed to toggle publish:', error);
      if (isMounted.current) {
        notifications.show({
          title: 'Error',
          message: getErrorMessage(error) || 'Failed to update publish status.',
          color: 'red',
        });
      }
    } finally {
      if (isMounted.current) {
        setSaving(false);
      }
    }
  };

  const handleAddLink = async (): Promise<void> => {
    if (!selectedPage || !linkForm.title.trim() || !linkForm.url.trim()) {
      notifications.show({ title: 'Error', message: 'Title and URL are required', color: 'red' });
      return;
    }

    try {
      setSaving(true);
      const result = await linkInBioService.addLink(selectedPage.id, {
        ...linkForm,
        url: normalizeLinkUrl(linkForm.url),
      });

      replaceSelectedPage({
        ...selectedPage,
        links: [...(selectedPage.links || []), result.link as EditorLink],
      });

      closeLinkModal();
      setLinkForm(EMPTY_LINK_FORM);

      notifications.show({
        title: 'Link Added',
        message: 'Your link has been added!',
        color: 'green',
      });
    } catch (error) {
      console.error('[LinkInBio] Failed to add link:', error);

      // Link limit errors come back from the API with an upgrade hint
      if (!isPremium && /upgrade|limit/i.test(getErrorMessage(error) || '')) {
        notifications.show({
          title: 'Link Limit Reached',
          message: `The Free plan allows ${getLinkLimit(false)} links per page. Upgrade to Pro to add more.`,
          color: 'violet',
          autoClose: 5000,
        });
      } else {
        notifications.show({
          title: 'Error',
          message: getErrorMessage(error) || 'Failed to add link.',
          color: 'red',
        });
      }
    } finally {
      if (isMounted.current) {
        setSaving(false);
      }
    }
  };

  const handleUpdateLink = async (): Promise<void> => {
    if (!selectedPage || !editingLink) return;

    const normalizedForm: LinkForm = { ...linkForm, url: normalizeLinkUrl(linkForm.url) };

    try {
      setSaving(true);
      await linkInBioService.updateLink(selectedPage.id, editingLink.id, normalizedForm);

      const updatedLinks = (selectedPage.links ?? []).map((l) =>
        l.id === editingLink.id ? { ...l, ...normalizedForm } : l
      );
      replaceSelectedPage({ ...selectedPage, links: updatedLinks });

      closeLinkModal();
      setEditingLink(null);
      setLinkForm(EMPTY_LINK_FORM);

      notifications.show({
        title: 'Link Updated',
        message: 'Your link has been updated!',
        color: 'green',
      });
    } catch (error) {
      console.error('Failed to update link:', error);
      notifications.show({
        title: 'Error',
        message: getErrorMessage(error) || 'Failed to update link.',
        color: 'red',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLink = async (link: EditorLink): Promise<void> => {
    if (!selectedPage) return;
    if (!window.confirm(t('linkInBio.links.confirmDelete', { defaultValue: 'Delete "{{title}}"?', title: link.title }))) {
      return;
    }

    try {
      await linkInBioService.deleteLink(selectedPage.id, link.id);

      const updatedLinks = (selectedPage.links ?? []).filter((l) => l.id !== link.id);
      replaceSelectedPage({ ...selectedPage, links: updatedLinks });

      notifications.show({
        title: 'Link Deleted',
        message: 'The link has been removed.',
        color: 'green',
      });
    } catch (error) {
      console.error('Failed to delete link:', error);
      notifications.show({
        title: 'Error',
        message: getErrorMessage(error) || 'Failed to delete link.',
        color: 'red',
      });
    }
  };

  const handleToggleLinkActive = async (link: EditorLink): Promise<void> => {
    if (!selectedPage) return;

    try {
      await linkInBioService.updateLink(selectedPage.id, link.id, { isActive: !link.isActive });

      const updatedLinks = (selectedPage.links ?? []).map((l) =>
        l.id === link.id ? { ...l, isActive: !l.isActive } : l
      );
      replaceSelectedPage({ ...selectedPage, links: updatedLinks });
    } catch (error) {
      console.error('Failed to toggle link:', error);
      notifications.show({
        title: 'Error',
        message: getErrorMessage(error) || 'Failed to update link.',
        color: 'red',
      });
    }
  };

  const handleDragEnd = async (result: DropResult): Promise<void> => {
    if (!result.destination || !selectedPage) return;

    const links = Array.from(selectedPage.links || []);
    const [removed] = links.splice(result.source.index, 1);
    links.splice(result.destination.index, 0, removed);

    // Update locally first
    replaceSelectedPage({ ...selectedPage, links });

    // Then save to server
    try {
      await linkInBioService.reorderLinks(selectedPage.id, links.map((l) => l.id));
    } catch (error) {
      console.error('Failed to reorder links:', error);
      // Revert on error
      loadPages();
    }
  };

  const openAddLink = (): void => {
    setEditingLink(null);
    setLinkForm(EMPTY_LINK_FORM);
    openLinkModal();
  };

  const openEditLink = (link: EditorLink): void => {
    setEditingLink(link);
    setLinkForm({
      title: link.title as string,
      url: link.url as string,
      thumbnailUrl: link.thumbnailUrl || '',
    });
    openLinkModal();
  };

  const handleDeletePage = async (): Promise<void> => {
    if (!selectedPage) return;
    if (!window.confirm('Are you sure you want to delete this page?')) return;

    try {
      await linkInBioService.deletePage(selectedPage.id);
      const remaining = pages.filter((p) => p.id !== selectedPage.id);
      setPages(remaining);
      setSelectedPage(remaining[0] || null);
      notifications.show({
        title: 'Deleted',
        message: 'Page has been deleted.',
        color: 'green',
      });
    } catch (error) {
      console.error('Failed to delete page:', error);
      notifications.show({
        title: 'Error',
        message: getErrorMessage(error) || 'Failed to delete page. Please try again.',
        color: 'red',
      });
    }
  };

  // Avatar selection and upload handlers
  const handleSelectPresetAvatar = async (avatarUrl: string): Promise<void> => {
    if (!selectedPage) return;

    try {
      setSelectedPage({ ...selectedPage, avatarUrl });
      await handleUpdatePage({ avatarUrl });
      closeAvatarModal();
      notifications.show({
        title: 'Avatar Updated',
        message: 'Your profile picture has been updated.',
        color: 'green',
      });
    } catch (error) {
      console.error('Failed to update avatar:', error);
    }
  };

  // Compress image using canvas
  const compressImage = (file: File, maxSize: number = 800, quality: number = 0.8): Promise<File> => {
    return new Promise<File>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e: ProgressEvent<FileReader>): void => {
        const img = new Image();
        img.onload = () => {
          // Calculate new dimensions (max 800x800 for avatars)
          let { width, height } = img;
          if (width > maxSize || height > maxSize) {
            if (width > height) {
              height = (height / width) * maxSize;
              width = maxSize;
            } else {
              width = (width / height) * maxSize;
              height = maxSize;
            }
          }

          // Create canvas and draw resized image
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
          ctx.drawImage(img, 0, 0, width, height);

          // Convert to blob with compression
          canvas.toBlob(
            (blob: Blob | null) => {
              if (blob) {
                const compressedFile = new File([blob], file.name, {
                  type: 'image/jpeg',
                  lastModified: Date.now(),
                });
                resolve(compressedFile);
              } else {
                reject(new Error('Failed to compress image'));
              }
            },
            'image/jpeg',
            quality
          );
        };
        img.onerror = () => reject(new Error('Failed to load image'));
        img.src = e.target?.result as string;
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  };

  const handleAvatarUpload = async (file: File | null): Promise<void> => {
    if (!file || !selectedPage || !user) return;

    if (!file.type.startsWith('image/')) {
      notifications.show({
        title: 'Invalid File',
        message: 'Please upload an image file.',
        color: 'red',
      });
      return;
    }

    // Validate file size (max 20MB before compression)
    if (file.size > 20 * 1024 * 1024) {
      notifications.show({
        title: 'File Too Large',
        message: 'Please upload an image smaller than 20MB.',
        color: 'red',
      });
      return;
    }

    try {
      setUploadingAvatar(true);

      // Compress if over 1MB
      let fileToUpload = file;
      if (file.size > 1 * 1024 * 1024) {
        notifications.show({
          title: 'Compressing Image',
          message: 'Optimizing your image for upload...',
          color: 'blue',
          autoClose: 2000,
        });
        fileToUpload = await compressImage(file, 800, 0.85);
      }

      const uploads = await mediaUploadService.uploadImages([fileToUpload], user.uid, {
        registerInLibrary: false,
      });

      if (uploads.length > 0) {
        const avatarUrl = uploads[0].url;
        setSelectedPage({ ...selectedPage, avatarUrl });
        await handleUpdatePage({ avatarUrl });
        closeAvatarModal();
        notifications.show({
          title: 'Avatar Uploaded',
          message: 'Your profile picture has been uploaded.',
          color: 'green',
        });
      }
    } catch (error) {
      console.error('Failed to upload avatar:', error);
      notifications.show({
        title: 'Upload Failed',
        message: 'Failed to upload image. Please try again.',
        color: 'red',
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  // Download QR code as PNG
  const handleDownloadQr = useCallback((): void => {
    if (!qrRef.current) return;

    const svg = qrRef.current.querySelector('svg');
    if (!svg) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const svgData = new XMLSerializer().serializeToString(svg);
    const img = new Image();

    img.onload = () => {
      canvas.width = 512;
      canvas.height = 512;
      // QR codes need a white quiet zone to scan reliably
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, 512, 512);

      const link = document.createElement('a');
      link.download = `${selectedPage?.slug || 'qrcode'}-qr.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.onerror = () => console.error('[LinkInBio] Failed to render QR code for download');

    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  }, [selectedPage?.slug]);

  const handleSelectTheme = (preset: ThemePreset, isLocked: boolean): void => {
    if (isLocked) {
      notifications.show({
        title: 'Pro theme',
        message: 'This theme is available on the Pro plan.',
        color: 'gray',
      });
      return;
    }
    if (!selectedPage) return;
    setSelectedPage({ ...selectedPage, theme: preset.theme });
    handleUpdatePage({ theme: preset.theme }, { silent: true });
  };

  const handleSelectButtonStyle = (value: string): void => {
    if (!selectedPage) return;
    const theme = { ...selectedPage.theme, buttonStyle: value };
    setSelectedPage({ ...selectedPage, theme });
    handleUpdatePage({ theme }, { silent: true });
  };

  const setThemeColor = (key: ThemeColorKey, color: string): void => {
    if (!selectedPage) return;
    setSelectedPage({ ...selectedPage, theme: { ...selectedPage.theme, [key]: color } });
  };

  const publicUrl = selectedPage ? linkInBioService.getPublicUrl(selectedPage.slug) : '';
  const displayUrl = publicUrl.replace(/^https?:\/\//, '');

  if (loading) {
    return (
      <Center h={400}>
        <Loader size="lg" />
      </Center>
    );
  }

  const copyButton = (size: string = 'sm'): JSX.Element => (
    <CopyButton value={publicUrl}>
      {({ copied, copy }) => (
        <Tooltip label={copied ? t('linkInBio.copied', 'Copied') : t('linkInBio.copyUrl', 'Copy URL')}>
          <ActionIcon
            variant="subtle"
            color={copied ? 'green' : 'gray'}
            size={size}
            onClick={copy}
            aria-label={t('linkInBio.copyUrl', 'Copy URL')}
          >
            {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
          </ActionIcon>
        </Tooltip>
      )}
    </CopyButton>
  );

  const stats = [
    { key: 'views', label: t('linkInBio.stats.views', 'Views'), value: analytics?.summary?.totalViews || 0 },
    { key: 'clicks', label: t('linkInBio.stats.clicks', 'Clicks'), value: analytics?.summary?.totalClicks || 0 },
    { key: 'ctr', label: t('linkInBio.stats.ctr', 'Click rate'), value: getClickRate(analytics?.summary) },
  ];

  const themePresets = linkInBioService.getThemePresets();
  const activeLinks = (selectedPage?.links || []).filter((l) => l.isActive);

  return (
    <>
      <Helmet>
        <title>Link in Bio - Sidecar</title>
      </Helmet>

      <Container size={1200} px={0}>
        <header className="lib-header">
          <div style={{ minWidth: 0 }}>
            <Text component="h1" m={0} fz={28} lh="34px" fw={650} style={{ letterSpacing: '-0.02em' }}>
              {t('linkInBio.title', 'Link in bio')}
            </Text>
            {selectedPage ? (
              <div className="lib-subline">
                <span className={`sc-badge ${selectedPage.isPublished ? 'sc-badge-success' : ''}`}>
                  {selectedPage.isPublished ? t('linkInBio.published', 'Published') : t('linkInBio.draft', 'Draft')}
                </span>
                <a className="lib-url" href={publicUrl} target="_blank" rel="noopener noreferrer">
                  {displayUrl}
                </a>
                {copyButton()}
              </div>
            ) : (
              <Text m={0} mt={4} fz={15} lh="22px" c="dimmed">
                {t('linkInBio.subtitle', 'One public page with all your links, for your social profile bios.')}
              </Text>
            )}
          </div>

          {selectedPage && (
            <div className="lib-header-actions">
              {pages.length > 1 && (
                <Select
                  aria-label={t('linkInBio.selectPage', 'Select page')}
                  value={selectedPage.id}
                  onChange={(value: string | null) => {
                    const page = pages.find((p) => p.id === value);
                    if (page) setSelectedPage(page);
                  }}
                  data={pages.map((p) => ({ value: p.id, label: p.title as string }))}
                  allowDeselect={false}
                  w={180}
                />
              )}
              {canCreatePage && (
                <Button variant="default" leftSection={<IconPlus size={16} />} onClick={openCreateModal}>
                  {t('linkInBio.newPage', 'New page')}
                </Button>
              )}
              {selectedPage.isPublished && (
                <Tooltip label={t('linkInBio.qrCode', 'QR code')}>
                  <ActionIcon variant="default" size={36} onClick={openQrModal} aria-label={t('linkInBio.qrCode', 'QR code')}>
                    <IconQrcode size={18} />
                  </ActionIcon>
                </Tooltip>
              )}
              {selectedPage.isPublished && (
                <Tooltip label={t('linkInBio.openPage', 'Open page')}>
                  <ActionIcon
                    variant="default"
                    size={36}
                    component="a"
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('linkInBio.openPage', 'Open page')}
                  >
                    <IconExternalLink size={18} />
                  </ActionIcon>
                </Tooltip>
              )}
              <Button
                variant={selectedPage.isPublished ? 'default' : 'filled'}
                onClick={handleTogglePublish}
                loading={saving}
              >
                {selectedPage.isPublished ? t('linkInBio.unpublish', 'Unpublish') : t('linkInBio.publish', 'Publish')}
              </Button>
            </div>
          )}
        </header>

        {pages.length === 0 || !selectedPage ? (
          <div className="sc-empty">
            <Stack align="center" gap="sm">
              <IconLink size={32} color="var(--ink-muted)" aria-hidden="true" />
              <Text component="h2" m={0} fz={16} lh="24px" fw={600}>
                {t('linkInBio.empty.title', 'No Link in Bio page yet')}
              </Text>
              <Text c="dimmed" fz={14} maw={400}>
                {t('linkInBio.empty.body', 'Create a page, add your links, then publish it and paste its URL into your social bios.')}
              </Text>
              <Button onClick={openCreateModal} mt="xs">
                {t('linkInBio.empty.action', 'Create page')}
              </Button>
            </Stack>
          </div>
        ) : (
          <>
            <section className="lib-stats" aria-label={t('linkInBio.stats.label', 'Last 30 days')}>
              {stats.map((stat) => (
                <div key={stat.key} className="sc-stat">
                  <div className="sc-stat-label">{stat.label}</div>
                  <div className="sc-stat-value">{analytics ? stat.value : '—'}</div>
                  <span className="sc-delta">{t('linkInBio.stats.range', 'Last 30 days')}</span>
                </div>
              ))}
            </section>

            <div className="sc-seg lib-view-toggle" role="group" aria-label={t('linkInBio.viewToggle', 'Editor or preview')}>
              <button type="button" aria-pressed={mobileView === 'edit'} onClick={() => setMobileView('edit')}>
                {t('linkInBio.edit', 'Edit')}
              </button>
              <button type="button" aria-pressed={mobileView === 'preview'} onClick={() => setMobileView('preview')}>
                {t('linkInBio.preview', 'Preview')}
              </button>
            </div>

            <div className="lib-layout" data-view={mobileView}>
              <div className="lib-editor">
                {/* Profile */}
                <section className="sc-card lib-card" aria-labelledby="lib-profile">
                  <h2 id="lib-profile" className="lib-card-title">{t('linkInBio.profile.title', 'Profile')}</h2>
                  <Group gap="md" wrap="nowrap">
                    <UnstyledButton
                      onClick={openAvatarModal}
                      aria-label={t('linkInBio.profile.changePicture', 'Change picture')}
                      className="lib-avatar-btn"
                    >
                      <Avatar src={selectedPage.avatarUrl} size={64} radius="xl">
                        {selectedPage.title?.charAt(0)}
                      </Avatar>
                    </UnstyledButton>
                    <Button variant="default" size="xs" onClick={openAvatarModal}>
                      {t('linkInBio.profile.changePicture', 'Change picture')}
                    </Button>
                  </Group>
                  <TextInput
                    label={t('linkInBio.profile.pageTitle', 'Page title')}
                    value={selectedPage.title}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSelectedPage({ ...selectedPage, title: e.target.value })}
                    onBlur={() => handleUpdatePage({ title: selectedPage.title })}
                  />
                  <Textarea
                    label={t('linkInBio.profile.bio', 'Bio')}
                    placeholder={t('linkInBio.profile.bioPlaceholder', 'Tell visitors about yourself...')}
                    value={selectedPage.bio || ''}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setSelectedPage({ ...selectedPage, bio: e.target.value })}
                    onBlur={() => handleUpdatePage({ bio: selectedPage.bio })}
                    minRows={2}
                    autosize
                  />
                </section>

                {/* Links */}
                <section className="sc-card lib-card lib-card-flush" aria-labelledby="lib-links">
                  <div className="lib-card-head">
                    <div>
                      <h2 id="lib-links" className="lib-card-title">{t('linkInBio.links.title', 'Links')}</h2>
                      <p className="lib-muted">
                        {t('linkInBio.links.count', {
                          defaultValue: '{{count}} of {{limit}} links',
                          count: linkCount,
                          limit: linkLimit,
                        })}
                        {!isPremium && isAtLinkLimit && (
                          <>
                            {' · '}
                            <a className="sc-link" href="/app/upgrade">
                              {t('linkInBio.links.upgrade', 'Upgrade to add more')}
                            </a>
                          </>
                        )}
                      </p>
                    </div>
                    <Button
                      leftSection={<IconPlus size={16} />}
                      variant="light"
                      onClick={openAddLink}
                      disabled={isAtLinkLimit}
                    >
                      {t('linkInBio.links.add', 'Add link')}
                    </Button>
                  </div>

                  {linkCount === 0 ? (
                    <p className="lib-muted lib-links-empty">
                      {t('linkInBio.links.empty', 'No links yet. Use "Add link" to add the first one.')}
                    </p>
                  ) : (
                    <DragDropContext onDragEnd={handleDragEnd}>
                      <Droppable droppableId="links">
                        {(dropProvided) => (
                          <ul className="lib-rows" {...dropProvided.droppableProps} ref={dropProvided.innerRef}>
                            {(selectedPage.links || []).map((link, index) => (
                              <Draggable key={link.id} draggableId={link.id} index={index}>
                                {(provided, snapshot) => (
                                  <li
                                    ref={provided.innerRef}
                                    {...provided.draggableProps}
                                    className={`lib-row${snapshot.isDragging ? ' is-dragging' : ''}${link.isActive ? '' : ' is-hidden'}`}
                                    style={provided.draggableProps.style}
                                  >
                                    <span
                                      className="lib-handle"
                                      {...provided.dragHandleProps}
                                      aria-label={t('linkInBio.links.reorder', { defaultValue: 'Reorder {{title}}', title: link.title })}
                                    >
                                      <IconGripVertical size={18} aria-hidden="true" />
                                    </span>
                                    <div className="lib-row-main">
                                      <span className="lib-row-title">{link.title}</span>
                                      <a className="lib-row-url" href={link.url} target="_blank" rel="noopener noreferrer">
                                        {link.url}
                                      </a>
                                      <span className="lib-row-clicks-inline">
                                        {t('linkInBio.links.clicks', { defaultValue: '{{count}} clicks', count: link.clicks || 0 })}
                                      </span>
                                    </div>
                                    <span className="lib-row-clicks">
                                      {t('linkInBio.links.clicks', { defaultValue: '{{count}} clicks', count: link.clicks || 0 })}
                                    </span>
                                    <Switch
                                      size="sm"
                                      checked={!!link.isActive}
                                      onChange={() => handleToggleLinkActive(link)}
                                      aria-label={t('linkInBio.links.show', { defaultValue: 'Show {{title}} on page', title: link.title })}
                                    />
                                    <ActionIcon
                                      variant="subtle"
                                      color="gray"
                                      size={32}
                                      onClick={() => openEditLink(link)}
                                      aria-label={t('linkInBio.links.edit', { defaultValue: 'Edit {{title}}', title: link.title })}
                                    >
                                      <IconPencil size={16} />
                                    </ActionIcon>
                                    <ActionIcon
                                      variant="subtle"
                                      color="red"
                                      size={32}
                                      onClick={() => handleDeleteLink(link)}
                                      aria-label={t('linkInBio.links.delete', { defaultValue: 'Delete {{title}}', title: link.title })}
                                    >
                                      <IconTrash size={16} />
                                    </ActionIcon>
                                  </li>
                                )}
                              </Draggable>
                            ))}
                            {dropProvided.placeholder}
                          </ul>
                        )}
                      </Droppable>
                    </DragDropContext>
                  )}
                </section>

                {/* Appearance */}
                <section className="sc-card lib-card" aria-labelledby="lib-appearance">
                  <h2 id="lib-appearance" className="lib-card-title">{t('linkInBio.appearance.title', 'Appearance')}</h2>

                  <div>
                    <div className="sc-label">{t('linkInBio.appearance.theme', 'Theme')}</div>
                    {!isPremium && (
                      <p className="lib-muted">
                        {t('linkInBio.appearance.freeThemes', {
                          defaultValue: 'The first {{count}} themes are included in the Free plan. The rest need Pro.',
                          count: FREE_THEME_COUNT,
                        })}
                      </p>
                    )}
                    <div className="lib-themes">
                      {themePresets.map((preset, index) => {
                        const isLocked = isThemeLocked(index, isPremium);
                        const presetName = t(`linkInBio.themes.${preset.id}`, preset.name);
                        const isSelected = selectedPage.theme?.backgroundColor === preset.theme.backgroundColor;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className="lib-theme"
                            aria-pressed={isSelected}
                            aria-label={isLocked ? `${presetName} (Pro)` : presetName}
                            onClick={() => handleSelectTheme(preset, isLocked)}
                          >
                            <span
                              className="lib-theme-swatch"
                              style={{ background: preset.theme.backgroundColor }}
                              aria-hidden="true"
                            >
                              <i style={{ background: preset.theme.buttonColor }} />
                              <i style={{ background: preset.theme.buttonColor }} />
                            </span>
                            <span className="lib-theme-name">
                              {presetName}
                              {isLocked && <IconLock size={12} aria-hidden="true" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="sc-label" id="lib-button-style">{t('linkInBio.appearance.buttonStyle', 'Button style')}</div>
                    <div className="sc-seg lib-seg" role="group" aria-labelledby="lib-button-style">
                      {BUTTON_STYLES.map((style) => (
                        <button
                          key={style.value}
                          type="button"
                          aria-pressed={(selectedPage.theme?.buttonStyle || 'rounded') === style.value}
                          onClick={() => handleSelectButtonStyle(style.value)}
                        >
                          {t(`linkInBio.appearance.buttonStyles.${style.value}`, style.label)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="sc-label">{t('linkInBio.appearance.colors', 'Colors')}</div>
                    {isPremium ? (
                      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing={8} mt={8}>
                        {CUSTOM_COLOR_FIELDS.map(({ key, label, default: defaultColor }) => (
                          <Popover
                            key={key}
                            width={240}
                            position="bottom"
                            withArrow
                            shadow="md"
                            onClose={() => handleUpdatePage({ theme: selectedPage.theme }, { silent: true })}
                          >
                            <Popover.Target>
                              <UnstyledButton className="lib-color">
                                <ColorSwatch color={selectedPage.theme?.[key] || defaultColor} size={28} radius="md" />
                                <span>{t(`linkInBio.appearance.color.${key}`, label)}</span>
                                <span className="lib-color-hex">{selectedPage.theme?.[key] || defaultColor}</span>
                              </UnstyledButton>
                            </Popover.Target>
                            <Popover.Dropdown>
                              <Stack gap="xs">
                                <Text size="xs" fw={500} c="dimmed">
                                  {t(`linkInBio.appearance.color.${key}`, label)}
                                </Text>
                                <ColorPicker
                                  value={selectedPage.theme?.[key] || defaultColor}
                                  onChange={(color: string) => setThemeColor(key, color)}
                                  format="hex"
                                  swatches={COLOR_SWATCHES}
                                  size="sm"
                                />
                                <TextInput
                                  value={selectedPage.theme?.[key] || defaultColor}
                                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                    const color = e.target.value;
                                    if (/^#[0-9A-Fa-f]{0,6}$/.test(color)) setThemeColor(key, color);
                                  }}
                                  size="xs"
                                  placeholder="#000000"
                                  aria-label={t('linkInBio.appearance.hex', 'Hex color')}
                                />
                              </Stack>
                            </Popover.Dropdown>
                          </Popover>
                        ))}
                      </SimpleGrid>
                    ) : (
                      <p className="lib-muted">
                        {t('linkInBio.appearance.colorsPro', 'Custom background, text and button colors are available on Pro.')}{' '}
                        <a className="sc-link" href="/app/upgrade">{t('linkInBio.seePlans', 'See plans')}</a>
                      </p>
                    )}
                  </div>
                </section>

                {/* Top links */}
                <section className="sc-card lib-card" aria-labelledby="lib-top">
                  <div className="lib-card-head lib-card-head-tight">
                    <h2 id="lib-top" className="lib-card-title">{t('linkInBio.top.title', 'Top links')}</h2>
                    <span className="lib-muted">{t('linkInBio.stats.range', 'Last 30 days')}</span>
                  </div>
                  {!analytics ? (
                    <Center py="md"><Loader size="sm" /></Center>
                  ) : (analytics.topLinks || []).length === 0 ? (
                    <p className="lib-muted">{t('linkInBio.top.empty', 'No click data yet')}</p>
                  ) : (
                    <ol className="lib-top">
                      {(analytics.topLinks || []).slice(0, 5).map((link) => (
                        <li key={link.id}>
                          <span className="lib-top-title">{link.title}</span>
                          <span className="lib-top-count">
                            {t('linkInBio.links.clicks', { defaultValue: '{{count}} clicks', count: link.clicks || 0 })}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                {/* Page settings */}
                <section className="sc-card lib-card" aria-labelledby="lib-settings">
                  <h2 id="lib-settings" className="lib-card-title">{t('linkInBio.settings.title', 'Page settings')}</h2>
                  <TextInput
                    label={t('linkInBio.settings.slug', 'Page URL')}
                    description={
                      slugStatus === 'checking'
                        ? t('linkInBio.settings.slugChecking', 'Checking availability…')
                        : t('linkInBio.settings.slugHelp', 'Letters, numbers and dashes. Saved when you leave the field.')
                    }
                    error={slugStatus === 'taken' ? t('linkInBio.settings.slugTaken', 'That URL is already taken') : null}
                    value={slugDraft}
                    leftSection={<Text size="xs" c="dimmed">/link/</Text>}
                    leftSectionWidth={52}
                    rightSection={slugStatus === 'checking' ? <Loader size={14} /> : null}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                      setSlugDraft(e.target.value);
                      if (slugStatus === 'taken') setSlugStatus(null);
                    }}
                    onBlur={handleSlugBlur}
                  />
                  <TextInput
                    label={t('linkInBio.settings.seoTitle', 'SEO title')}
                    placeholder={selectedPage.title}
                    value={selectedPage.seoTitle || ''}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSelectedPage({ ...selectedPage, seoTitle: e.target.value })}
                    onBlur={() => handleUpdatePage({ seoTitle: selectedPage.seoTitle })}
                  />
                  <Textarea
                    label={t('linkInBio.settings.seoDescription', 'SEO description')}
                    placeholder={t('linkInBio.settings.seoPlaceholder', 'A brief description for search engines...')}
                    value={selectedPage.seoDescription || ''}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setSelectedPage({ ...selectedPage, seoDescription: e.target.value })}
                    onBlur={() => handleUpdatePage({ seoDescription: selectedPage.seoDescription })}
                    minRows={2}
                    autosize
                  />
                  <div className="lib-danger">
                    <Button color="red" variant="light" leftSection={<IconTrash size={16} />} onClick={handleDeletePage}>
                      {t('linkInBio.settings.delete', 'Delete page')}
                    </Button>
                  </div>
                </section>
              </div>

              {/* Live preview: same component the public page renders */}
              <aside className="lib-preview" aria-label={t('linkInBio.preview', 'Preview')}>
                <div className="lib-preview-head">
                  <span className="sc-label">{t('linkInBio.preview', 'Preview')}</span>
                  {!selectedPage.isPublished && (
                    <span className="lib-muted">{t('linkInBio.previewDraft', 'Not live until you publish')}</span>
                  )}
                </div>
                <div className="lib-phone">
                  <LinkInBioView page={selectedPage} links={activeLinks} showBranding={!isPremium} isPreview />
                </div>
              </aside>
            </div>
          </>
        )}
      </Container>

      {/* Create Page Modal */}
      <Modal opened={createModalOpen} onClose={closeCreateModal} title={t('linkInBio.create.title', 'Create new page')} centered>
        <Stack gap="md">
          <TextInput
            label={t('linkInBio.profile.pageTitle', 'Page title')}
            placeholder="My Links"
            value={newPageTitle}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewPageTitle(e.target.value)}
            required
          />
          <TextInput
            label={t('linkInBio.create.slug', 'Custom URL (optional)')}
            placeholder="my-links"
            value={newPageSlug}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewPageSlug(e.target.value)}
            description={t('linkInBio.create.slugHelp', 'Leave blank to auto-generate from title')}
            leftSection={<Text size="xs" c="dimmed">/link/</Text>}
            leftSectionWidth={52}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={closeCreateModal}>{t('common.cancel', 'Cancel')}</Button>
            <Button onClick={handleCreatePage} loading={saving}>{t('linkInBio.create.submit', 'Create page')}</Button>
          </Group>
        </Stack>
      </Modal>

      {/* Add/Edit Link Modal */}
      <Modal
        opened={linkModalOpen}
        onClose={closeLinkModal}
        title={editingLink ? t('linkInBio.linkForm.editTitle', 'Edit link') : t('linkInBio.linkForm.addTitle', 'Add link')}
        centered
      >
        <Stack gap="md">
          <TextInput
            label={t('linkInBio.linkForm.title', 'Link title')}
            placeholder="My Website"
            value={linkForm.title}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLinkForm({ ...linkForm, title: e.target.value })}
            required
            data-autofocus
          />
          <TextInput
            label="URL"
            placeholder="https://example.com"
            value={linkForm.url}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLinkForm({ ...linkForm, url: e.target.value })}
            required
            type="url"
            inputMode="url"
          />
          <TextInput
            label={t('linkInBio.linkForm.thumbnail', 'Thumbnail URL (optional)')}
            placeholder="https://example.com/image.jpg"
            value={linkForm.thumbnailUrl}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLinkForm({ ...linkForm, thumbnailUrl: e.target.value })}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={closeLinkModal}>{t('common.cancel', 'Cancel')}</Button>
            <Button onClick={editingLink ? handleUpdateLink : handleAddLink} loading={saving}>
              {editingLink ? t('linkInBio.linkForm.save', 'Save changes') : t('linkInBio.linkForm.add', 'Add link')}
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Avatar Picker Modal */}
      <Modal
        opened={avatarModalOpen}
        onClose={closeAvatarModal}
        title={t('linkInBio.avatar.title', 'Choose profile picture')}
        centered
        size="md"
      >
        <Stack gap="lg">
          <Paper p="md" radius="md" style={{ background: 'var(--surface-sunken)', boxShadow: 'none' }}>
            <Stack align="center" gap="sm">
              <Text size="sm" c="dimmed" ta="center">
                {t('linkInBio.avatar.help', 'Upload a JPG or PNG. Large images are compressed automatically.')}
              </Text>
              <FileButton onChange={handleAvatarUpload} accept="image/*">
                {(props) => (
                  <Button {...props} loading={uploadingAvatar} leftSection={<IconUpload size={16} />}>
                    {t('linkInBio.avatar.upload', 'Upload image')}
                  </Button>
                )}
              </FileButton>
            </Stack>
          </Paper>

          <Divider label={t('linkInBio.avatar.orPreset', 'Or choose a preset')} labelPosition="center" />

          <SimpleGrid cols={{ base: 3, xs: 4 }} spacing="md">
            {PRESET_AVATARS.map((avatar, index) => (
              <UnstyledButton
                key={avatar.id}
                className="lib-preset-avatar"
                aria-pressed={selectedPage?.avatarUrl === avatar.url}
                aria-label={t('linkInBio.avatar.preset', { defaultValue: 'Preset picture {{n}}', n: index + 1 })}
                onClick={() => handleSelectPresetAvatar(avatar.url)}
              >
                <Avatar src={avatar.url} size={60} radius="xl" alt="" />
              </UnstyledButton>
            ))}
          </SimpleGrid>

          {selectedPage?.avatarUrl && (
            <>
              <Divider />
              <Button variant="subtle" color="red" size="sm" onClick={() => handleSelectPresetAvatar('')}>
                {t('linkInBio.avatar.remove', 'Remove profile picture')}
              </Button>
            </>
          )}
        </Stack>
      </Modal>

      {/* QR Code Modal */}
      <Modal opened={qrModalOpen} onClose={closeQrModal} title={t('linkInBio.qrCode', 'QR code')} centered size="sm">
        <Stack align="center" gap="lg" py="md">
          {/* QR stays black on white in both color schemes so it scans */}
          <div ref={qrRef} className="lib-qr">
            <QRCodeSVG value={publicUrl} size={200} level="H" includeMargin style={{ display: 'block' }} />
          </div>

          <Text size="sm" c="dimmed" ta="center" maw={280}>
            {t('linkInBio.qr.help', 'Scan this QR code to open your Link in Bio page')}
          </Text>

          <TextInput value={publicUrl} readOnly w="100%" rightSection={copyButton()} aria-label={t('linkInBio.publicUrl', 'Public URL')} />

          <Button fullWidth leftSection={<IconDownload size={18} />} onClick={handleDownloadQr}>
            {t('linkInBio.qr.download', 'Download QR code')}
          </Button>
        </Stack>
      </Modal>
    </>
  );
};

export default LinkInBio;
