import React from 'react';
import { Navigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import ArticleLayout from '../components/ArticleLayout';
import { isPublished } from '../utils/publishDate';

const PUBLISH_DATE = '2026-11-01';
const URL = 'https://sidecar.bz/blog/how-to-schedule-threads-posts';
const TITLE = 'How to Schedule Threads Posts: Built-In Scheduler and Tools';
const DESCRIPTION =
  'Two ways to schedule Threads posts: the built-in scheduler (up to 75 days ahead) and a scheduling tool. Step-by-step instructions, what each can and cannot do, and how to choose.';

const FAQS: { question: string; answer: string }[] = [
  {
    question: 'Can you schedule posts on Threads?',
    answer:
      'Yes. Threads has a built-in scheduler. Open the composer, choose Schedule from the three-dot menu, and pick a date and time. You can also use a third-party scheduling tool that connects to your Threads account.',
  },
  {
    question: 'How far ahead can you schedule Threads posts?',
    answer:
      'Up to 75 days in advance with the built-in scheduler, and you can schedule multiple posts per day.',
  },
  {
    question: 'Can you schedule replies on Threads?',
    answer:
      'No. Threads\' built-in scheduler only schedules original posts, not replies.',
  },
  {
    question: 'Where do scheduled Threads posts go?',
    answer:
      'In Threads, scheduled posts are kept in your drafts folder, where you can view, edit or delete them. In a scheduling tool, they appear in the tool\'s own queue or calendar.',
  },
  {
    question: 'Is it safe to use a third-party scheduler for Threads?',
    answer:
      'Schedulers connect through the official Threads API after you authorize them, and they should never ask for your password. You can disconnect the account in the tool at any time. Check that a tool is clear about what it can access before you connect.',
  },
];

const ScheduleThreadsPostsArticle = (): JSX.Element => {
  if (!isPublished(PUBLISH_DATE)) {
    return <Navigate to="/blog" replace />;
  }

  return (
    <>
      {/* SEO Metadata */}
      <Helmet>
        <title>How to Schedule Threads Posts (2026 Guide) | Sidecar</title>
        <meta name="description" content={DESCRIPTION} />
        <meta
          name="keywords"
          content="how to schedule Threads posts, Threads scheduler, schedule posts on Threads, Threads scheduling tool, Threads post scheduler, schedule Threads posts in advance, Threads content calendar"
        />

        {/* Canonical URL */}
        <link rel="canonical" href={URL} />

        {/* Open Graph / Facebook */}
        <meta property="og:type" content="article" />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:url" content={URL} />
        <meta property="og:site_name" content="Sidecar" />

        {/* Twitter */}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={TITLE} />
        <meta name="twitter:description" content={DESCRIPTION} />

        {/* Article metadata */}
        <meta property="article:published_time" content={PUBLISH_DATE} />
        <meta property="article:author" content="Sidecar Team" />
        <meta property="article:section" content="Threads Strategy" />
        <meta property="article:tag" content="Threads" />
        <meta property="article:tag" content="Scheduling" />
        <meta property="article:tag" content="Content Calendar" />

        {/* Structured Data - Article Schema */}
        <script type="application/ld+json">
          {JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: TITLE,
            description: DESCRIPTION,
            image: 'https://sidecar.bz/og-image.png',
            author: { '@type': 'Organization', name: 'Sidecar Team', url: 'https://sidecar.bz' },
            publisher: {
              '@type': 'Organization',
              name: 'Sidecar',
              logo: { '@type': 'ImageObject', url: 'https://sidecar.bz/logo512.png' },
            },
            datePublished: PUBLISH_DATE,
            dateModified: PUBLISH_DATE,
            mainEntityOfPage: { '@type': 'WebPage', '@id': URL },
            keywords: ['how to schedule Threads posts', 'Threads scheduler', 'schedule posts on Threads'],
            articleSection: 'Threads Strategy',
          })}
        </script>

        {/* Structured Data - FAQ Schema */}
        <script type="application/ld+json">
          {JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: FAQS.map(({ question, answer }) => ({
              '@type': 'Question',
              name: question,
              acceptedAnswer: { '@type': 'Answer', text: answer },
            })),
          })}
        </script>
      </Helmet>

      <ArticleLayout
        back={{ to: '/blog', label: 'Back to Blog' }}
        title="How to Schedule Threads Posts"
        lede="Threads has its own scheduler, and there are tools that add more. Here is how to use each, and which one fits how you post."
        meta="Published November 1, 2026 • 6 min read"
        ctaTitle="Schedule your Threads posts with Sidecar"
      >
        <p>
          Posting on Threads every day is easier when you do not have to be at your phone at 9 a.m. every morning.
          Scheduling lets you write posts when it suits you and have them publish later.
        </p>
        <p>
          There are two ways to do it: the scheduler built into Threads, and a scheduling tool. This guide walks
          through both so you can pick the one that fits.
        </p>

        <h2>The short answer</h2>
        <div className="ar-callout">
          <p>
            <strong>Built-in scheduler:</strong> free, and it handles original Threads posts up to 75 days ahead.
          </p>
          <p>
            <strong>Scheduling tool:</strong> worth it once you want a calendar view, several networks in one place,
            or help drafting posts.
          </p>
        </div>

        <h2>Method 1: Schedule a post in Threads</h2>
        <ul className="ar-cardlist">
          <li><strong>1. Start a new post:</strong> open Threads (the app or the website) and write your post as usual.</li>
          <li><strong>2. Open the menu:</strong> tap the three-dot menu at the top of the composer.</li>
          <li><strong>3. Choose Schedule:</strong> pick the date and time you want it to go out.</li>
          <li><strong>4. Confirm:</strong> the post is saved to your drafts folder with its scheduled time.</li>
        </ul>
        <p>
          Menu positions can vary between app versions, so if you do not see the three-dot menu, look for a
          Schedule option near the composer&apos;s other controls.
        </p>
        <p>
          To change or cancel a scheduled post, open your drafts folder. You can view, edit or delete it from there.
        </p>

        <h3>What the built-in scheduler covers</h3>
        <ul>
          <li>You can schedule up to 75 days ahead.</li>
          <li>You can schedule more than one post per day.</li>
          <li>Only original posts can be scheduled. Replies cannot.</li>
          <li>Scheduled posts live in your drafts folder, not on a calendar.</li>
          <li>It only covers Threads. Your other networks need their own scheduling.</li>
        </ul>

        <h2>Method 2: Schedule with a scheduling tool</h2>
        <p>
          A scheduling tool connects to your Threads account and publishes for you. Using Sidecar as the example, the
          steps look like this:
        </p>
        <ul className="ar-cardlist">
          <li><strong>1. Connect your account:</strong> sign in, choose Threads, and approve access through Threads&apos; own login screen.</li>
          <li><strong>2. Create a post:</strong> pick the account, write the text or generate a draft with AI in your brand voice, and add images if you want them.</li>
          <li><strong>3. Choose a time:</strong> schedule it for a specific date and time, or add it to your queue.</li>
          <li><strong>4. Check the calendar:</strong> your queue shows scheduled posts by week or month, so you can see gaps at a glance.</li>
        </ul>
        <p>
          Beyond the basics, the queue lets you set preferred posting times so open slots show on the calendar, edit
          or reschedule several posts at once, and pause the queue when you need a break. If a scheduled post fails
          to publish, you get a notification.
        </p>

        <h2>Which should you use?</h2>
        <h3>The built-in scheduler is enough if</h3>
        <ul>
          <li>You only post on Threads.</li>
          <li>You schedule a few posts at a time and are happy managing them from drafts.</li>
        </ul>
        <h3>A scheduling tool is worth it if</h3>
        <ul>
          <li>You post on more than one network, such as Instagram, Bluesky or Mastodon.</li>
          <li>You want to see a week or month of posts on one calendar.</li>
          <li>You batch a lot of content, or want AI help with drafts.</li>
          <li>You want to look at which posts performed best afterwards.</li>
        </ul>

        <h2>When to schedule your posts</h2>
        <p>
          Scheduling only helps if the time is right. In Buffer&apos;s analysis of 2.5 million Threads posts, weekday
          mornings did best, with Thursday at 9 a.m. the strongest single slot. We break down the data in{' '}
          <Link to="/blog/best-times-to-post-on-threads">Best Time to Post on Threads in 2026</Link>.
        </p>

        <h2>Tips for scheduling without going on autopilot</h2>
        <ul>
          <li><strong>Batch once a week:</strong> write several posts in one sitting, then spread them across the week.</li>
          <li><strong>Be around after a post goes live:</strong> replies in the first hour are worth answering quickly.</li>
          <li><strong>Mix in unscheduled posts:</strong> react to news and conversations as they happen.</li>
          <li><strong>Review the queue before big events:</strong> a cheerful post scheduled for the wrong moment can look tone-deaf.</li>
          <li><strong>Keep hashtags light:</strong> Threads uses one topic tag per post. See <Link to="/blog/hashtags-on-threads">how hashtags work on Threads</Link>.</li>
        </ul>

        <h2>Frequently asked questions</h2>
        {FAQS.map(({ question, answer }) => (
          <React.Fragment key={question}>
            <h3>{question}</h3>
            <p>{answer}</p>
          </React.Fragment>
        ))}

        <h2>The bottom line</h2>
        <p>
          Start with the built-in scheduler. It is free and takes a minute to learn. When you want a calendar, more
          than one network, or help drafting, move to a scheduling tool.
        </p>

        <h3>Sources</h3>
        <ul className="ar-small ar-muted">
          <li>
            <a href="https://www.macrumors.com/2025/01/24/threads-now-lets-you-schedule-posts/" target="_blank" rel="noopener noreferrer">
              MacRumors: Threads Now Lets You Schedule Posts Up to 75 Days in Advance (January 24, 2025)
            </a>
          </li>
          <li>
            <a href="https://buffer.com/resources/the-best-time-to-post-on-threads/" target="_blank" rel="noopener noreferrer">
              Buffer: The Best Time to Post on Threads in 2026 (February 4, 2026)
            </a>
          </li>
        </ul>
      </ArticleLayout>
    </>
  );
};

export default ScheduleThreadsPostsArticle;
