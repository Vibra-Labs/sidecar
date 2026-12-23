import React from 'react';
import { Navigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import ArticleLayout from '../components/ArticleLayout';
import { isPublished } from '../utils/publishDate';

const PUBLISH_DATE = '2026-11-08';
const URL = 'https://sidecar.bz/blog/post-to-threads-bluesky-mastodon';
const TITLE = 'How to Post to Threads, Bluesky and Mastodon at Once';
const DESCRIPTION =
  'Threads, Bluesky and Mastodon each have different post limits, image rules and hashtag habits. Here is how to write once and publish to all three without copy-paste mistakes.';

const FAQS: { question: string; answer: string }[] = [
  {
    question: 'Can I post to Threads, Bluesky and Mastodon at the same time?',
    answer:
      'Yes. A scheduling tool that supports all three lets you write one post, choose the accounts, and publish to each. The catch is that each network has different limits, so the same text may need small changes for each one.',
  },
  {
    question: 'What is the character limit on Threads, Bluesky and Mastodon?',
    answer:
      'Threads allows 500 characters, Bluesky allows 300, and Mastodon allows 500 by default. Mastodon instances can set their own limit, so check yours.',
  },
  {
    question: 'Should I post the exact same text everywhere?',
    answer:
      'Not always. If the text fits the shortest limit (Bluesky, at 300 characters), it can go everywhere as written. Longer posts usually need a shorter version for Bluesky, and hashtags work differently on each network.',
  },
  {
    question: 'How many images can I attach?',
    answer:
      'Threads allows up to 10 images in a post. Bluesky and Mastodon allow 4. Bluesky also limits each image to about 1 MB, so large photos need compressing first.',
  },
  {
    question: 'Do links count toward the character limit?',
    answer:
      'On Mastodon, every link counts as 23 characters no matter how long it is. Count a long link as its full length on the other networks to stay safe.',
  },
];

const PostToThreadsBlueskyMastodonArticle = (): JSX.Element => {
  if (!isPublished(PUBLISH_DATE)) {
    return <Navigate to="/blog" replace />;
  }

  return (
    <>
      {/* SEO Metadata */}
      <Helmet>
        <title>Post to Threads, Bluesky and Mastodon at Once | Sidecar</title>
        <meta name="description" content={DESCRIPTION} />
        <meta
          name="keywords"
          content="post to Threads and Bluesky, cross-post Threads Bluesky Mastodon, schedule posts Bluesky Mastodon, Threads vs Bluesky vs Mastodon, social media scheduler, Bluesky character limit, Mastodon character limit"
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
        <meta property="article:section" content="Social Media Strategy" />
        <meta property="article:tag" content="Threads" />
        <meta property="article:tag" content="Bluesky" />
        <meta property="article:tag" content="Mastodon" />
        <meta property="article:tag" content="Cross-posting" />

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
            keywords: ['post to Threads and Bluesky', 'cross-post Mastodon', 'Bluesky character limit'],
            articleSection: 'Social Media Strategy',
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
        title="How to Post to Threads, Bluesky and Mastodon at Once"
        lede="Three networks, three sets of limits. Here is what changes from one to the next, and a simple way to write once and publish everywhere."
        meta="Published November 8, 2026 • 6 min read"
        ctaTitle="Write once, publish to every network"
      >
        <p>
          Threads, Bluesky and Mastodon are three text-first networks that many people use as alternatives to X. Many
          people keep an account on all three, because each has its own audience and its own feed. Posting
          to all three by hand means pasting the same text three times and hoping it fits.
        </p>
        <p>
          It often does not. This guide covers the differences that trip people up, and a routine that keeps one post
          working on every network.
        </p>

        <h2>The limits that break a copy-paste</h2>
        <div className="ar-table">
          <table>
            <thead>
              <tr>
                <th>&nbsp;</th>
                <th>Threads</th>
                <th>Bluesky</th>
                <th>Mastodon</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Characters per post</td>
                <td>500</td>
                <td><strong>300</strong></td>
                <td>500 by default (varies by instance)</td>
              </tr>
              <tr>
                <td>Images per post</td>
                <td>Up to 10</td>
                <td>4</td>
                <td>4</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Bluesky also limits each image to about 1 MB. Platforms change their limits from time to time, so check each network&apos;s current rules before you rely
          on these numbers. The pattern holds, though: Bluesky is the tightest, so it sets the limit for any post you
          want to send everywhere unchanged.
        </p>

        <h2>Hashtags work differently on each network</h2>
        <ul>
          <li>
            <strong>Threads</strong> uses topic tags, and one tag per post is the norm. We cover how they work in{' '}
            <Link to="/blog/hashtags-on-threads">Are Hashtags Still a Thing on Threads?</Link>
          </li>
          <li>
            <strong>Bluesky</strong> hashtags are clickable and can help people find a post, but they are not
            essential.
          </li>
          <li>
            <strong>Mastodon</strong> has no algorithm recommending posts, so hashtags are one of the main ways people
            discover them. Capitalize each word (#SocialMediaTips, not #socialmediatips) so screen readers can read
            them.
          </li>
        </ul>
        <p>
          That means a post with three hashtags can read fine on Mastodon and look cluttered on Threads. Keep the tags
          that matter on each network and drop the rest.
        </p>

        <h2>Links, alt text and tone</h2>
        <ul>
          <li>
            <strong>Links:</strong> on Mastodon every link counts as 23 characters however long it is. On Bluesky a
            long link uses up your 300 characters fast, so use a short one.
          </li>
          <li>
            <strong>Alt text:</strong> describe every image. Mastodon users in particular expect it, and it helps on
            all three.
          </li>
          <li>
            <strong>Tone:</strong> Threads rewards friendly, conversational posts. Bluesky and Mastodon tend toward
            more discussion and fewer promotional posts. A post that reads like an ad will land worst on the last two.
          </li>
        </ul>

        <h2>A routine for writing once</h2>
        <ul className="ar-cardlist">
          <li><strong>1. Draft to 300 characters:</strong> if it fits on Bluesky, it fits everywhere.</li>
          <li><strong>2. Add detail where there is room:</strong> for Threads and Mastodon, extend the post only if the extra words help.</li>
          <li><strong>3. Fix the tags:</strong> one topic tag for Threads, a few CamelCase tags for Mastodon, optional on Bluesky.</li>
          <li><strong>4. Check the images:</strong> no more than 4 for Bluesky and Mastodon, and under about 1 MB each for Bluesky.</li>
          <li><strong>5. Schedule it:</strong> pick the time when each audience is online instead of posting all three at once.</li>
        </ul>

        <h2>Posting to all three with Sidecar</h2>
        <p>
          Sidecar connects Threads, Bluesky and Mastodon (plus Instagram, Facebook and Telegram). You write a post
          once, choose which accounts it goes to, and can edit the text for each network before it is scheduled. It
          checks your post against each network&apos;s limits before scheduling, so a 400-character post does not fail
          on Bluesky at publish time, and it offers to compress images that are too large for Bluesky. If a scheduled
          post does fail on one network, you get a notification, and your other posts are not affected.
        </p>

        <h2>Frequently asked questions</h2>
        {FAQS.map(({ question, answer }) => (
          <React.Fragment key={question}>
            <h3>{question}</h3>
            <p>{answer}</p>
          </React.Fragment>
        ))}

        <h2>The bottom line</h2>
        <p>
          You do not need three separate workflows. Write to the shortest limit, adjust the hashtags and images for
          each network, and schedule the post for when each audience is online. For timing on Threads, see{' '}
          <Link to="/blog/best-times-to-post-on-threads">Best Time to Post on Threads in 2026</Link>, and for the
          scheduling steps, <Link to="/blog/how-to-schedule-threads-posts">How to Schedule Threads Posts</Link>.
        </p>
      </ArticleLayout>
    </>
  );
};

export default PostToThreadsBlueskyMastodonArticle;
