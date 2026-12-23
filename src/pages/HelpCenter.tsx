import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Loader } from '@mantine/core';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import {
  IconBrandBluesky,
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandMastodon,
  IconBrandTelegram,
  IconBrandThreads,
  IconMail,
  IconRocket,
  IconSearch,
} from '@tabler/icons-react';
import ReactMarkdown from 'react-markdown';
import SEO from '../components/SEO';
import ArticleLayout, { PublicPage } from '../components/ArticleLayout';
import classes from './HelpCenter.module.css';

const SUPPORT_EMAIL = 'support@example.com';

interface HelpArticle {
  id: string;
  title: string;
  file: string;
  icon: TablerIcon;
  description: string;
}

interface HelpSection {
  id: string;
  title: string;
  articles: HelpArticle[];
}

const HELP_SECTIONS: HelpSection[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    articles: [
      {
        id: 'getting-started',
        title: 'Getting started with Sidecar',
        file: 'getting-started.md',
        icon: IconRocket,
        description: 'Create your account, connect a channel and schedule your first post.',
      },
    ],
  },
  {
    id: 'channels',
    title: 'Connect a channel',
    articles: [
      { id: 'threads', title: 'Threads', file: 'channels/threads-quick-start.md', icon: IconBrandThreads, description: 'Connect a Threads account' },
      { id: 'instagram', title: 'Instagram', file: 'channels/instagram-quick-start.md', icon: IconBrandInstagram, description: 'Connect an Instagram professional account' },
      { id: 'facebook', title: 'Facebook', file: 'channels/facebook-quick-start.md', icon: IconBrandFacebook, description: 'Connect a Facebook Page' },
      { id: 'bluesky', title: 'Bluesky', file: 'channels/bluesky-quick-start.md', icon: IconBrandBluesky, description: 'Connect Bluesky with an app password' },
      { id: 'mastodon', title: 'Mastodon', file: 'channels/mastodon-quick-start.md', icon: IconBrandMastodon, description: 'Connect a Mastodon account on any server' },
      { id: 'telegram', title: 'Telegram', file: 'channels/telegram-quick-start.md', icon: IconBrandTelegram, description: 'Connect a Telegram channel' },
    ],
  },
];

const NOT_FOUND_MARKDOWN = '# Article not found\n\nThis help article could not be loaded. Go back to the Help Center or email us.';

const SupportCard = (): JSX.Element => (
  <section className={`sc-card ${classes.support}`} aria-labelledby="help-support-title">
    <div className={classes.supportText}>
      <h2 id="help-support-title" className={classes.supportTitle}>Still stuck?</h2>
      <p className={classes.supportBody}>Email us with what you were trying to do and what happened.</p>
    </div>
    <a href={`mailto:${SUPPORT_EMAIL}`} className="sc-btn">
      <IconMail size={16} aria-hidden="true" />
      Email support
    </a>
  </section>
);

const HelpCenter = (): JSX.Element => {
  const { section, page } = useParams();
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [markdownContent, setMarkdownContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const currentArticle = useMemo((): HelpArticle | null => {
    if (!section || !page) return null;
    return HELP_SECTIONS.find((s) => s.id === section)?.articles.find((a) => a.id === page) || null;
  }, [section, page]);

  // Load the article's markdown
  useEffect(() => {
    if (!section || !page) return;
    if (!currentArticle) {
      setMarkdownContent(NOT_FOUND_MARKDOWN);
      return;
    }

    const loadMarkdown = async (): Promise<void> => {
      setLoading(true);
      try {
        const response = await fetch(`/docs/help/${currentArticle.file}`);
        if (!response.ok) {
          throw new Error(`Failed to load help article: ${response.status}`);
        }
        setMarkdownContent(await response.text());
      } catch (error) {
        console.error('Error loading markdown:', error);
        setMarkdownContent(NOT_FOUND_MARKDOWN);
      } finally {
        setLoading(false);
      }
    };

    loadMarkdown();
  }, [section, page, currentArticle]);

  const filteredSections = useMemo((): HelpSection[] => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return HELP_SECTIONS;

    return HELP_SECTIONS
      .map((s) => ({
        ...s,
        articles: s.articles.filter((article) =>
          article.title.toLowerCase().includes(query) || article.description.toLowerCase().includes(query)
        ),
      }))
      .filter((s) => s.articles.length > 0);
  }, [searchQuery]);

  // Article view
  if (section && page) {
    const sectionNav = (
      <aside className="ar-aside">
        {HELP_SECTIONS.map((helpSection) => (
          <nav key={helpSection.id} aria-labelledby={`help-nav-${helpSection.id}`}>
            <p id={`help-nav-${helpSection.id}`} className="ar-aside-title">{helpSection.title}</p>
            {helpSection.articles.map((article) => {
              const isCurrent = helpSection.id === section && article.id === page;
              return (
                <Link
                  key={article.id}
                  to={`/help/${helpSection.id}/${article.id}`}
                  className="sc-nav"
                  aria-current={isCurrent ? 'page' : undefined}
                >
                  <article.icon size={18} aria-hidden="true" />
                  {article.title}
                </Link>
              );
            })}
          </nav>
        ))}
      </aside>
    );

    return (
      <>
        <SEO
          title={`${currentArticle?.title || 'Article'} - Help Center`}
          description={currentArticle?.description || 'Sidecar help article'}
          url={`/help/${section}/${page}`}
        />
        <ArticleLayout
          back={{ to: '/help', label: 'Help Center' }}
          aside={sectionNav}
          end={<div className={classes.articleEnd}><SupportCard /></div>}
        >
          {loading ? (
            <div className={classes.loading}>
              <Loader color="var(--accent)" size="md" />
            </div>
          ) : (
            <ReactMarkdown>{markdownContent}</ReactMarkdown>
          )}
        </ArticleLayout>
      </>
    );
  }

  // Help center index
  return (
    <>
      <SEO
        title="Help Center"
        description="Find answers and learn how to use Sidecar. Browse guides for getting started and connecting social media channels."
        url="/help"
      />
      <PublicPage>
        <div className="ar-index">
          <header className="ar-index-head">
            <h1 className="ar-h1">Help Center</h1>
            <p className="ar-lede">Guides for setting up Sidecar and connecting your accounts.</p>
            <div className={classes.search}>
              <IconSearch size={18} className={classes.searchIcon} aria-hidden="true" />
              <input
                type="search"
                className={classes.searchInput}
                placeholder="Search help articles"
                aria-label="Search help articles"
                value={searchQuery}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
              />
            </div>
          </header>

          {filteredSections.length === 0 && (
            <p className={classes.empty} role="status">
              No articles match "{searchQuery}". Try another word, or email us below.
            </p>
          )}

          {filteredSections.map((helpSection) => (
            <section key={helpSection.id} aria-labelledby={`help-section-${helpSection.id}`} className={classes.section}>
              <h2 id={`help-section-${helpSection.id}`} className={classes.sectionTitle}>{helpSection.title}</h2>
              <ul className="ar-cards">
                {helpSection.articles.map((article) => (
                  <li key={article.id}>
                    <Link to={`/help/${helpSection.id}/${article.id}`} className={`ar-card ${classes.articleCard}`}>
                      <span className={classes.icon} aria-hidden="true">
                        <article.icon size={20} />
                      </span>
                      <div className={classes.articleText}>
                        <h3 className={classes.articleTitle}>{article.title}</h3>
                        <p className="ar-card-text">{article.description}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <SupportCard />
        </div>
      </PublicPage>
    </>
  );
};

export default HelpCenter;
