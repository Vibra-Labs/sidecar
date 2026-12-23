import React, { useState } from 'react';
import {
  Text,
  Title,
  Stack,
  Group,
  Button,
  Divider,
  Paper,
} from '@mantine/core';
import { IconChevronDown, IconLock } from '@tabler/icons-react';
import { getAppLocale } from '../utils/locale';

/** Analysis result from the backend; fields may be strings, arrays or missing. */
export type AnalysisContent = Record<string, unknown>;

export interface AnalysisMetadata {
  postsAnalyzed?: number;
  generatedAt?: string | number;
  usageRemaining?: number;
}

export interface TopPerformingPost {
  text?: string;
  reason?: string;
}

interface SectionDef {
  key: string;
  title: string;
  asList: boolean;
  tone?: string;
}

interface AnalysisSection extends SectionDef {
  items: string[];
}

export interface AIAnalysisDisplayProps {
  analysis?: AnalysisContent | null;
  metadata?: AnalysisMetadata | null;
  locked?: boolean;
  onUnlock?: () => void;
  actions?: React.ReactNode;
  layout?: 'card' | 'report';
}

const FREE_PREVIEW_SECTIONS = 2;
// The report shows this many points per list until the reader asks for more
const LIST_PREVIEW = 3;
const BULLET_PATTERN = /^\s*(?:[-•*]|\d+[.)])\s+/;

// Strip markdown headings/bullets so AI text renders as plain lines
const cleanLine = (line: string): string => line.replace(/^#+\s*/, '').replace(BULLET_PATTERN, '').trim();

// Accept either an array of strings or a newline-separated string
const toItems = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value
      .map((item: unknown) => (typeof item === 'string' ? item : (item as { text?: string } | null)?.text || ''))
      .map(cleanLine)
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split('\n').map(cleanLine).filter(Boolean);
  }
  return [];
};

// Render **bold** segments; everything else as plain text
const renderInline = (text: string): JSX.Element[] =>
  text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={index}>{part.slice(2, -2)}</strong>
      : <React.Fragment key={index}>{part}</React.Fragment>
  );

// `tone` colors the list markers in the report layout (a CSS token name)
const SECTION_DEFS: SectionDef[] = [
  { key: 'summary', title: 'Summary', asList: false },
  { key: 'strengths', title: "What's working", asList: true, tone: '--success' },
  { key: 'improvements', title: 'What to improve', asList: true, tone: '--warning' },
  { key: 'recommendations', title: 'Recommendations', asList: true, tone: '--accent' },
  { key: 'contentStrategy', title: 'Content strategy', asList: false },
  { key: 'engagementInsights', title: 'Audience engagement', asList: false },
];

const SparkIcon = (): JSX.Element => (
  <svg className="sc-spark" viewBox="0 0 16 16" aria-hidden="true">
    <path fill="currentColor" d="M8 1l1.6 4.4L14 7l-4.4 1.6L8 13l-1.6-4.4L2 7l4.4-1.6z" />
  </svg>
);

const CARD_STYLE: React.CSSProperties = { padding: 20, display: 'flex', flexDirection: 'column', gap: 12 };
const H2_STYLE: React.CSSProperties = { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600, color: 'var(--ink)' };
const BODY_STYLE: React.CSSProperties = { margin: 0, fontSize: 15, lineHeight: '24px', color: 'var(--ink)' };
const LIST_STYLE: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 };

// Report body: paragraphs, or a list with token-colored dots
interface ReportBodyProps {
  items: string[];
  asList: boolean;
  tone?: string;
}

const ReportBody = ({ items, asList, tone }: ReportBodyProps): JSX.Element | JSX.Element[] => {
  if (!asList) {
    return items.map((item, index) => <p key={index} style={BODY_STYLE}>{renderInline(item)}</p>);
  }
  return (
    <ul style={LIST_STYLE}>
      {items.map((item, index) => (
        <li key={index} style={{ ...BODY_STYLE, display: 'flex', gap: 10 }}>
          <span
            aria-hidden="true"
            style={{ flex: 'none', width: 6, height: 6, marginTop: 9, borderRadius: '50%', background: `var(${tone || '--ink-muted'})` }}
          />
          <span style={{ minWidth: 0 }}>{renderInline(item)}</span>
        </li>
      ))}
    </ul>
  );
};

// One report card, trimmed to a short preview with a button to show the rest
interface ReportSectionProps {
  section: AnalysisSection;
  headingId: string;
}

const ReportSection = ({ section, headingId }: ReportSectionProps): JSX.Element => {
  const [expanded, setExpanded] = useState<boolean>(false);
  const hidden = section.asList ? section.items.length - LIST_PREVIEW : 0;
  const items = expanded || hidden <= 0 ? section.items : section.items.slice(0, LIST_PREVIEW);

  return (
    <section aria-labelledby={headingId} className="sc-card" style={CARD_STYLE}>
      <h2 id={headingId} style={H2_STYLE}>{section.title}</h2>
      <ReportBody items={items} asList={section.asList} tone={section.tone} />
      {hidden > 0 && !expanded && (
        <Button variant="subtle" size="compact-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setExpanded(true)}>
          {`Show ${hidden} more`}
        </Button>
      )}
    </section>
  );
};

// Longer text sections share one card that starts collapsed
interface InsightsCardProps {
  sections: AnalysisSection[];
}

const InsightsCard = ({ sections }: InsightsCardProps): JSX.Element => {
  const [open, setOpen] = useState<boolean>(false);
  return (
    <section className="sc-card" style={CARD_STYLE}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{ all: 'unset', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }}
      >
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ ...H2_STYLE, display: 'block' }}>More insights</span>
          <span style={{ display: 'block', fontSize: 13, lineHeight: '20px', color: 'var(--ink-muted)' }}>
            {sections.map((section) => section.title).join(' · ')}
          </span>
        </span>
        <IconChevronDown
          size={18}
          aria-hidden="true"
          style={{ color: 'var(--ink-muted)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 150ms ease' }}
        />
      </button>
      {open && sections.map((section) => (
        <div key={section.key} style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
          <h3 style={{ margin: 0, fontSize: 14, lineHeight: '20px', fontWeight: 600, color: 'var(--ink)' }}>{section.title}</h3>
          <ReportBody items={section.items} asList={false} />
        </div>
      ))}
    </section>
  );
};

// Full-page layout: summary as a highlighted card, then one card per section
interface ReportLayoutProps {
  sections: AnalysisSection[];
  visibleSections: AnalysisSection[];
  lockedSections: AnalysisSection[];
  onUnlock?: () => void;
  topPosts: TopPerformingPost[];
  showTopPosts: boolean;
}

const ReportLayout = ({
  sections,
  visibleSections,
  lockedSections,
  onUnlock,
  topPosts,
  showTopPosts,
}: ReportLayoutProps): JSX.Element => {
  if (sections.length === 0) {
    return (
      <div className="sc-empty">
        <Text fz={15} style={{ color: 'var(--ink-muted)' }}>
          This analysis has no content to show. Try running a new one.
        </Text>
      </div>
    );
  }

  return (
    <Stack gap={16}>
      {visibleSections.filter((section) => section.asList || section.key === 'summary').map((section) => {
        const headingId = `analysis-section-${section.key}`;
        if (section.key === 'summary') {
          return (
            <section
              key={section.key}
              aria-labelledby={headingId}
              className="sc-card"
              style={{ ...CARD_STYLE, gap: 10, background: 'var(--accent-soft)', boxShadow: 'none' }}
            >
              <h2 className="sc-kicker" id={headingId} style={{ margin: 0 }}>
                <SparkIcon />
                {section.title}
              </h2>
              {section.items.map((item, index) => (
                <p key={index} style={{ margin: 0, fontSize: 17, lineHeight: '27px', fontWeight: 500, color: 'var(--ink)' }}>
                  {renderInline(item)}
                </p>
              ))}
            </section>
          );
        }
        return <ReportSection key={section.key} section={section} headingId={headingId} />;
      })}

      {visibleSections.some((section) => !section.asList && section.key !== 'summary') && (
        <InsightsCard sections={visibleSections.filter((section) => !section.asList && section.key !== 'summary')} />
      )}

      {lockedSections.length > 0 && (
        <section className="sc-card" style={{ ...CARD_STYLE, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ display: 'inline-flex', color: 'var(--accent-ink)' }}><IconLock size={18} aria-hidden="true" /></span>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <Text fz={15} fw={600} style={{ color: 'var(--ink)' }}>
              {lockedSections.length} more {lockedSections.length === 1 ? 'section' : 'sections'}
            </Text>
            <Text fz={13} style={{ color: 'var(--ink-muted)' }}>{lockedSections.map((s) => s.title).join(', ')}</Text>
          </div>
          {onUnlock && <Button onClick={onUnlock}>Upgrade to see all</Button>}
        </section>
      )}

      {showTopPosts && topPosts.length > 0 && (
        <section aria-labelledby="analysis-section-top-posts" className="sc-card" style={{ ...CARD_STYLE, gap: 0 }}>
          <h2 id="analysis-section-top-posts" style={{ ...H2_STYLE, marginBottom: 8 }}>Posts that did well</h2>
          {topPosts.map((post, index) => (
            <div key={index} style={{ padding: '12px 0', borderTop: index > 0 ? '1px solid var(--line)' : 'none' }}>
              <Text fz={15} lh="22px" lineClamp={2} style={{ color: 'var(--ink)' }}>{post.text}</Text>
              {post.reason && <Text fz={13} mt={4} style={{ color: 'var(--ink-muted)' }}>{post.reason}</Text>}
            </div>
          ))}
        </section>
      )}
    </Stack>
  );
};

interface SectionBodyProps {
  items: string[];
  asList: boolean;
}

const SectionBody = ({ items, asList }: SectionBodyProps): JSX.Element => (
  <Stack gap={6}>
    {items.map((item, index) => (
      <Group key={index} gap={8} wrap="nowrap" align="flex-start">
        {asList && <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>•</Text>}
        <Text size="sm" style={{ lineHeight: 1.6 }}>{renderInline(item)}</Text>
      </Group>
    ))}
  </Stack>
);

/**
 * AIAnalysisDisplay - renders whichever analysis sections are present.
 * Tolerates missing fields and strings vs arrays, since the backend shape can change.
 * layout="card" (default) is one compact card; layout="report" is the full-page report,
 * where the page renders its own title, meta line and actions.
 */
const AIAnalysisDisplay = ({
  analysis,
  metadata,
  locked = false,
  onUnlock,
  actions,
  layout = 'card',
}: AIAnalysisDisplayProps): JSX.Element | null => {
  if (!analysis || typeof analysis !== 'object') return null;

  const sections: AnalysisSection[] = SECTION_DEFS
    .map((def) => ({ ...def, items: toItems(analysis[def.key]) }))
    .filter((section) => section.items.length > 0);

  const visibleSections = locked ? sections.slice(0, FREE_PREVIEW_SECTIONS) : sections;
  const lockedSections = locked ? sections.slice(FREE_PREVIEW_SECTIONS) : [];

  const topPosts: TopPerformingPost[] = Array.isArray(analysis.topPerformingPosts)
    ? (analysis.topPerformingPosts as (TopPerformingPost | null)[])
      .filter((post): post is TopPerformingPost => Boolean(post && post.text))
      .slice(0, 3)
    : [];

  if (layout === 'report') {
    return (
      <ReportLayout
        sections={sections}
        visibleSections={visibleSections}
        lockedSections={lockedSections}
        onUnlock={onUnlock}
        topPosts={topPosts}
        showTopPosts={!locked}
      />
    );
  }

  const postsAnalyzed = metadata?.postsAnalyzed;
  const generatedAt = metadata?.generatedAt ? new Date(metadata.generatedAt) : null;
  const metaParts = [
    typeof postsAnalyzed === 'number' && `${postsAnalyzed} posts analyzed`,
    generatedAt && !Number.isNaN(generatedAt.getTime()) && generatedAt.toLocaleDateString(getAppLocale()),
    typeof metadata?.usageRemaining === 'number' && `${metadata.usageRemaining} analyses left this month`,
  ].filter(Boolean);

  return (
    <section className="sc-card" style={{ padding: 20 }}>
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <div>
          <Title order={2} fz={16} lh="24px" fw={600}>AI analysis</Title>
          {metaParts.length > 0 && <Text size="xs" c="dimmed">{metaParts.join(' · ')}</Text>}
        </div>
        {actions}
      </Group>

      {sections.length === 0 ? (
        <Text size="sm" c="dimmed" mt="md">
          This analysis has no content to show. Try running a new one.
        </Text>
      ) : (
        <Stack gap="md" mt="md">
          {visibleSections.map((section, index) => (
            <React.Fragment key={section.key}>
              {index > 0 && <Divider />}
              <div>
                <Text fw={600} size="sm" mb={6}>{section.title}</Text>
                <SectionBody items={section.items} asList={section.asList} />
              </div>
            </React.Fragment>
          ))}
        </Stack>
      )}

      {lockedSections.length > 0 && (
        <Paper withBorder radius="md" p="md" mt="md">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Group gap="xs" wrap="nowrap">
              <IconLock size={16} />
              <Text size="sm">
                {lockedSections.length} more {lockedSections.length === 1 ? 'section' : 'sections'}:{' '}
                <Text span c="dimmed" size="sm">{lockedSections.map((s) => s.title).join(', ')}</Text>
              </Text>
            </Group>
            {onUnlock && (
              <Button size="xs" onClick={onUnlock}>
                Upgrade to see all
              </Button>
            )}
          </Group>
        </Paper>
      )}

      {!locked && topPosts.length > 0 && (
        <>
          <Divider my="md" />
          <Text fw={600} size="sm" mb={6}>Posts that did well</Text>
          <Stack gap="xs">
            {topPosts.map((post, index) => (
              <Paper key={index} withBorder radius="md" p="sm">
                <Text size="sm" lineClamp={3}>{post.text}</Text>
                {post.reason && <Text size="xs" c="dimmed" mt={4}>{post.reason}</Text>}
              </Paper>
            ))}
          </Stack>
        </>
      )}
    </section>
  );
};

export default AIAnalysisDisplay;
