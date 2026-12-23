import React, { useMemo, useState } from 'react';
import { Button, Text, Textarea, UnstyledButton } from '@mantine/core';
import { IconArrowLeft, IconChevronRight, IconPlus, IconSparkles } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import PlatformMark, { findPostAvatarUrl } from '../PlatformMark';
import { useAccount } from '../../contexts/AccountContext';
import { getDayLabel } from '../../utils/dashboardInsights';
import './MobileQueue.css';
import { getAppLocale } from '../../utils/locale';

/** A scheduled post as listed on the phone Queue. */
export interface MobileQueuePost {
  id: string;
  scheduledFor: string;
  content?: string;
  channelType?: string;
  accountHandle?: string;
}

/** A generated draft waiting to be scheduled. */
export interface MobileQueueDraft {
  id: string;
  content: string;
}

interface DayGroup {
  label: string;
  posts: MobileQueuePost[];
}

export interface MobileQueueProps {
  posts: MobileQueuePost[];
  drafts: MobileQueueDraft[];
  onCreate: () => void;
  onOpenPost: (post: MobileQueuePost) => void;
  onEditDraft: (id: string, content: string) => void;
  onRemoveDraft: (id: string) => void;
  onScheduleAllDrafts: () => void;
}

const formatTime = (iso: string): string => new Date(iso).toLocaleTimeString(getAppLocale(), { hour: 'numeric', minute: '2-digit' });

// Group posts (already sorted) under "Today", "Tomorrow" or a date
function groupByDay(posts: MobileQueuePost[]): DayGroup[] {
  const groups: DayGroup[] = [];
  posts.forEach((post) => {
    const label = getDayLabel(new Date(post.scheduledFor));
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.posts.push(post);
    else groups.push({ label, posts: [post] });
  });
  return groups;
}

/**
 * Phone Queue: upcoming posts, a drafts card, and one "New post" button.
 * Everything else (calendar, tabs, bulk tools) stays on the desktop layout.
 */
export default function MobileQueue({
  posts,
  drafts,
  onCreate,
  onOpenPost,
  onEditDraft,
  onRemoveDraft,
  onScheduleAllDrafts,
}: MobileQueueProps): JSX.Element {
  const { t } = useTranslation();
  const { accounts } = useAccount();
  const [showDrafts, setShowDrafts] = useState<boolean>(false);

  const upcoming = useMemo(
    () => [...posts].sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime()),
    [posts]
  );

  if (showDrafts && drafts.length > 0) {
    return (
      <div className="mq">
        <UnstyledButton className="mq-back" onClick={() => setShowDrafts(false)}>
          <IconArrowLeft size={18} />
          {t('queue.mobile.back', 'Back')}
        </UnstyledButton>
        <Text component="h1" className="mq-title">
          {t('queue.mobile.draftsTitle', { defaultValue: 'Drafts ({{count}})', count: drafts.length })}
        </Text>

        <div className="mq-drafts">
          {drafts.map((draft, index) => (
            <div key={draft.id} className="sc-card mq-draft">
              <Textarea
                aria-label={t('queue.mobile.draftLabel', { defaultValue: 'Draft {{number}}', number: index + 1 })}
                value={draft.content}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onEditDraft(draft.id, e.target.value)}
                autosize
                minRows={2}
                variant="unstyled"
              />
              <Button
                variant="subtle"
                color="gray"
                size="xs"
                onClick={() => onRemoveDraft(draft.id)}
                aria-label={t('queue.mobile.removeDraft', { defaultValue: 'Remove draft {{number}}', number: index + 1 })}
              >
                {t('queue.mobile.remove', 'Remove')}
              </Button>
            </div>
          ))}
        </div>

        <div className="mq-sticky">
          <Button fullWidth size="md" onClick={onScheduleAllDrafts}>
            {t('queue.mobile.scheduleAll', { defaultValue: 'Schedule all {{count}}', count: drafts.length })}
          </Button>
        </div>
      </div>
    );
  }

  const summary = upcoming.length === 0
    ? t('queue.mobile.empty', 'Nothing scheduled yet.')
    : upcoming.length === 1
      ? t('queue.mobile.oneScheduled', '1 post scheduled')
      : t('queue.mobile.scheduledCount', { defaultValue: '{{count}} posts scheduled', count: upcoming.length });

  return (
    <div className="mq">
      <div className="mq-head">
        <div>
          <Text component="h1" className="mq-title">{t('queue.header.title', 'Queue')}</Text>
          <Text className="mq-summary">{summary}</Text>
        </div>
        <Button leftSection={<IconPlus size={16} />} onClick={onCreate}>
          {t('queue.mobile.newPost', 'New post')}
        </Button>
      </div>

      {drafts.length > 0 && (
        <UnstyledButton className="sc-card mq-drafts-card" onClick={() => setShowDrafts(true)}>
          <IconSparkles size={18} className="mq-accent" />
          <span className="mq-drafts-text">
            {drafts.length === 1
              ? t('queue.mobile.oneDraft', '1 draft ready')
              : t('queue.mobile.draftsReady', { defaultValue: '{{count}} drafts ready', count: drafts.length })}
          </span>
          <span className="mq-review">{t('queue.mobile.review', 'Review')}</span>
          <IconChevronRight size={16} className="mq-accent" />
        </UnstyledButton>
      )}

      {groupByDay(upcoming).map((group) => (
        <section key={group.label} className="mq-day">
          <h2 className="mq-day-label">{group.label}</h2>
          {group.posts.map((post) => (
            <UnstyledButton
              key={post.id}
              className="mq-post"
              onClick={() => onOpenPost(post)}
            >
              <span className="mq-time">{formatTime(post.scheduledFor)}</span>
              <span className="mq-text">{post.content}</span>
              <PlatformMark channelType={post.channelType} avatarUrl={findPostAvatarUrl(accounts, post.accountHandle, post.channelType)} size="sm" />
            </UnstyledButton>
          ))}
        </section>
      ))}
    </div>
  );
}
