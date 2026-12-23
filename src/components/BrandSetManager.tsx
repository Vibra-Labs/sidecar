import React, { useState, useMemo, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Stack,
  Group,
  Text,
  Button,
  TextInput,
  ColorInput,
  Badge,
  ActionIcon,
  Modal,
  Loader,
  Alert,
  Paper,
  SimpleGrid,
  ThemeIcon,
  Tooltip,
  Avatar,
  UnstyledButton,
  FileButton,
  Image,
  Center,
} from '@mantine/core';
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { storage } from '../firebase';
import {
  IconPlus,
  IconEdit,
  IconTrash,
  IconAlertCircle,
  IconCheck,
  IconX,
  IconUserPlus,
  IconUser,
  IconUpload,
  IconPhoto,
  IconSparkles,
} from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import { useAccount } from '../contexts/AccountContext';
import { CHANNEL_ICONS, CHANNEL_LABELS, ConfiguredChannel } from '../config/channels';
import type { BrandSet } from '../services/brandSetService';
import type { ChannelAccount } from '../services/channelApi';

// Default colors for brand sets
const DEFAULT_COLORS = [
  '#6366f1', // Indigo
  '#8b5cf6', // Purple
  '#ec4899', // Pink
  '#ef4444', // Red
  '#f97316', // Orange
  '#eab308', // Yellow
  '#22c55e', // Green
  '#14b8a6', // Teal
  '#3b82f6', // Blue
  '#6b7280', // Gray
];

interface BrandSetFormData {
  name: string;
  description: string;
  color: string;
  logoUrl: string;
}

interface BrandSetManagerLocationState {
  openCreate?: boolean;
}

/** Account id per channel slot (null when the slot is empty). */
type BrandSetSlots = Partial<Record<string, string | null>>;

const CHANNEL_ENTRIES = Object.entries(CHANNEL_LABELS) as [ConfiguredChannel, string][];

const getErrorMessage = (err: unknown): string | null => (
  typeof err === 'object' && err !== null ? ((err as { message?: string }).message ?? null) : null
);

const getSlots = (set: BrandSet | null | undefined): BrandSetSlots | undefined => (
  set?.slots as BrandSetSlots | undefined
);

/** The id used for slot assignment: accountId, falling back to the doc id. */
const getAccountKey = (account: ChannelAccount | null | undefined): string => (
  (account?.accountId || account?.id) as string
);

export interface BrandSetManagerProps {
  onConfigureBrandVoice?: (brandSet: BrandSet) => void;
}

export default function BrandSetManager({ onConfigureBrandVoice }: BrandSetManagerProps = {}): JSX.Element {
  const {
    brandSets,
    limits,
    loading,
    error,
    createBrandSet,
    updateBrandSet,
    deleteBrandSet,
    assignAccount,
    removeAccount,
    canCreateMore,
    isAdmin,
  } = useBrandSets();
  const { accounts } = useAccount();
  const { currentUser } = useAuth();
  const location = useLocation();
  const shouldOpenCreate = (location.state as BrandSetManagerLocationState | null)?.openCreate;

  const [createModalOpen, setCreateModalOpen] = useState<boolean>(false);

  // Auto-open create modal when navigated with openCreate state
  useEffect(() => {
    if (shouldOpenCreate && canCreateMore) {
      setCreateModalOpen(true);
      // Clear the state to prevent re-opening on subsequent renders
      window.history.replaceState({}, document.title);
    }
  }, [shouldOpenCreate, canCreateMore]);
  const [editModalOpen, setEditModalOpen] = useState<boolean>(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState<boolean>(false);
  const [assignModalOpen, setAssignModalOpen] = useState<boolean>(false);
  const [selectedSet, setSelectedSet] = useState<BrandSet | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<ConfiguredChannel | null>(null);
  const [formData, setFormData] = useState<BrandSetFormData>({ name: '', description: '', color: '#6366f1', logoUrl: '' });
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState<boolean>(false);

  // Handle logo upload
  const handleLogoUpload = async (file: File | null): Promise<void> => {
    if (!file || !currentUser) return;

    setUploadingLogo(true);
    try {
      // useAuth() has no getTargetUserId, so this has always used the signed-in user's uid
      const userId = currentUser.uid;
      const timestamp = Date.now();
      const ext = file.type.split('/')[1] || 'png';
      // Use brand-assets path which has proper storage rules
      const path = `brand-assets/${userId}/brandset_logo_${timestamp}.${ext}`;
      const storageRef = ref(storage, path);

      // Delete old logo if exists
      if (formData.logoUrl) {
        try {
          const oldRef = ref(storage, formData.logoUrl);
          await deleteObject(oldRef);
        } catch (deleteErr) {
          // Ignore delete errors (file may not exist or be from different source)
          console.warn('Could not delete old logo:', getErrorMessage(deleteErr));
        }
      }

      await uploadBytes(storageRef, file, { contentType: file.type });
      const url = await getDownloadURL(storageRef);

      setFormData(prev => ({ ...prev, logoUrl: url }));
    } catch (err) {
      console.error('Error uploading logo:', err);
      setFormError('Failed to upload logo. Please try again.');
    } finally {
      setUploadingLogo(false);
    }
  };

  // Remove logo (also deletes from storage)
  const handleRemoveLogo = async (): Promise<void> => {
    if (formData.logoUrl) {
      try {
        const oldRef = ref(storage, formData.logoUrl);
        await deleteObject(oldRef);
      } catch (deleteErr) {
        // Ignore delete errors
        console.warn('Could not delete logo:', getErrorMessage(deleteErr));
      }
    }
    setFormData(prev => ({ ...prev, logoUrl: '' }));
  };

  // Keep selectedSet in sync with brandSets when brandSets updates (after assign/remove)
  useEffect(() => {
    if (selectedSet && brandSets.length > 0) {
      const updated = brandSets.find(s => s.id === selectedSet.id);
      if (updated && JSON.stringify(updated) !== JSON.stringify(selectedSet)) {
        setSelectedSet(updated);
      }
    }
  }, [brandSets, selectedSet]);

  // Get accounts available for assignment to a specific channel
  const getAvailableAccounts = useMemo((): ChannelAccount[] => {
    if (!selectedChannel || !accounts) return [];
    return accounts.filter(acc => acc.channelType === selectedChannel);
  }, [selectedChannel, accounts]);

  // Get the currently assigned account for a slot
  const getAssignedAccount = (set: BrandSet | null, channelType: ConfiguredChannel | null): ChannelAccount | null => {
    const accountId = channelType ? getSlots(set)?.[channelType] : undefined;
    if (!accountId) return null;
    return accounts?.find(acc => acc.accountId === accountId || acc.id === accountId) || null;
  };

  // Open assign modal for a specific channel
  const openAssignModal = (set: BrandSet, channel: ConfiguredChannel): void => {
    setSelectedSet(set);
    setSelectedChannel(channel);
    setFormError(null);
    setAssignModalOpen(true);
  };

  // Handle assigning an account
  const handleAssignAccount = async (accountId: string): Promise<void> => {
    if (!selectedSet || !selectedChannel) return;
    try {
      setSubmitting(true);
      setFormError(null);
      await assignAccount(selectedSet.id, accountId, selectedChannel);
      setAssignModalOpen(false);
      setSelectedChannel(null);
      // Only clear selectedSet if edit modal is not open
      if (!editModalOpen) {
        setSelectedSet(null);
      }
    } catch (err) {
      console.error('Brand set action failed:', err);
      setFormError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // Handle removing an account from a slot
  const handleRemoveAccount = async (accountId: string): Promise<void> => {
    if (!selectedSet) return;
    try {
      setSubmitting(true);
      setFormError(null);
      await removeAccount(selectedSet.id, accountId);
      setAssignModalOpen(false);
      setSelectedChannel(null);
      // Only clear selectedSet if edit modal is not open
      if (!editModalOpen) {
        setSelectedSet(null);
      }
    } catch (err) {
      console.error('Brand set action failed:', err);
      setFormError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // Handle create
  const handleCreate = async (): Promise<void> => {
    if (!formData.name.trim()) {
      setFormError('Please enter a name for your brand set');
      return;
    }

    try {
      setSubmitting(true);
      setFormError(null);
      await createBrandSet(formData);
      setCreateModalOpen(false);
      setFormData({ name: '', description: '', color: '#6366f1', logoUrl: '' });
    } catch (err) {
      console.error('Brand set action failed:', err);
      setFormError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // Handle edit
  const handleEdit = async (): Promise<void> => {
    if (!formData.name.trim()) {
      setFormError('Please enter a name for your brand set');
      return;
    }
    if (!selectedSet) return;

    try {
      setSubmitting(true);
      setFormError(null);
      await updateBrandSet(selectedSet.id, formData);
      setEditModalOpen(false);
      setSelectedSet(null);
    } catch (err) {
      console.error('Error saving brand set:', err);
      setFormError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // Handle delete
  const handleDelete = async (): Promise<void> => {
    if (!selectedSet) return;
    try {
      setSubmitting(true);
      await deleteBrandSet(selectedSet.id);
      setDeleteModalOpen(false);
      setSelectedSet(null);
    } catch (err) {
      console.error('Brand set action failed:', err);
      setFormError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  // Open edit modal
  const openEditModal = (set: BrandSet): void => {
    setSelectedSet(set);
    setFormData({
      name: set.name ?? '',
      description: set.description || '',
      color: set.color || '#6366f1',
      logoUrl: set.logoUrl || '',
    });
    setFormError(null);
    setEditModalOpen(true);
  };

  // Open delete modal
  const openDeleteModal = (set: BrandSet): void => {
    setSelectedSet(set);
    setFormError(null);
    setDeleteModalOpen(true);
  };

  // Count filled slots
  const countFilledSlots = (slots: BrandSetSlots | undefined): number => {
    if (!slots) return 0;
    return Object.values(slots).filter(v => v !== null).length;
  };

  const titleStyle: React.CSSProperties = { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600, color: 'var(--ink)' };
  const helpStyle: React.CSSProperties = { margin: '2px 0 0', fontSize: 13, lineHeight: '20px', color: 'var(--ink-muted)' };

  if (loading && brandSets.length === 0) {
    return (
      <div className="sc-card" style={{ padding: 20 }}>
        <Group justify="center" py="md">
          <Loader size="sm" />
        </Group>
      </div>
    );
  }

  // Free plan has no brand sets: explain the feature once instead of showing a disabled manager
  if (!isAdmin && !canCreateMore && brandSets.length === 0) {
    return (
      <section className="sc-card" aria-labelledby="brand-sets-title" style={{ padding: 20 }}>
        <h2 id="brand-sets-title" style={titleStyle}>Brand sets</h2>
        <p style={helpStyle}>
          Group one account per platform under a brand and switch between brands from the sidebar. Available on the Professional plan.
        </p>
      </section>
    );
  }

  return (
    <>
      <section className="sc-card" aria-labelledby="brand-sets-title" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Header */}
        <Group justify="space-between" align="flex-start" wrap="wrap" gap={12}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <h2 id="brand-sets-title" style={titleStyle}>Brand sets</h2>
            <p style={helpStyle}>
              Group one account per platform under a brand, then switch brands from the sidebar.
              {' '}{isAdmin ? `${limits.current} sets` : `${limits.current} of ${limits.max} sets used.`}
            </p>
          </div>
          <Button
            variant="default"
            leftSection={<IconPlus size={16} />}
            onClick={() => {
              setFormData({ name: '', description: '', color: DEFAULT_COLORS[brandSets.length % DEFAULT_COLORS.length], logoUrl: '' });
              setFormError(null);
              setCreateModalOpen(true);
            }}
            disabled={!canCreateMore}
          >
            Add set
          </Button>
        </Group>

        {error && (
          <Alert color="red" icon={<IconAlertCircle size={16} />}>
            {error}
          </Alert>
        )}

        {/* Brand Sets List */}
        {brandSets.length === 0 ? (
          <div className="sc-empty" style={{ padding: '32px 16px' }}>
            <Stack align="center" gap="sm">
              <Text fw={600}>No brand sets yet</Text>
              <Text fz={13} c="dimmed" ta="center" maw={400}>
                Create a brand set to group the accounts you post to for one brand.
              </Text>
              <Button
                leftSection={<IconPlus size={16} />}
                onClick={() => {
                  setFormData({ name: '', description: '', color: DEFAULT_COLORS[0], logoUrl: '' });
                  setFormError(null);
                  setCreateModalOpen(true);
                }}
              >
                Create brand set
              </Button>
            </Stack>
          </div>
        ) : (
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
            {brandSets.map((set) => (
              <div
                key={set.id}
                style={{ padding: 16, borderRadius: 'var(--radius-md)', border: '1px solid var(--line)', background: 'var(--surface)', minWidth: 0 }}
              >
                <Stack gap="sm">
                  <Group justify="space-between" wrap="nowrap" gap={8}>
                    <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                      {set.logoUrl ? (
                        <Image
                          src={set.logoUrl}
                          alt=""
                          width={24}
                          height={24}
                          radius="sm"
                          fit="contain"
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          style={{
                            width: 12,
                            height: 12,
                            flex: 'none',
                            borderRadius: '50%',
                            backgroundColor: set.color || 'var(--accent)',
                          }}
                        />
                      )}
                      <Text fw={600} truncate>{set.name}</Text>
                    </Group>
                    <Group gap={4} wrap="nowrap">
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        onClick={() => openEditModal(set)}
                        aria-label={`Edit ${set.name}`}
                      >
                        <IconEdit size={16} />
                      </ActionIcon>
                      <ActionIcon
                        variant="subtle"
                        color="red"
                        onClick={() => openDeleteModal(set)}
                        aria-label={`Delete ${set.name}`}
                      >
                        <IconTrash size={16} />
                      </ActionIcon>
                    </Group>
                  </Group>

                  {set.description && (
                    <Text fz={13} c="dimmed" lineClamp={2}>
                      {set.description}
                    </Text>
                  )}

                  <Group gap={6} wrap="wrap">
                    {CHANNEL_ENTRIES.map(([channel, label]) => {
                      const Icon = CHANNEL_ICONS[channel];
                      const hasAccount = getSlots(set)?.[channel];
                      const assignedAccount = getAssignedAccount(set, channel);
                      const tooltipLabel = hasAccount && assignedAccount
                        ? `${label}: @${assignedAccount.handle || assignedAccount.displayName}`
                        : `${label}: Click to assign`;
                      return (
                        <Tooltip key={channel} label={tooltipLabel}>
                          <UnstyledButton
                            onClick={() => openAssignModal(set, channel)}
                            aria-label={tooltipLabel}
                            style={{
                              display: 'inline-grid',
                              placeItems: 'center',
                              width: 28,
                              height: 28,
                              borderRadius: 999,
                              background: hasAccount ? 'var(--success-soft)' : 'var(--surface-sunken)',
                              color: hasAccount ? 'var(--success)' : 'var(--ink-muted)',
                              border: hasAccount ? '1px solid transparent' : '1px dashed var(--line-control)',
                            }}
                          >
                            <Icon size={14} />
                          </UnstyledButton>
                        </Tooltip>
                      );
                    })}
                  </Group>

                  <Group justify="space-between" align="center" mt="xs" pt="xs" style={{ borderTop: '1px solid var(--line)' }}>
                    <Text fz={12} c="dimmed">
                      {countFilledSlots(getSlots(set))} of {Object.keys(CHANNEL_LABELS).length} platforms assigned
                    </Text>
                    {onConfigureBrandVoice && (
                      <Button
                        variant="subtle"
                        size="xs"
                        leftSection={<IconSparkles size={14} />}
                        onClick={() => onConfigureBrandVoice(set)}
                      >
                        Brand voice
                      </Button>
                    )}
                  </Group>
                </Stack>
              </div>
            ))}
          </SimpleGrid>
        )}

        {!canCreateMore && !isAdmin && brandSets.length > 0 && (
          <Text fz={13} c="dimmed">
            You've used all {limits.max} brand sets on your plan.
          </Text>
        )}
      </section>

      {/* Create Modal */}
      <Modal
        opened={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Create Brand Set"
        radius="md"
      >
        <Stack gap="md">
          {formError && (
            <Alert color="red" icon={<IconAlertCircle size={16} />}>
              {formError}
            </Alert>
          )}
          <TextInput
            label="Name"
            placeholder="My Personal Brand"
            value={formData.name}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, name: e.target.value })}
            required
          />
          <TextInput
            label="Description"
            placeholder="Optional description"
            value={formData.description}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, description: e.target.value })}
          />
          <ColorInput
            label="Color"
            value={formData.color}
            onChange={(value: string) => setFormData({ ...formData, color: value })}
            swatches={DEFAULT_COLORS}
          />

          {/* Logo Upload */}
          <div>
            <Text size="sm" fw={500} mb="xs">Logo (optional)</Text>
            <Paper
              p="md"
              radius="md"
              withBorder
              style={{
                borderStyle: formData.logoUrl ? 'solid' : 'dashed',
                borderColor: formData.logoUrl ? 'var(--success)' : 'var(--line-control)',
              }}
            >
              {formData.logoUrl ? (
                <Group justify="space-between" align="center">
                  <Group gap="md">
                    <Image
                      src={formData.logoUrl}
                      alt="Brand logo"
                      width={48}
                      height={48}
                      radius="md"
                      fit="contain"
                    />
                    <Text size="sm" c="dimmed">Logo uploaded</Text>
                  </Group>
                  <Group gap="xs">
                    <FileButton
                      onChange={handleLogoUpload}
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      disabled={uploadingLogo}
                    >
                      {(props) => (
                        <Button {...props} size="xs" variant="light" loading={uploadingLogo}>
                          Replace
                        </Button>
                      )}
                    </FileButton>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      onClick={handleRemoveLogo}
                      disabled={uploadingLogo}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                </Group>
              ) : (
                <Center>
                  <Stack align="center" gap="sm">
                    <ThemeIcon size={40} radius="xl" variant="light" color="gray">
                      <IconPhoto size={20} />
                    </ThemeIcon>
                    <FileButton
                      onChange={handleLogoUpload}
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      disabled={uploadingLogo}
                    >
                      {(props) => (
                        <Button
                          {...props}
                          variant="light"
                          size="sm"
                          leftSection={<IconUpload size={14} />}
                          loading={uploadingLogo}
                        >
                          Upload Logo
                        </Button>
                      )}
                    </FileButton>
                    <Text size="xs" c="dimmed">PNG, JPG, SVG or WebP</Text>
                  </Stack>
                </Center>
              )}
            </Paper>
          </div>

          <Group justify="flex-end" mt="md">
            <Button variant="subtle" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              loading={submitting}
              leftSection={<IconCheck size={16} />}
            >
              Create
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Edit Modal */}
      <Modal
        opened={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={
          <Group gap="sm">
            {selectedSet?.logoUrl ? (
              <Image
                src={selectedSet.logoUrl}
                alt={selectedSet.name}
                width={20}
                height={20}
                radius="sm"
                fit="contain"
              />
            ) : (
              <div
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  backgroundColor: selectedSet?.color || 'var(--accent)',
                }}
              />
            )}
            <span>Edit {selectedSet?.name || 'Brand Set'}</span>
          </Group>
        }
        radius="md"
        size="lg"
      >
        <Stack gap="md">
          {formError && (
            <Alert color="red" icon={<IconAlertCircle size={16} />}>
              {formError}
            </Alert>
          )}
          <TextInput
            label="Name"
            placeholder="My Personal Brand"
            value={formData.name}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, name: e.target.value })}
            required
          />
          <TextInput
            label="Description"
            placeholder="Optional description"
            value={formData.description}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, description: e.target.value })}
          />
          <ColorInput
            label="Color"
            value={formData.color}
            onChange={(value: string) => setFormData({ ...formData, color: value })}
            swatches={DEFAULT_COLORS}
          />

          {/* Logo Upload */}
          <div>
            <Text size="sm" fw={500} mb="xs">Logo (optional)</Text>
            <Paper
              p="md"
              radius="md"
              withBorder
              style={{
                borderStyle: formData.logoUrl ? 'solid' : 'dashed',
                borderColor: formData.logoUrl ? 'var(--success)' : 'var(--line-control)',
              }}
            >
              {formData.logoUrl ? (
                <Group justify="space-between" align="center">
                  <Group gap="md">
                    <Image
                      src={formData.logoUrl}
                      alt="Brand logo"
                      width={48}
                      height={48}
                      radius="md"
                      fit="contain"
                    />
                    <Text size="sm" c="dimmed">Logo uploaded</Text>
                  </Group>
                  <Group gap="xs">
                    <FileButton
                      onChange={handleLogoUpload}
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      disabled={uploadingLogo}
                    >
                      {(props) => (
                        <Button {...props} size="xs" variant="light" loading={uploadingLogo}>
                          Replace
                        </Button>
                      )}
                    </FileButton>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      onClick={handleRemoveLogo}
                      disabled={uploadingLogo}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                </Group>
              ) : (
                <Center>
                  <Stack align="center" gap="sm">
                    <ThemeIcon size={40} radius="xl" variant="light" color="gray">
                      <IconPhoto size={20} />
                    </ThemeIcon>
                    <FileButton
                      onChange={handleLogoUpload}
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      disabled={uploadingLogo}
                    >
                      {(props) => (
                        <Button
                          {...props}
                          variant="light"
                          size="sm"
                          leftSection={<IconUpload size={14} />}
                          loading={uploadingLogo}
                        >
                          Upload Logo
                        </Button>
                      )}
                    </FileButton>
                    <Text size="xs" c="dimmed">PNG, JPG, SVG or WebP</Text>
                  </Stack>
                </Center>
              )}
            </Paper>
          </div>

          {/* Channel Account Assignments */}
          {selectedSet && (
          <div>
            <Text size="sm" fw={500} mb="xs">Assigned Accounts</Text>
            <Text size="xs" c="dimmed" mb="sm">
              Click on a channel to assign or change the account.
            </Text>
            <Stack gap="xs">
              {CHANNEL_ENTRIES.map(([channel, label]) => {
                const Icon = CHANNEL_ICONS[channel];
                const assignedAccount = getAssignedAccount(selectedSet, channel);
                const availableForChannel = accounts?.filter(acc => acc.channelType === channel) || [];

                return (
                  <UnstyledButton
                    key={channel}
                    onClick={() => {
                      if (availableForChannel.length > 0 && selectedSet) {
                        openAssignModal(selectedSet, channel);
                      }
                    }}
                    style={{
                      width: '100%',
                      cursor: availableForChannel.length > 0 ? 'pointer' : 'default',
                    }}
                  >
                    <Paper
                      p="sm"
                      radius="md"
                      withBorder
                      style={{
                        transition: 'all 150ms ease',
                        borderColor: assignedAccount ? 'var(--success)' : undefined,
                      }}
                      className={availableForChannel.length > 0 ? 'hover-card' : ''}
                    >
                      <Group justify="space-between" wrap="nowrap" gap="md">
                        {/* Channel info */}
                        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flexShrink: 0 }}>
                          <ThemeIcon
                            size="md"
                            radius="xl"
                            variant={assignedAccount ? 'filled' : 'light'}
                            color={assignedAccount ? 'green' : 'gray'}
                          >
                            <Icon size={14} />
                          </ThemeIcon>
                          <Text size="sm" fw={500} style={{ whiteSpace: 'nowrap' }}>{label}</Text>
                        </Group>

                        {/* Account info or empty state */}
                        {availableForChannel.length === 0 ? (
                          <Text size="xs" c="dimmed">No accounts connected</Text>
                        ) : assignedAccount ? (
                          <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1, justifyContent: 'flex-end' }}>
                            <Avatar
                              src={assignedAccount.avatarUrl}
                              size={32}
                              radius="xl"
                              style={{ flexShrink: 0 }}
                            >
                              {(assignedAccount.handle || assignedAccount.displayName || '?')[0].toUpperCase()}
                            </Avatar>
                            <div style={{ minWidth: 0, maxWidth: 150 }}>
                              <Text size="sm" fw={500} truncate>
                                {assignedAccount.displayName || assignedAccount.handle}
                              </Text>
                              {assignedAccount.handle && (
                                <Text size="xs" c="dimmed" truncate>@{assignedAccount.handle}</Text>
                              )}
                            </div>
                            <ActionIcon
                              variant="subtle"
                              color="red"
                              size="sm"
                              onClick={async (e: React.MouseEvent<HTMLButtonElement>) => {
                                e.stopPropagation();
                                if (!selectedSet) return;
                                try {
                                  setSubmitting(true);
                                  await removeAccount(selectedSet.id, getAccountKey(assignedAccount));
                                } catch (err) {
                                  console.error('Error removing account from brand set:', err);
                                  setFormError(getErrorMessage(err));
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              disabled={submitting}
                            >
                              <IconX size={14} />
                            </ActionIcon>
                          </Group>
                        ) : (
                          <Group gap="xs">
                            <ThemeIcon size={24} radius="xl" variant="light" color="gray">
                              <IconUser size={14} />
                            </ThemeIcon>
                            <Text size="xs" c="dimmed">Click to assign</Text>
                          </Group>
                        )}
                      </Group>
                    </Paper>
                  </UnstyledButton>
                );
              })}
            </Stack>
          </div>
          )}

          <style>{`
            .hover-card:hover {
              background-color: var(--surface-sunken);
              border-color: var(--accent) !important;
            }
          `}</style>

          <Group justify="flex-end" mt="md">
            <Button variant="subtle" onClick={() => setEditModalOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleEdit}
              loading={submitting}
              leftSection={<IconCheck size={16} />}
            >
              Save Changes
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        opened={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Delete Brand Set"
        radius="md"
      >
        <Stack gap="md">
          <Text>
            Are you sure you want to delete <strong>{selectedSet?.name}</strong>?
            This will unassign all accounts from this set.
          </Text>
          <Group justify="flex-end" mt="md">
            <Button variant="subtle" onClick={() => setDeleteModalOpen(false)}>
              Cancel
            </Button>
            <Button
              color="red"
              onClick={handleDelete}
              loading={submitting}
              leftSection={<IconTrash size={16} />}
            >
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Assign Account Modal */}
      <Modal
        opened={assignModalOpen}
        onClose={() => {
          setAssignModalOpen(false);
          setSelectedChannel(null);
          // Only clear selectedSet if edit modal is not open
          if (!editModalOpen) {
            setSelectedSet(null);
          }
        }}
        title={
          <Group gap="sm">
            {selectedChannel && (() => {
              const Icon = CHANNEL_ICONS[selectedChannel];
              return Icon ? <Icon size={20} /> : null;
            })()}
            <span>Assign {(selectedChannel && CHANNEL_LABELS[selectedChannel]) || ''} Account</span>
          </Group>
        }
        radius="md"
      >
        <Stack gap="md">
          {formError && (
            <Alert color="red" icon={<IconAlertCircle size={16} />}>
              {formError}
            </Alert>
          )}

          {/* Currently assigned account */}
          {selectedSet && selectedChannel && getAssignedAccount(selectedSet, selectedChannel) && (
            <Paper p="md" radius="md" withBorder style={{ borderColor: 'var(--success)' }}>
              <Group justify="space-between">
                <Group gap="md">
                  <Avatar
                    src={getAssignedAccount(selectedSet, selectedChannel)?.avatarUrl}
                    size={44}
                    radius="xl"
                  >
                    {(getAssignedAccount(selectedSet, selectedChannel)?.handle || '?')[0].toUpperCase()}
                  </Avatar>
                  <div>
                    <Text size="sm" fw={600}>
                      {getAssignedAccount(selectedSet, selectedChannel)?.displayName || getAssignedAccount(selectedSet, selectedChannel)?.handle}
                    </Text>
                    {getAssignedAccount(selectedSet, selectedChannel)?.handle && (
                      <Text size="xs" c="dimmed">@{getAssignedAccount(selectedSet, selectedChannel)?.handle}</Text>
                    )}
                    <Badge size="xs" color="green" variant="light" mt={4}>Currently assigned</Badge>
                  </div>
                </Group>
                <Button
                  size="xs"
                  color="red"
                  variant="subtle"
                  leftSection={<IconX size={14} />}
                  onClick={() => handleRemoveAccount(getAccountKey(getAssignedAccount(selectedSet, selectedChannel)))}
                  loading={submitting}
                >
                  Remove
                </Button>
              </Group>
            </Paper>
          )}

          {/* Available accounts to assign */}
          {getAvailableAccounts.length > 0 && (
            <Text size="sm" fw={500}>
              {getAssignedAccount(selectedSet, selectedChannel) ? 'Or assign a different account:' : 'Select an account to assign:'}
            </Text>
          )}

          {getAvailableAccounts.length === 0 ? (
            <Paper p="xl" radius="md" withBorder style={{ borderStyle: 'dashed' }}>
              <Stack align="center" gap="sm">
                <ThemeIcon size={48} radius="xl" variant="light" color="gray">
                  <IconUserPlus size={24} />
                </ThemeIcon>
                <div style={{ textAlign: 'center' }}>
                  <Text size="sm" fw={500}>No {(selectedChannel && CHANNEL_LABELS[selectedChannel]) || ''} accounts connected</Text>
                  <Text size="xs" c="dimmed" mt={4}>
                    Connect a {(selectedChannel && CHANNEL_LABELS[selectedChannel]) || ''} account first to assign it to this brand set.
                  </Text>
                </div>
              </Stack>
            </Paper>
          ) : (
            <Stack gap="xs">
              {getAvailableAccounts.map((account) => {
                const isCurrentlyAssigned =
                  selectedChannel !== null && getAccountKey(account) === getSlots(selectedSet)?.[selectedChannel];

                if (isCurrentlyAssigned) return null;

                return (
                  <Paper
                    key={getAccountKey(account)}
                    p="md"
                    radius="md"
                    withBorder
                    style={{ cursor: 'pointer' }}
                    onClick={() => !submitting && handleAssignAccount(getAccountKey(account))}
                  >
                    <Group justify="space-between">
                      <Group gap="md">
                        <Avatar src={account.avatarUrl} size={40} radius="xl">
                          {(account.handle || '?')[0].toUpperCase()}
                        </Avatar>
                        <div>
                          <Text size="sm" fw={500}>
                            {account.displayName || account.handle}
                          </Text>
                          {account.handle && account.displayName !== account.handle && (
                            <Text size="xs" c="dimmed">@{account.handle}</Text>
                          )}
                        </div>
                      </Group>
                      <Button
                        size="xs"
                        variant="light"
                        loading={submitting}
                        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                          e.stopPropagation();
                          handleAssignAccount(getAccountKey(account));
                        }}
                      >
                        Assign
                      </Button>
                    </Group>
                  </Paper>
                );
              })}
            </Stack>
          )}

          <Group justify="flex-end" mt="sm">
            <Button
              variant="subtle"
              onClick={() => {
                setAssignModalOpen(false);
                setSelectedChannel(null);
                // Only clear selectedSet if edit modal is not open
                if (!editModalOpen) {
                  setSelectedSet(null);
                }
              }}
            >
              Close
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
