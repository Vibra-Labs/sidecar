import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Modal,
  Stack,
  Text,
  Group,
  Button,
  Card,
  Box,
  Switch,
  Alert,
  Progress,
  Badge,
  NumberInput,
  Select,
} from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { Dropzone } from '@mantine/dropzone';
import {
  IconUpload,
  IconFileTypeCsv,
  IconX,
  IconDownload,
  IconCalendar,
  IconInfoCircle,
  IconCheck,
  IconAlertTriangle,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useTranslation } from 'react-i18next';
import { useAccount } from '../contexts/AccountContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import { getPlatformName } from './PlatformMark';
import MultiAccountSelector from './MultiAccountSelector';
import type { SelectorAccount } from './MultiAccountSelector';
import Papa from 'papaparse';
import type { CSVPostRow, TargetAccount, TimeRange, UploadOptions } from '../services/csvUploadService';
import { getAppLocale } from '../utils/locale';

/** A parsed CSV row, keyed by the lower-cased header. */
type CSVRow = Record<string, string | undefined>;

export interface CSVUploadModalProps {
  opened: boolean;
  onClose: () => void;
  onUploadComplete?: (posts: CSVPostRow[]) => void;
}

const getErrorMessage = (error: unknown): string | undefined => (error as Error | null)?.message;

const CSVUploadModal = ({ opened, onClose, onUploadComplete }: CSVUploadModalProps): JSX.Element => {
  useTranslation();
  const { accounts, selectedAccountId } = useAccount();
  const { selectedSet, hasBrandSets } = useBrandSets();

  // Filter accounts by active brand set
  const availableAccounts = useMemo(() => {
    if (!hasBrandSets || !selectedSet?.slots) return accounts;
    const brandAccountIds = Object.values(selectedSet.slots as Record<string, unknown>).filter(Boolean);
    if (brandAccountIds.length === 0) return accounts;
    return accounts.filter(acc =>
      brandAccountIds.includes(acc.accountId) || brandAccountIds.includes((acc as { id?: string }).id)
    );
  }, [accounts, selectedSet, hasBrandSets]);

  const [file, setFile] = useState<File | null>(null);
  const [useRandomScheduling, setUseRandomScheduling] = useState<boolean>(false);
  const [startDate, setStartDate] = useState<Date | null>(null);
  // Support multiple time windows (e.g., 9am-12pm AND 6pm-10pm)
  const [timeRanges, setTimeRanges] = useState<TimeRange[]>([
    { start: '09:00', end: '12:00' },
  ]);
  const [postsPerDay, setPostsPerDay] = useState<number>(3);
  const [respectExistingSchedule, setRespectExistingSchedule] = useState<boolean>(true);
  const [startAfterLastPost, setStartAfterLastPost] = useState<boolean>(false);
  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [selectedAccountIds, setSelectedAccountIds] = useState<Set<string>>(new Set());
  const [postToMultipleAccounts, setPostToMultipleAccounts] = useState<boolean>(false);

  // Initialize selected accounts when modal opens or active brand/account changes
  useEffect(() => {
    if (!opened || availableAccounts.length === 0) return;

    // Check if selectedAccountId matches an account in availableAccounts
    const match = selectedAccountId && selectedAccountId !== 'all' && selectedAccountId !== '_all_accounts_'
      ? availableAccounts.find(acc => acc.accountId === selectedAccountId || (acc as { id?: string }).id === selectedAccountId)
      : null;

    if (match) {
      setSelectedAccountIds(new Set([(match.accountId || (match as { id?: string }).id) as string]));
    } else {
      setSelectedAccountIds(new Set([(availableAccounts[0].accountId || (availableAccounts[0] as { id?: string }).id) as string]));
    }
  }, [opened, selectedAccountId, availableAccounts]);

  // CSV Template columns
  const csvTemplate = [
    'content',
    'scheduledDate (optional)', // Format: YYYY-MM-DD (optional if using random scheduling)
    'scheduledTime (optional)', // Format: HH:MM (24-hour format, optional if using random scheduling)
    'accountHandle (optional)', // Optional, uses default if not provided
  ];

  const handleDownloadTemplate = (): void => {
    const csvContent = `${csvTemplate.join(',')}\n"Example post content here","2025-12-04","14:30","your_handle"\n"Another post without specific time","","",""\n`;

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sidecar_posts_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);

    notifications.show({
      title: 'Template Downloaded',
      message: 'CSV template has been downloaded successfully',
      color: 'green',
      icon: <IconCheck size={16} />,
    });
  };

  const handleFileDrop = useCallback((files: File[]): void => {
    if (files.length > 0) {
      const selectedFile = files[0];

      // SECURITY: Check MIME type (primary validation)
      if (selectedFile.type !== 'text/csv' && selectedFile.type !== 'application/vnd.ms-excel') {
        notifications.show({
          title: 'Invalid File Type',
          message: 'File must be a CSV (text/csv MIME type)',
          color: 'red',
        });
        return;
      }

      // SECURITY: Secondary check - file extension
      const extension = selectedFile.name.toLowerCase().split('.').pop();
      if (extension !== 'csv') {
        notifications.show({
          title: 'Invalid File Extension',
          message: 'File must have .csv extension',
          color: 'red',
        });
        return;
      }

      // SECURITY: Check for null bytes or suspicious patterns
      if (selectedFile.name.includes('\x00') || selectedFile.name.includes('..')) {
        notifications.show({
          title: 'Malicious File Detected',
          message: 'File name contains suspicious characters',
          color: 'red',
        });
        return;
      }

      setFile(selectedFile);
      notifications.show({
        title: 'File Selected',
        message: `${selectedFile.name} is ready to upload`,
        color: 'blue',
      });
    }
  }, []);

  const handleUpload = async (): Promise<void> => {
    if (!file) {
      notifications.show({
        title: 'No File Selected',
        message: 'Please select a CSV file to upload',
        color: 'orange',
      });
      return;
    }

    if (useRandomScheduling && !startDate) {
      notifications.show({
        title: 'Start Date Required',
        message: 'Please select a start date for random scheduling',
        color: 'orange',
      });
      return;
    }

    // Validate all time ranges
    if (useRandomScheduling) {
      for (let i = 0; i < timeRanges.length; i++) {
        const range = timeRanges[i];
        if (range.start >= range.end) {
          notifications.show({
            title: 'Invalid Time Range',
            message: `Time window ${i + 1}: End time must be after start time`,
            color: 'orange',
          });
          return;
        }
      }
    }

    if (useRandomScheduling && postsPerDay < 1) {
      notifications.show({
        title: 'Invalid Posts Per Day',
        message: 'Posts per day must be at least 1',
        color: 'orange',
      });
      return;
    }

    setUploading(true);
    setUploadProgress(0);

    try {
      // SECURITY: Read CSV file text
      const text = await file.text();

      // SECURITY: Remove UTF-8 BOM if present
      const cleanText = text.replace(/^\uFEFF/, '');

      // SECURITY: Use papaparse for robust CSV parsing
      Papa.parse<CSVRow>(cleanText, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (header: string) => header.trim().toLowerCase(),
        complete: async (results) => {
          try {
            if (results.errors.length > 0) {
              throw new Error(`CSV parsing error: ${results.errors[0].message}`);
            }

            if (!results.data || results.data.length === 0) {
              throw new Error('CSV file appears to be empty or has no valid data');
            }

            // Validate required columns
            if (!results.meta.fields?.includes('content')) {
              throw new Error('CSV must include "content" column');
            }

            const MAX_POSTS = 500;
            if (results.data.length > MAX_POSTS) {
              throw new Error(`Too many posts. Maximum ${MAX_POSTS} posts per CSV. Found ${results.data.length} posts.`);
            }

            setUploadProgress(30); // 30% for parsing

            // Process rows into posts
            const posts: CSVPostRow[] = [];
            const totalRows = results.data.length;

            for (let i = 0; i < results.data.length; i++) {
              const row = results.data[i];
              setUploadProgress(30 + (i / totalRows) * 20); // 30-50% for processing

              // Skip rows with no content
              if (!row.content || !row.content.trim()) continue;

              // Build post object
              const post: CSVPostRow = {
                content: row.content.trim(),
              };

              // Handle scheduling
              if (useRandomScheduling) {
                // Pass scheduling config to service with multiple time ranges
                post.useRandomScheduling = true;
                post.schedulingConfig = {
                  // Checked above: random scheduling requires a start date
                  startDate: (startDate as Date).toISOString(),
                  timeRanges, // Array of { start, end } objects
                  postsPerDay,
                  respectExistingSchedule,
                  startAfterLastPost,
                };
              } else if (row.scheduleddate && row.scheduledtime) {
                // Use provided date/time
                const dateTime = new Date(`${row.scheduleddate}T${row.scheduledtime}`);
                if (isNaN(dateTime.getTime())) {
                  console.warn(`Invalid date/time for row ${i + 1}, skipping scheduled time`);
                } else {
                  post.scheduledFor = dateTime.toISOString();
                }
              }

              if (row.accounthandle) {
                post.accountHandle = row.accounthandle;
              }

              posts.push(post);
            }

            if (posts.length === 0) {
              throw new Error('No valid posts found in CSV after filtering empty rows');
            }

            setUploadProgress(60); // 60% for uploading

            // Import the CSV service to handle backend upload
            const csvService = await import('../services/csvUploadService');

            // Prepare target accounts
            const targetAccounts = (availableAccounts as TargetAccount[]).filter(acc =>
              selectedAccountIds.has(acc.accountId as string) || selectedAccountIds.has((acc as { id?: string }).id as string)
            );

            // Always provide targetAccounts so backend knows exactly which account(s) to schedule to
            const uploadOptions: UploadOptions = {
              targetAccounts: targetAccounts.length > 0
                ? targetAccounts
                : (availableAccounts.slice(0, 1) as TargetAccount[]),
            };

            const result = await csvService.default.uploadPosts(posts, uploadOptions);

            setUploadProgress(100);

            // Show truncation warnings if any
            if (result.contentIssues && result.contentIssues.length > 0) {
              const issueCount = result.contentIssues.length;
              const previewIssues = result.contentIssues.slice(0, 3);

              notifications.show({
                title: 'Content Truncated',
                message: `${issueCount} post${issueCount > 1 ? 's' : ''} exceeded 500 characters and ${issueCount > 1 ? 'were' : 'was'} truncated. Check console for details.`,
                color: 'yellow',
                icon: <IconAlertTriangle size={16} />,
                autoClose: 8000,
              });

              console.warn('Truncated posts:', previewIssues);
            }

            // Calculate total posts (original × accounts if multi-account)
            const totalScheduled = result.scheduled || posts.length;
            const accountCount = uploadOptions.targetAccounts?.length || 1;

            notifications.show({
              title: 'Upload Successful',
              message: accountCount > 1
                ? `Successfully scheduled ${totalScheduled} posts across ${accountCount} accounts`
                : `Successfully scheduled ${posts.length} post${posts.length > 1 ? 's' : ''}`,
              color: 'green',
              icon: <IconCheck size={16} />,
            });

            // Reset form
            setFile(null);
            setUseRandomScheduling(false);
            setStartDate(null);
            setTimeRanges([{ start: '09:00', end: '12:00' }]);
            setPostsPerDay(3);
            setRespectExistingSchedule(true);
            setStartAfterLastPost(false);
            setUploadProgress(0);
            setPostToMultipleAccounts(false);
            const defaultId = (availableAccounts[0]?.accountId || (availableAccounts[0] as { id?: string })?.id) as string;
            if (defaultId) {
              setSelectedAccountIds(new Set([defaultId]));
            }

            // Notify parent
            if (onUploadComplete) {
              onUploadComplete(posts);
            }

            // Close modal after short delay
            setTimeout(() => {
              onClose();
            }, 1000);

          } catch (error) {
            console.error('CSV upload error:', error);
            notifications.show({
              title: 'Upload Failed',
              message: getErrorMessage(error) || 'Failed to process CSV file',
              color: 'red',
            });
            setUploading(false);
          }
        },
        error: (error: Error) => {
          console.error('CSV parsing error:', error);
          notifications.show({
            title: 'CSV Parsing Failed',
            message: `Failed to parse CSV file: ${error.message}`,
            color: 'red',
          });
          setUploading(false);
        }
      });

    } catch (error) {
      console.error('CSV upload error:', error);
      notifications.show({
        title: 'Upload Failed',
        message: getErrorMessage(error) || 'Failed to read CSV file',
        color: 'red',
      });
      setUploading(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Bulk Upload Posts via CSV"
      size="lg"
      styles={{
        content: {
          backgroundColor: 'var(--surface)',
        },
        header: {
          backgroundColor: 'var(--surface)',
          borderBottom: '1px solid var(--line)',
        },
      }}
    >
      <Stack gap="lg">
        {/* Info Alert */}
        <Alert icon={<IconInfoCircle size={16} />} color="blue" variant="light">
          <Text size="sm">
            Upload a CSV file with your posts. You can either specify exact dates/times in the CSV,
            or use random scheduling to distribute posts across a date range.
          </Text>
        </Alert>

        {/* Download Template */}
        <Card withBorder p="md" style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
        }}>
          <Group justify="space-between" align="center">
            <div>
              <Text fw={500} size="sm">CSV Template</Text>
              <Text size="xs" c="dimmed">
                Download the template to see required columns
              </Text>
            </div>
            <Button
              variant="light"
              leftSection={<IconDownload size={16} />}
              onClick={handleDownloadTemplate}
              size="sm"
            >
              Download Template
            </Button>
          </Group>
        </Card>

        {/* File Upload */}
        <Dropzone
          onDrop={handleFileDrop}
          onReject={() => {
            notifications.show({
              title: 'Invalid File',
              message: 'Please upload a valid CSV file',
              color: 'red',
            });
          }}
          maxSize={5 * 1024 * 1024} // 5MB
          accept={['text/csv']}
          disabled={uploading}
        >
          <Group justify="center" gap="xl" style={{ minHeight: 120, pointerEvents: 'none' }}>
            <Dropzone.Accept>
              <IconUpload size={50} stroke={1.5} />
            </Dropzone.Accept>
            <Dropzone.Reject>
              <IconX size={50} stroke={1.5} />
            </Dropzone.Reject>
            <Dropzone.Idle>
              <IconFileTypeCsv size={50} stroke={1.5} />
            </Dropzone.Idle>

            <div>
              <Text size="lg" inline>
                {file ? file.name : 'Drag CSV file here or click to select'}
              </Text>
              <Text size="sm" c="dimmed" inline mt={7}>
                {file
                  ? `${(file.size / 1024).toFixed(2)} KB`
                  : 'File should not exceed 5MB'
                }
              </Text>
            </div>
          </Group>
        </Dropzone>

        {file && (
          <Badge color="green" variant="light" leftSection={<IconCheck size={14} />}>
            File selected: {file.name}
          </Badge>
        )}

        {/* Account Selection */}
        <Card withBorder p="md" style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
        }}>
          <Stack gap="md">
            <Group justify="space-between" align="center">
              <div>
                <Group gap="xs">
                  <Text fw={500} size="sm">Target Account</Text>
                  {selectedSet?.name && (
                    <Badge size="xs" variant="light" color="blue">
                      {selectedSet.name}
                    </Badge>
                  )}
                </Group>
                <Text size="xs" c="dimmed">
                  {postToMultipleAccounts
                    ? 'Upload the same content to multiple accounts simultaneously'
                    : 'Choose which account will receive the scheduled posts'}
                </Text>
              </div>
              {availableAccounts.length > 1 && (
                <Group gap="xs">
                  <Text size="xs" c="dimmed">Post to multiple</Text>
                  <Switch
                    checked={postToMultipleAccounts}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                      const checked = e.currentTarget.checked;
                      setPostToMultipleAccounts(checked);
                      if (!checked) {
                        const firstId = (availableAccounts[0].accountId || (availableAccounts[0] as { id?: string }).id) as string;
                        setSelectedAccountIds(new Set([firstId]));
                      }
                    }}
                    disabled={uploading}
                  />
                </Group>
              )}
            </Group>

            {postToMultipleAccounts ? (
              <MultiAccountSelector
                accounts={availableAccounts as SelectorAccount[]}
                selectedAccountIds={selectedAccountIds}
                onSelectionChange={setSelectedAccountIds}
                disabled={uploading}
                label="Select accounts to post to:"
              />
            ) : (
              availableAccounts.length > 1 ? (
                <Select
                  label="Select account:"
                  data={availableAccounts.map(acc => ({
                    value: (acc.accountId || (acc as { id?: string }).id) as string,
                    label: `${acc.displayName || acc.handle || 'Account'} (${getPlatformName(acc.channelType)})`,
                  }))}
                  value={Array.from(selectedAccountIds)[0] || ((availableAccounts[0].accountId || (availableAccounts[0] as { id?: string }).id) as string)}
                  onChange={(val) => {
                    if (val) setSelectedAccountIds(new Set([val]));
                  }}
                  disabled={uploading}
                />
              ) : availableAccounts.length === 1 ? (
                <Text size="sm" fw={500}>
                  Posting to: {availableAccounts[0].displayName || availableAccounts[0].handle} ({getPlatformName(availableAccounts[0].channelType)})
                </Text>
              ) : (
                <Alert color="orange" icon={<IconAlertTriangle size={16} />}>
                  No accounts available. Connect an account in Settings first.
                </Alert>
              )
            )}

            {postToMultipleAccounts && selectedAccountIds.size > 1 && (
              <Alert icon={<IconInfoCircle size={16} />} color="violet" variant="light">
                <Text size="xs">
                  Each post in your CSV will be scheduled to {selectedAccountIds.size} accounts.
                  This will create {selectedAccountIds.size}x the number of posts.
                </Text>
              </Alert>
            )}
          </Stack>
        </Card>

        {/* Random Scheduling Options */}
        <Card withBorder p="md" style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
        }}>
          <Stack gap="md">
            <Group justify="space-between">
              <div>
                <Text fw={500} size="sm">Smart Scheduling</Text>
                <Text size="xs" c="dimmed">
                  Automatically distribute posts with intelligent timing
                </Text>
              </div>
              <Switch
                checked={useRandomScheduling}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUseRandomScheduling(e.currentTarget.checked)}
                disabled={uploading}
              />
            </Group>

            {useRandomScheduling && (
              <Stack gap="md">
                {/* Start Date */}
                <DateTimePicker
                  label="Start Date"
                  placeholder="Select start date"
                  value={startDate}
                  onChange={setStartDate}
                  minDate={new Date(new Date().setHours(0, 0, 0, 0))}
                  leftSection={<IconCalendar size={16} />}
                  size="sm"
                  disabled={uploading}
                  clearable
                />

                {/* Time Windows - Support Multiple Ranges */}
                <Stack gap="xs">
                  <Text size="sm" fw={500}>Time Windows</Text>
                  <Text size="xs" c="dimmed">Add multiple time windows (e.g., morning AND evening)</Text>

                  {timeRanges.map((range, index) => (
                    <Group key={index} gap="xs" align="flex-end">
                      <Select
                        label={index === 0 ? "From" : undefined}
                        placeholder="Start"
                        value={range.start}
                        onChange={(value: string | null) => {
                          const updated = [...timeRanges];
                          updated[index].start = value as string;
                          setTimeRanges(updated);
                        }}
                        data={[
                          { value: '00:00', label: '12:00 AM' },
                          { value: '01:00', label: '1:00 AM' },
                          { value: '02:00', label: '2:00 AM' },
                          { value: '03:00', label: '3:00 AM' },
                          { value: '04:00', label: '4:00 AM' },
                          { value: '05:00', label: '5:00 AM' },
                          { value: '06:00', label: '6:00 AM' },
                          { value: '07:00', label: '7:00 AM' },
                          { value: '08:00', label: '8:00 AM' },
                          { value: '09:00', label: '9:00 AM' },
                          { value: '10:00', label: '10:00 AM' },
                          { value: '11:00', label: '11:00 AM' },
                          { value: '12:00', label: '12:00 PM' },
                          { value: '13:00', label: '1:00 PM' },
                          { value: '14:00', label: '2:00 PM' },
                          { value: '15:00', label: '3:00 PM' },
                          { value: '16:00', label: '4:00 PM' },
                          { value: '17:00', label: '5:00 PM' },
                          { value: '18:00', label: '6:00 PM' },
                          { value: '19:00', label: '7:00 PM' },
                          { value: '20:00', label: '8:00 PM' },
                          { value: '21:00', label: '9:00 PM' },
                          { value: '22:00', label: '10:00 PM' },
                          { value: '23:00', label: '11:00 PM' },
                        ]}
                        size="sm"
                        disabled={uploading}
                        style={{ flex: 1 }}
                      />
                      <Text size="sm" c="dimmed" pb={8}>to</Text>
                      <Select
                        label={index === 0 ? "To" : undefined}
                        placeholder="End"
                        value={range.end}
                        onChange={(value: string | null) => {
                          const updated = [...timeRanges];
                          updated[index].end = value as string;
                          setTimeRanges(updated);
                        }}
                        data={[
                          { value: '01:00', label: '1:00 AM' },
                          { value: '02:00', label: '2:00 AM' },
                          { value: '03:00', label: '3:00 AM' },
                          { value: '04:00', label: '4:00 AM' },
                          { value: '05:00', label: '5:00 AM' },
                          { value: '06:00', label: '6:00 AM' },
                          { value: '07:00', label: '7:00 AM' },
                          { value: '08:00', label: '8:00 AM' },
                          { value: '09:00', label: '9:00 AM' },
                          { value: '10:00', label: '10:00 AM' },
                          { value: '11:00', label: '11:00 AM' },
                          { value: '12:00', label: '12:00 PM' },
                          { value: '13:00', label: '1:00 PM' },
                          { value: '14:00', label: '2:00 PM' },
                          { value: '15:00', label: '3:00 PM' },
                          { value: '16:00', label: '4:00 PM' },
                          { value: '17:00', label: '5:00 PM' },
                          { value: '18:00', label: '6:00 PM' },
                          { value: '19:00', label: '7:00 PM' },
                          { value: '20:00', label: '8:00 PM' },
                          { value: '21:00', label: '9:00 PM' },
                          { value: '22:00', label: '10:00 PM' },
                          { value: '23:00', label: '11:00 PM' },
                          { value: '23:59', label: '11:59 PM' },
                        ]}
                        size="sm"
                        disabled={uploading}
                        style={{ flex: 1 }}
                      />
                      {timeRanges.length > 1 && (
                        <Button
                          variant="subtle"
                          color="red"
                          size="sm"
                          px="xs"
                          onClick={() => {
                            setTimeRanges(timeRanges.filter((_, i) => i !== index));
                          }}
                          disabled={uploading}
                        >
                          <IconTrash size={16} />
                        </Button>
                      )}
                    </Group>
                  ))}

                  {timeRanges.length < 4 && (
                    <Button
                      variant="light"
                      size="xs"
                      leftSection={<IconPlus size={14} />}
                      onClick={() => {
                        setTimeRanges([...timeRanges, { start: '18:00', end: '22:00' }]);
                      }}
                      disabled={uploading}
                      style={{ alignSelf: 'flex-start' }}
                    >
                      Add Time Window
                    </Button>
                  )}
                </Stack>

                {/* Posts Per Day */}
                <NumberInput
                  label="Posts Per Day"
                  placeholder="How many posts per day?"
                  value={postsPerDay}
                  // Kept as given (an empty field is '' and fails the "at least 1" check)
                  onChange={(value: string | number) => setPostsPerDay(value as number)}
                  min={1}
                  max={50}
                  size="sm"
                  disabled={uploading}
                  description="Maximum number of posts to schedule each day"
                />

                {/* Smart Options */}
                <Stack gap="xs">
                  <Switch
                    label="Respect Existing Schedule"
                    description="Only add posts up to your daily limit. Example: If a day has 1 post and limit is 3, add 2 more."
                    checked={respectExistingSchedule}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRespectExistingSchedule(e.currentTarget.checked)}
                    disabled={uploading}
                    size="sm"
                  />
                  <Switch
                    label="Start After Last Scheduled Post"
                    description="Begin scheduling from the day after your last existing scheduled post"
                    checked={startAfterLastPost}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStartAfterLastPost(e.currentTarget.checked)}
                    disabled={uploading}
                    size="sm"
                  />
                </Stack>

                {/* Preview Info */}
                {startDate && (
                  <Alert icon={<IconInfoCircle size={16} />} color="violet" variant="light">
                    <Text size="xs">
                      Posts will be randomly distributed starting from {startDate.toLocaleDateString(getAppLocale())},
                      within {timeRanges.length === 1
                        ? `${timeRanges[0].start} - ${timeRanges[0].end}`
                        : timeRanges.map((r) => `${r.start}-${r.end}`).join(' and ')
                      }, with up to {postsPerDay} post{postsPerDay > 1 ? 's' : ''} per day.
                      {respectExistingSchedule && ' Will fill available slots on days with existing posts.'}
                      {startAfterLastPost && ' Scheduling will begin after your last scheduled post.'}
                    </Text>
                  </Alert>
                )}
              </Stack>
            )}
          </Stack>
        </Card>

        {/* Upload Progress */}
        {uploading && (
          <Box>
            <Text size="sm" mb="xs">Processing...</Text>
            <Progress value={uploadProgress} animated />
          </Box>
        )}

        {/* Action Buttons */}
        <Group justify="flex-end" gap="sm" pt="md" style={{
          borderTop: '1px solid var(--line)',
        }}>
          <Button variant="subtle" onClick={onClose} disabled={uploading}>
            Cancel
          </Button>
          <Button
            onClick={handleUpload}
            loading={uploading}
            disabled={!file}
            leftSection={<IconUpload size={16} />}
            color="violet"
          >
            {uploading ? 'Uploading...' : 'Upload & Schedule'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};

export default CSVUploadModal;
