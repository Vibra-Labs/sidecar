import React from 'react';
import { Helmet } from 'react-helmet-async';
import ArticleLayout from '../components/ArticleLayout';

const HashtagsThreadsArticle = (): JSX.Element => {
  return (
    <>
      {/* SEO Metadata */}
      <Helmet>
        <title>Are Hashtags Still a Thing on Threads? Data-Backed Analysis | Sidecar</title>
        <meta
          name="description"
          content="Do hashtags work on Threads? Learn how topic tags work, what actually drives engagement, and whether you should still use hashtags."
        />
        <meta
          name="keywords"
          content="threads hashtags, threads marketing, threads engagement, threads algorithm, social media strategy, threads tips, hashtag strategy, threads vs instagram"
        />

        {/* Canonical URL */}
        <link rel="canonical" href="https://sidecar.bz/blog/hashtags-on-threads" />

        {/* Open Graph / Facebook */}
        <meta property="og:type" content="article" />
        <meta property="og:title" content="Are Hashtags Still a Thing on Threads? Here's What the Data Says" />
        <meta property="og:description" content="Data-backed analysis of hashtag performance on Threads in 2025." />
        <meta property="og:url" content="https://sidecar.bz/blog/hashtags-on-threads" />
        <meta property="og:site_name" content="Sidecar" />

        {/* Twitter */}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content="Are Hashtags Still a Thing on Threads?" />
        <meta name="twitter:description" content="Data-backed analysis of hashtag performance on Threads." />

        {/* Article metadata */}
        <meta property="article:published_time" content="2025-01-15" />
        <meta property="article:author" content="Sidecar Team" />
        <meta property="article:section" content="Threads Marketing" />
        <meta property="article:tag" content="Threads" />
        <meta property="article:tag" content="Hashtags" />
        <meta property="article:tag" content="Social Media Strategy" />

        {/* Structured Data - Article Schema */}
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            "headline": "Are Hashtags Still a Thing on Threads? Here's What the Data Says",
            "description": "Do hashtags work on Threads? Learn how topic tags work, what actually drives engagement, and whether you should still use hashtags.",
            "image": "https://sidecar.bz/og-image.png",
            "author": {
              "@type": "Organization",
              "name": "Sidecar Team",
              "url": "https://sidecar.bz"
            },
            "publisher": {
              "@type": "Organization",
              "name": "Sidecar",
              "logo": {
                "@type": "ImageObject",
                "url": "https://sidecar.bz/logo512.png"
              }
            },
            "datePublished": "2025-01-15",
            "dateModified": "2025-01-15",
            "mainEntityOfPage": {
              "@type": "WebPage",
              "@id": "https://sidecar.bz/blog/hashtags-on-threads"
            },
            "keywords": ["threads hashtags", "threads marketing", "threads engagement", "threads algorithm", "social media strategy"],
            "articleSection": "Threads Marketing",
            "wordCount": 1500
          })}
        </script>
      </Helmet>

      <ArticleLayout
        back={{ to: '/blog', label: 'Back to Blog' }}
        title="Are Hashtags Still a Thing on Threads?"
        lede="Threads launched without hashtags and later added topic tags. Here's how discovery works there and whether tags are worth your time."
        meta="Last updated: November 2025 • 6 min read"
        ctaTitle="Plan your Threads posts in one place"
      >
        {/* Introduction */}
        <p>
          When Threads launched, one of the biggest surprises was what it didn't have: hashtags. No #MondayMotivation, no #TravelGoals — just pure conversation. And even now, as the platform evolves, creators and brands still ask: <strong>"Do hashtags even matter anymore?"</strong>
        </p>

        {/* Section 1: The Old Era */}
        <h2>The Old Era of Hashtags</h2>
        <p>
          Once upon a time, hashtags were the magic glue of social media. They made your post discoverable, grouped topics together, and helped people jump into trends. On Instagram and Twitter (now X), using the right tags could make a real difference in reach.
        </p>
        <p>
          But Threads flipped the script. The platform is built around discovery through <strong>conversations</strong>, not tags. Meta's goal? Keep discussions more authentic, less spammy.
        </p>

        {/* Section 2: The Algorithm */}
        <h2>The Threads Discovery Algorithm (Without the #)</h2>
        <p>
          Threads relies heavily on <strong>semantic relevance</strong>. That's a fancy way of saying it understands your content's meaning — not just the words you use.
        </p>
        <div className="ar-callout">
          <p>
            <strong>Example:</strong> Instead of needing #travel, the algorithm recognizes that your post about "just booked a flight to Kyoto" belongs in the travel space.
          </p>
        </div>
        <p>
          Posts are grouped by topics and context, not hashtags. So when you review your results, look at <em>what you said</em> — the theme, tone, and hook — not just which tags you used.
        </p>

        {/* Section 3: What tends to work */}
        <h2>What Tends to Work</h2>
        <div className="ar-callout">
          <h3>Hashtags are a small lever</h3>
          <p>
            Threads ranks posts mainly on content and engagement. A tag can place a post in a topic, but it won't rescue a post nobody wants to reply to.
          </p>
          <h3>Tone matters more than tags</h3>
          <p>
            Witty, opinionated, or relatable posts tend to start more conversations than tagged promotional ones.
          </p>
          <h3>Conversation hooks drive replies</h3>
          <p>
            Questions, hot takes, and storytelling invite replies — keyword stuffing doesn't.
          </p>
        </div>
        <p>
          <strong>Bottom line:</strong> people scroll for personality, not #keywords.
        </p>

        {/* Section 4: Should You Stop? */}
        <h2>So... Should You Stop Using Hashtags?</h2>
        <p>
          You don't need them, but using a few sparingly won't hurt. Think of hashtags on Threads as <strong>seasoning</strong> — not the main course.
        </p>
        <div className="ar-callout">
          <h3>Use them if:</h3>
          <ul>
            <li>You're joining a trending topic (#WWDC, #MetaConnect)</li>
            <li>You're cross-posting content from Instagram or X and want brand consistency</li>
          </ul>
        </div>
        <div className="ar-callout">
          <h3>Skip them if:</h3>
          <ul>
            <li>You're forcing them into casual posts</li>
            <li>You're hoping they'll boost visibility on their own</li>
          </ul>
        </div>

        {/* Section 5: The Future */}
        <h2>The Future: Topics Over Tags</h2>
        <p>
          Threads is leaning into <strong>topics</strong> — hashtag-like categories that group conversations. Pick one relevant topic per post and spend the rest of your effort on the post itself.
        </p>
        <p>
          At the end of the day, it's not about the #. It's about the conversation.
        </p>
      </ArticleLayout>
    </>
  );
};

export default HashtagsThreadsArticle;
