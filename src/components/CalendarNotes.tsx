import React, { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Stack,
  Group,
  Text,
  Badge,
  ActionIcon,
  Button,
  Modal,
  TextInput,
  Textarea,
  Select,
  Paper,
  Card,
  ThemeIcon,
  Tooltip,
  Menu,
  Checkbox,
  Switch,
  SimpleGrid,
  Collapse,
  Alert,
} from '@mantine/core';
import { DatePickerInput, DateValue } from '@mantine/dates';
import { notifications } from '@mantine/notifications';
import {
  IconPlus,
  IconEdit,
  IconTrash,
  IconNote,
  IconSearch,
  IconFilter,
  IconDownload,
  IconLink,
  IconUsers,
  IconLock,
  IconRepeat,
  IconChevronDown,
  IconChevronUp,
  IconDots,
  IconClock,
  IconCalendar,
} from '@tabler/icons-react';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { getThemeColors } from '../theme/colors';
import { getAppLocale } from '../utils/locale';

/** A planning note as kept in state and localStorage (dates as Date objects in state). */
export interface PlanningNote {
  id: string;
  title: string;
  content: string;
  category: string | null;
  date: Date;
  time: string | null;
  visibility: string | null;
  recurrence: string | null;
  linkedPostIds: string[];
  isCompleted: boolean;
  tags: string[];
  createdAt: Date;
  updatedAt: Date | null;
  createdBy?: string;
  parentNoteId?: string;
}

/** Fields edited in the note modal. */
type NoteForm = Pick<
  PlanningNote,
  'title' | 'content' | 'category' | 'date' | 'time' | 'visibility' | 'recurrence' | 'linkedPostIds' | 'isCompleted' | 'tags'
>;

/** A note as stored in localStorage, with ISO date strings. */
type StoredPlanningNote = Omit<PlanningNote, 'date' | 'createdAt' | 'updatedAt'> & {
  date: string;
  createdAt: string;
  updatedAt?: string | null;
};

/** The parts of a scheduled post the notes can link to. */
export interface NoteLinkablePost {
  id: string;
  content?: string;
}

type ExportFormat = 'json' | 'ical';

export interface CalendarNotesProps {
  selectedDate?: Date | null;
  scheduledPosts?: NoteLinkablePost[];
  compact?: boolean;
  onCollapseChange?: (isCollapsed: boolean) => void;
  isCollapsed?: boolean;
  hideCollapseButton?: boolean;
  /** Called after every save so the calendar can show the notes */
  onNotesChange?: (notes: PlanningNote[]) => void;
}

interface NoteCardProps {
  note: PlanningNote;
}

// Note categories
const NOTE_CATEGORIES = [
  { value: 'idea', label: 'Idea', icon: '💡', color: 'yellow' },
  { value: 'reminder', label: 'Reminder', icon: '🔔', color: 'blue' },
  { value: 'event', label: 'Event', icon: '📅', color: 'violet' },
  { value: 'task', label: 'Task', icon: '✅', color: 'green' },
  { value: 'content', label: 'Content Plan', icon: '📝', color: 'orange' },
];

// Recurrence options
const RECURRENCE_OPTIONS = [
  { value: 'none', label: 'No repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly' },
];

// Visibility options
const VISIBILITY_OPTIONS = [
  { value: 'personal', label: 'Personal', icon: IconLock },
  { value: 'team', label: 'Team', icon: IconUsers },
];

const NOTES_STORAGE_KEY = 'sidecar_calendar_notes';

function loadSavedNotes(): PlanningNote[] {
  try {
    const saved = JSON.parse(localStorage.getItem(NOTES_STORAGE_KEY) || '[]') as StoredPlanningNote[];
    return saved.map((note): PlanningNote => ({
      ...note,
      date: new Date(note.date),
      createdAt: new Date(note.createdAt),
      updatedAt: note.updatedAt ? new Date(note.updatedAt) : null,
    }));
  } catch (e) {
    console.error('Failed to load notes:', e);
    return [];
  }
}

const CalendarNotes = ({
  selectedDate,
  scheduledPosts = [],
  compact = false,
  onCollapseChange,
  isCollapsed: externalIsCollapsed,
  hideCollapseButton = false,
  onNotesChange,
}: CalendarNotesProps): JSX.Element => {
  const { colorScheme } = useTheme();
  const { user } = useAuth();
  const themeColors = getThemeColors(colorScheme);

  // State
  const [notes, setNotes] = useState<PlanningNote[]>(loadSavedNotes);
  const [filteredNotes, setFilteredNotes] = useState<PlanningNote[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<(string | null)[]>([]);
  const [visibilityFilter] = useState<string>('all');
  const [showCompleted, setShowCompleted] = useState<boolean>(true);
  const [internalIsCollapsed, setInternalIsCollapsed] = useState<boolean>(true); // Start collapsed by default

  // Use external state if provided, otherwise use internal
  const isCollapsed = externalIsCollapsed !== undefined ? externalIsCollapsed : internalIsCollapsed;
  const setIsCollapsed = (value: boolean): void => {
    if (onCollapseChange) {
      onCollapseChange(value);
    } else {
      setInternalIsCollapsed(value);
    }
  };

  // Modal states
  const [noteModalOpen, setNoteModalOpen] = useState<boolean>(false);
  const [editingNote, setEditingNote] = useState<PlanningNote | null>(null);
  const [linkPostModal, setLinkPostModal] = useState<boolean>(false);
  const [selectedNoteForLink, setSelectedNoteForLink] = useState<Partial<PlanningNote> | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);

  // Note form state
  const [noteForm, setNoteForm] = useState<NoteForm>({
    title: '',
    content: '',
    category: 'idea',
    date: selectedDate || new Date(),
    time: null,
    visibility: 'personal',
    recurrence: 'none',
    linkedPostIds: [],
    isCompleted: false,
    tags: [],
  });

  // Save notes to localStorage
  // Notes are loaded as the initial state, so saving an empty list is a real delete
  useEffect(() => {
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    } catch (e) {
      console.error('Failed to save notes:', e);
    }
    if (onNotesChange) onNotesChange(notes);
  }, [notes, onNotesChange]);

  // Filter notes based on search and filters
  useEffect(() => {
    let filtered = [...notes];

    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(note =>
        note.title.toLowerCase().includes(query) ||
        note.content.toLowerCase().includes(query) ||
        note.tags?.some(tag => tag.toLowerCase().includes(query))
      );
    }

    // Category filter
    if (categoryFilter.length > 0) {
      filtered = filtered.filter(note => categoryFilter.includes(note.category));
    }

    // Visibility filter
    if (visibilityFilter !== 'all') {
      filtered = filtered.filter(note => note.visibility === visibilityFilter);
    }

    // Completed filter
    if (!showCompleted) {
      filtered = filtered.filter(note => !note.isCompleted);
    }

    // Sort by date
    filtered.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    setFilteredNotes(filtered);
  }, [notes, searchQuery, categoryFilter, visibilityFilter, showCompleted]);

  // Get notes for selected date
  const notesForSelectedDate = useMemo((): PlanningNote[] => {
    if (!selectedDate) return [];
    const dateStr = selectedDate.toDateString();
    return notes.filter(note => new Date(note.date).toDateString() === dateStr);
  }, [notes, selectedDate]);

  // Open note modal for new note
  const handleAddNote = (): void => {
    setEditingNote(null);
    setNoteForm({
      title: '',
      content: '',
      category: 'idea',
      date: selectedDate || new Date(),
      time: null,
      visibility: 'personal',
      recurrence: 'none',
      linkedPostIds: [],
      isCompleted: false,
      tags: [],
    });
    setNoteModalOpen(true);
  };

  // Open note modal for editing
  const handleEditNote = (note: PlanningNote): void => {
    setEditingNote(note);
    setNoteForm({
      title: note.title,
      content: note.content,
      category: note.category,
      date: new Date(note.date),
      time: note.time,
      visibility: note.visibility,
      recurrence: note.recurrence,
      linkedPostIds: note.linkedPostIds || [],
      isCompleted: note.isCompleted,
      tags: note.tags || [],
    });
    setNoteModalOpen(true);
  };

  // Save note
  const handleSaveNote = (): void => {
    if (!noteForm.title.trim()) {
      notifications.show({
        title: 'Title Required',
        message: 'Please enter a title for the note.',
        color: 'orange',
      });
      return;
    }

    const now = new Date();

    if (editingNote) {
      // Update existing note
      setNotes(prev => prev.map(note =>
        note.id === editingNote.id
          ? {
              ...note,
              ...noteForm,
              updatedAt: now,
            }
          : note
      ));
      notifications.show({
        title: 'Note Updated',
        message: 'Your note has been updated.',
        color: 'green',
      });
    } else {
      // Create new note
      const newNote: PlanningNote = {
        id: `note_${Date.now()}`,
        ...noteForm,
        createdAt: now,
        updatedAt: null,
        createdBy: user?.uid,
      };
      setNotes(prev => [...prev, newNote]);

      // Handle recurrence - create future notes
      if (noteForm.recurrence !== 'none') {
        createRecurringNotes(newNote);
      }

      notifications.show({
        title: 'Note Created',
        message: noteForm.recurrence !== 'none'
          ? 'Note created with recurring reminders.'
          : 'Your note has been saved.',
        color: 'green',
      });
    }

    setNoteModalOpen(false);
    setEditingNote(null);
  };

  // Create recurring notes
  const createRecurringNotes = (baseNote: PlanningNote): void => {
    const recurringNotes: PlanningNote[] = [];
    const baseDate = new Date(baseNote.date);
    const intervals: Record<string, number> = {
      daily: 1,
      weekly: 7,
      biweekly: 14,
      monthly: 30,
    };

    const interval = baseNote.recurrence ? intervals[baseNote.recurrence] : undefined;
    if (!interval) return;

    // Create notes for the next 3 months (or 12 occurrences)
    for (let i = 1; i <= 12; i++) {
      const newDate = new Date(baseDate);
      if (baseNote.recurrence === 'monthly') {
        newDate.setMonth(newDate.getMonth() + i);
      } else {
        newDate.setDate(newDate.getDate() + (interval * i));
      }

      // Don't create notes more than 3 months in advance
      const threeMonthsLater = new Date();
      threeMonthsLater.setMonth(threeMonthsLater.getMonth() + 3);
      if (newDate > threeMonthsLater) break;

      recurringNotes.push({
        ...baseNote,
        id: `note_${Date.now()}_${i}`,
        date: newDate,
        parentNoteId: baseNote.id,
      });
    }

    if (recurringNotes.length > 0) {
      setNotes(prev => [...prev, ...recurringNotes]);
    }
  };

  // Delete note
  const handleDeleteNote = (noteId: string): void => {
    setNotes(prev => prev.filter(note => note.id !== noteId));
    notifications.show({
      title: 'Note Deleted',
      message: 'The note has been removed.',
      color: 'gray',
    });
  };

  // Toggle note completion
  const toggleNoteCompletion = (noteId: string): void => {
    setNotes(prev => prev.map(note =>
      note.id === noteId
        ? { ...note, isCompleted: !note.isCompleted, updatedAt: new Date() }
        : note
    ));
  };

  // Link note to post
  const handleLinkToPost = (note: PlanningNote): void => {
    setSelectedNoteForLink(note);
    setLinkPostModal(true);
  };

  // Save linked posts
  const handleSaveLinkedPosts = (postIds: string[]): void => {
    if (selectedNoteForLink) {
      setNotes(prev => prev.map(note =>
        note.id === selectedNoteForLink.id
          ? { ...note, linkedPostIds: postIds, updatedAt: new Date() }
          : note
      ));
      notifications.show({
        title: 'Posts Linked',
        message: `Linked ${postIds.length} post(s) to this note.`,
        color: 'green',
      });
    }
    setLinkPostModal(false);
    setSelectedNoteForLink(null);
  };

  // Export notes
  const handleExportNotes = (format: ExportFormat): void => {
    const exportData = {
      exportedAt: new Date().toISOString(),
      notes: filteredNotes.map(note => ({
        ...note,
        date: note.date.toISOString(),
        createdAt: note.createdAt.toISOString(),
        updatedAt: note.updatedAt?.toISOString(),
      })),
    };

    if (format === 'json') {
      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `calendar-notes-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    } else if (format === 'ical') {
      // Generate iCal format
      let icalContent = 'BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Sidecar//Calendar Notes//EN\n';

      filteredNotes.forEach(note => {
        const dateStr = note.date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        icalContent += 'BEGIN:VEVENT\n';
        icalContent += `UID:${note.id}@sidecar\n`;
        icalContent += `DTSTART:${dateStr}\n`;
        icalContent += `SUMMARY:${note.title}\n`;
        icalContent += `DESCRIPTION:${note.content.replace(/\n/g, '\\n')}\n`;
        icalContent += `CATEGORIES:${note.category}\n`;
        icalContent += 'END:VEVENT\n';
      });

      icalContent += 'END:VCALENDAR';

      const blob = new Blob([icalContent], { type: 'text/calendar' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `calendar-notes-${new Date().toISOString().slice(0, 10)}.ics`;
      a.click();
    }

    notifications.show({
      title: 'Notes Exported',
      message: `Exported ${filteredNotes.length} notes as ${format.toUpperCase()}`,
      color: 'green',
    });
    setExportModalOpen(false);
  };

  // Note card component
  const NoteCard = ({ note }: NoteCardProps): JSX.Element => {
    const category = NOTE_CATEGORIES.find(c => c.value === note.category);
    const linkedPosts = scheduledPosts.filter(p => note.linkedPostIds?.includes(p.id));

    return (
      <Card
        p="sm"
        radius="xl"
        shadow="sm"
        style={{
          opacity: note.isCompleted ? 0.6 : 1,
          backgroundColor: 'var(--surface-sunken)',
          border: 'none',
          boxShadow: 'none',
        }}
      >
        <Group justify="space-between" mb="xs">
          <Group gap="xs">
            <Checkbox
              checked={note.isCompleted}
              onChange={() => toggleNoteCompletion(note.id)}
              size="sm"
            />
            <Badge
              color={category?.color || 'gray'}
              variant="light"
              size="sm"
              leftSection={category?.icon}
            >
              {category?.label}
            </Badge>
            {note.visibility === 'team' && (
              <Tooltip label="Shared with team">
                <IconUsers size={14} color={themeColors.text.secondary} />
              </Tooltip>
            )}
            {note.recurrence !== 'none' && (
              <Tooltip label={`Repeats ${note.recurrence}`}>
                <IconRepeat size={14} color={themeColors.text.secondary} />
              </Tooltip>
            )}
          </Group>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" size="sm" aria-label="Note options">
                <IconDots size={14} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconEdit size={14} />} onClick={() => handleEditNote(note)}>
                Edit
              </Menu.Item>
              <Menu.Item leftSection={<IconLink size={14} />} onClick={() => handleLinkToPost(note)}>
                Link to Post
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={() => handleDeleteNote(note.id)}>
                Delete
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>

        <Text
          size="sm"
          fw={500}
          mb={4}
          style={{ textDecoration: note.isCompleted ? 'line-through' : 'none' }}
        >
          {note.title}
        </Text>

        {note.content && (
          <Text size="xs" c="dimmed" lineClamp={2} mb="xs">
            {note.content}
          </Text>
        )}

        <Group gap="xs">
          <Text size="xs" c="dimmed">
            <IconCalendar size={12} style={{ display: 'inline', marginRight: 4 }} />
            {new Date(note.date).toLocaleDateString(getAppLocale(), { month: 'short', day: 'numeric' })}
          </Text>
          {note.time && (
            <Text size="xs" c="dimmed">
              <IconClock size={12} style={{ display: 'inline', marginRight: 4 }} />
              {note.time}
            </Text>
          )}
          {linkedPosts.length > 0 && (
            <Badge size="xs" variant="outline" color="blue">
              {linkedPosts.length} linked post{linkedPosts.length !== 1 ? 's' : ''}
            </Badge>
          )}
        </Group>

        {(note.tags?.length ?? 0) > 0 && (
          <Group gap={4} mt="xs">
            {note.tags.map((tag, index) => (
              <Badge key={index} size="xs" variant="dot" color="gray">
                {tag}
              </Badge>
            ))}
          </Group>
        )}
      </Card>
    );
  };

  if (compact) {
    // Compact view for calendar sidebar
    return (
      <Stack gap="sm">
        <Group justify="space-between">
          <Text size="sm" fw={500}>Notes</Text>
          <ActionIcon size="sm" variant="light" onClick={handleAddNote}>
            <IconPlus size={14} />
          </ActionIcon>
        </Group>

        {notesForSelectedDate.length > 0 ? (
          <Stack gap="xs">
            {notesForSelectedDate.slice(0, 3).map(note => (
              <NoteCard key={note.id} note={note} />
            ))}
            {notesForSelectedDate.length > 3 && (
              <Text size="xs" c="dimmed" ta="center">
                +{notesForSelectedDate.length - 3} more notes
              </Text>
            )}
          </Stack>
        ) : (
          <Text size="xs" c="dimmed" ta="center">
            No notes for this date
          </Text>
        )}
      </Stack>
    );
  }

  // Content to show (either in Collapse or directly)
  const notesContent = (
    <>
      {/* Header with title and action buttons */}
      <Group justify="space-between" mb="sm">
        <Text size="lg" fw={600}>Planning Notes</Text>
        <Group gap="xs">
          <Button
            size="xs"
            variant="subtle"
            leftSection={<IconDownload size={14} />}
            onClick={() => setExportModalOpen(true)}
          >
            Export
          </Button>
          <Button
            size="xs"
            variant="light"
            leftSection={<IconPlus size={14} />}
            onClick={handleAddNote}
          >
            Add Note
          </Button>
        </Group>
      </Group>

      {/* Search and Filters */}
      <Paper p="sm" shadow="sm" radius="lg" mb="md" style={{ border: 'none' }}>
        <Stack gap="xs">
          <Group gap="xs">
            <TextInput
              placeholder="Search..."
              value={searchQuery}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
              leftSection={<IconSearch size={14} />}
              size="xs"
              style={{ flex: 1, minWidth: 60 }}
            />
            <Select
              placeholder="All"
              data={[
                { value: 'all', label: 'All' },
                ...NOTE_CATEGORIES.map(c => ({ value: c.value, label: c.label })),
              ]}
              value={categoryFilter.length > 0 ? categoryFilter[0] : 'all'}
              onChange={(val: string | null) => setCategoryFilter(val === 'all' ? [] : [val])}
              size="xs"
              style={{ width: 90 }}
              leftSection={<IconFilter size={12} />}
            />
          </Group>
          <Group justify="flex-end">
            <Switch
              label="Show completed"
              checked={showCompleted}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setShowCompleted(e.currentTarget.checked)}
              size="xs"
              labelPosition="left"
            />
          </Group>
        </Stack>
      </Paper>

      {/* Notes List */}
      <Stack gap="sm">
        {filteredNotes.length > 0 ? (
          filteredNotes.map(note => (
            <NoteCard key={note.id} note={note} />
          ))
        ) : (
          <Paper p="xl" shadow="sm" radius="xl" style={{ border: 'none' }}>
            <Stack align="center" gap="sm">
              <ThemeIcon size={50} radius="xl" variant="light" color="gray">
                <IconNote size={25} />
              </ThemeIcon>
              <Text c="dimmed">No notes found</Text>
              <Button size="sm" variant="light" onClick={handleAddNote}>
                Create your first note
              </Button>
            </Stack>
          </Paper>
        )}
      </Stack>
    </>
  );

  return (
    <Box>
      {/* When hideCollapseButton is true, show content directly */}
      {hideCollapseButton ? (
        notesContent
      ) : (
        <>
          {/* Collapsible Header Button */}
          <Button
            fullWidth
            variant="light"
            color="gray"
            justify="space-between"
            rightSection={isCollapsed ? <IconChevronDown size={16} /> : <IconChevronUp size={16} />}
            leftSection={
              <Group gap="xs">
                <IconNote size={16} />
                {notes.length > 0 && (
                  <Badge size="xs" variant="filled" color="violet" circle>
                    {notes.length}
                  </Badge>
                )}
              </Group>
            }
            onClick={() => setIsCollapsed(!isCollapsed)}
            mb="sm"
            styles={{
              root: {
                height: 40,
              },
              inner: {
                justifyContent: 'space-between',
              },
              label: {
                flex: 1,
              },
            }}
          >
            Planning Notes
          </Button>

          <Collapse in={!isCollapsed}>
            {notesContent}
          </Collapse>
        </>
      )}

      {/* Note Modal */}
      <Modal
        opened={noteModalOpen}
        onClose={() => setNoteModalOpen(false)}
        title={editingNote ? 'Edit Note' : 'Add Note'}
        size="lg"
      >
        <Stack gap="md">
          <TextInput
            label="Title"
            placeholder="Enter note title"
            value={noteForm.title}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNoteForm({ ...noteForm, title: e.target.value })}
            required
          />

          <Textarea
            label="Content"
            placeholder="Add details..."
            minRows={3}
            value={noteForm.content}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNoteForm({ ...noteForm, content: e.target.value })}
          />

          <SimpleGrid cols={2}>
            <Select
              label="Category"
              data={NOTE_CATEGORIES.map(c => ({ value: c.value, label: `${c.icon} ${c.label}` }))}
              value={noteForm.category}
              onChange={(val: string | null) => setNoteForm({ ...noteForm, category: val })}
            />

            <Select
              label="Visibility"
              data={VISIBILITY_OPTIONS.map(v => ({ value: v.value, label: v.label }))}
              value={noteForm.visibility}
              onChange={(val: string | null) => setNoteForm({ ...noteForm, visibility: val })}
            />
          </SimpleGrid>

          <SimpleGrid cols={2}>
            <DatePickerInput
              label="Date"
              placeholder="Pick date"
              value={noteForm.date}
              // The picker is not clearable, so it always hands back a date
              onChange={(date: DateValue) => setNoteForm({ ...noteForm, date: date as Date })}
            />

            <TextInput
              label="Time (optional)"
              placeholder="HH:MM"
              value={noteForm.time || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNoteForm({ ...noteForm, time: e.target.value })}
            />
          </SimpleGrid>

          <Select
            label="Repeat"
            data={RECURRENCE_OPTIONS}
            value={noteForm.recurrence}
            onChange={(val: string | null) => setNoteForm({ ...noteForm, recurrence: val })}
          />

          <TextInput
            label="Tags (comma-separated)"
            placeholder="content, idea, campaign"
            value={noteForm.tags?.join(', ') || ''}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNoteForm({
              ...noteForm,
              tags: e.target.value.split(',').map(t => t.trim()).filter(Boolean)
            })}
          />

          <Group justify="flex-end">
            <Button variant="subtle" onClick={() => setNoteModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveNote}>
              {editingNote ? 'Update Note' : 'Create Note'}
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Link Post Modal */}
      <Modal
        opened={linkPostModal}
        onClose={() => setLinkPostModal(false)}
        title="Link to Posts"
        size="md"
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            Select posts to link to this note.
          </Text>

          {scheduledPosts.length > 0 ? (
            <Stack gap="xs" style={{ maxHeight: 300, overflowY: 'auto' }}>
              {scheduledPosts.map(post => (
                <Paper key={post.id} p="sm" shadow="xs" radius="lg" style={{ border: 'none' }}>
                  <Checkbox
                    label={
                      <Text size="sm" lineClamp={1}>
                        {post.content?.slice(0, 50)}...
                      </Text>
                    }
                    checked={selectedNoteForLink?.linkedPostIds?.includes(post.id)}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                      const currentLinks = selectedNoteForLink?.linkedPostIds || [];
                      const newLinks = e.currentTarget.checked
                        ? [...currentLinks, post.id]
                        : currentLinks.filter(id => id !== post.id);
                      setSelectedNoteForLink({
                        ...selectedNoteForLink,
                        linkedPostIds: newLinks,
                      });
                    }}
                  />
                </Paper>
              ))}
            </Stack>
          ) : (
            <Alert color="gray" variant="light">
              No scheduled posts available to link.
            </Alert>
          )}

          <Group justify="flex-end">
            <Button variant="subtle" onClick={() => setLinkPostModal(false)}>
              Cancel
            </Button>
            <Button onClick={() => handleSaveLinkedPosts(selectedNoteForLink?.linkedPostIds || [])}>
              Save Links
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Export Modal */}
      <Modal
        opened={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title="Export Notes"
        centered
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            Export your notes to use in other applications.
          </Text>
          <Button
            fullWidth
            variant="light"
            leftSection={<IconDownload size={16} />}
            onClick={() => handleExportNotes('json')}
          >
            Export as JSON
          </Button>
          <Button
            fullWidth
            variant="light"
            leftSection={<IconCalendar size={16} />}
            onClick={() => handleExportNotes('ical')}
          >
            Export as iCal (.ics)
          </Button>
          <Button
            fullWidth
            variant="subtle"
            onClick={() => setExportModalOpen(false)}
          >
            Cancel
          </Button>
        </Stack>
      </Modal>
    </Box>
  );
};

export default CalendarNotes;
