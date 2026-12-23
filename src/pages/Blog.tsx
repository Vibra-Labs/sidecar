import React from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { PublicPage, SignupCta } from '../components/ArticleLayout';
import { isPublished } from '../utils/publishDate';

const blogPosts: { id: string; title: string; excerpt: string; date: string; readTime: string; category: string; slug: string; publishDate?: string }[] = [
  {
    id: 'post-to-threads-bluesky-mastodon',
    title: 'How to Post to Threads, Bluesky and Mastodon at Once',
    excerpt: 'Each network has different limits, image rules and hashtag habits. Here is how to write once and publish to all three.',
    date: 'November 8, 2026',
    readTime: '6 min read',
    category: 'Social Media Strategy',
    slug: '/blog/post-to-threads-bluesky-mastodon',
    publishDate: '2026-11-08',
  },
  {
    id: 'how-to-schedule-threads-posts',
    title: 'How to Schedule Threads Posts: Built-In Scheduler and Tools',
    excerpt: 'Two ways to schedule Threads posts, step by step, and how to choose between the built-in scheduler and a tool.',
    date: 'November 1, 2026',
    readTime: '6 min read',
    category: 'Threads Strategy',
    slug: '/blog/how-to-schedule-threads-posts',
    publishDate: '2026-11-01',
  },
  {
    id: 'best-times-to-post-on-threads',
    title: 'Best Time to Post on Threads in 2026: What the Data Says',
    excerpt: 'The best days and times to post on Threads, based on Buffer\'s analysis of 2.5 million posts, and how to find your own.',
    date: 'October 24, 2026',
    readTime: '6 min read',
    category: 'Threads Strategy',
    slug: '/blog/best-times-to-post-on-threads',
  },
  {
    id: 'best-times-to-post-instagram',
    title: 'Best Times to Post on Instagram in 2026: Complete Guide',
    excerpt: 'What published industry studies say about when to post on Instagram, and how to find the best times for your own audience.',
    date: 'January 14, 2026',
    readTime: '8 min read',
    category: 'Instagram',
    slug: '/blog/best-times-to-post-instagram',
  },
  {
    id: 'social-media-2026',
    title: 'The Social Media Landscape in 2026: What Actually Matters',
    excerpt: 'Our early-2026 take on where the platforms stand and what creators and brands should focus on.',
    date: 'January 8, 2026',
    readTime: '7 min read',
    category: '2026 Trends',
    slug: '/blog/social-media-2026',
  },
  {
    id: 'hashtags-on-threads',
    title: 'Are Hashtags Still a Thing on Threads?',
    excerpt: 'How hashtags (topic tags) work on Threads, and what actually drives engagement there.',
    date: 'November 5, 2025',
    readTime: '6 min read',
    category: 'Threads Strategy',
    slug: '/blog/hashtags-on-threads',
  },
  {
    id: 'social-media-tips',
    title: 'Social Media Marketing Tips: What Actually Works in 2025',
    excerpt: 'Data-backed strategies to boost engagement, grow your audience, and make your content stand out without looking like AI.',
    date: 'October 15, 2025',
    readTime: '10 min read',
    category: 'Marketing Tips',
    slug: '/social-media-tips',
  },
];

const Blog = (): JSX.Element => {
  return (
    <>
      {/* SEO Metadata */}
      <Helmet>
        <title>Sidecar Blog: Social Media Marketing Tips & Threads Strategy | Sidecar</title>
        <meta
          name="description"
          content="Learn proven social media marketing strategies, Threads tips, and content creation best practices from the Sidecar team."
        />
        <meta
          name="keywords"
          content="social media blog, threads tips, marketing strategy, content creation, social media automation, threads marketing"
        />

        {/* Canonical URL */}
        <link rel="canonical" href="https://sidecar.bz/blog" />

        {/* Open Graph */}
        <meta property="og:type" content="website" />
        <meta property="og:title" content="Sidecar Blog: Social Media Marketing Tips & Threads Strategy" />
        <meta property="og:description" content="Learn proven social media marketing strategies, Threads tips, and content creation best practices." />
        <meta property="og:url" content="https://sidecar.bz/blog" />
        <meta property="og:site_name" content="Sidecar" />
      </Helmet>

      <PublicPage>
        <div className="ar-index">
          <header className="ar-index-head">
            <h1 className="ar-h1">Sidecar Blog</h1>
            <p className="ar-lede">
              Social media marketing tips, Threads strategy, and content creation insights
            </p>
          </header>

          <section aria-labelledby="blog-all-title">
            <h2 id="blog-all-title" className="sc-sr-only">All Articles</h2>
            <ul className="ar-cards">
              {blogPosts.filter((post) => isPublished(post.publishDate)).map((post) => (
                <li key={post.id}>
                  <Link to={post.slug} className="ar-card">
                    <span className="sc-badge sc-badge-accent sc-badge-plain">{post.category}</span>
                    <h3 className="ar-card-title">{post.title}</h3>
                    <p className="ar-card-text">{post.excerpt}</p>
                    <p className="ar-card-meta">
                      {post.date} · {post.readTime}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <SignupCta title="Put these tips into practice" />
        </div>
      </PublicPage>
    </>
  );
};

export default Blog;
