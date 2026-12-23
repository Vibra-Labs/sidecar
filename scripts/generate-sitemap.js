#!/usr/bin/env node
/**
 * Sitemap Generator for Sidecar
 *
 * Automatically generates sitemap.xml with all public pages.
 * Run this script whenever you add new blog posts or pages.
 *
 * Usage: node scripts/generate-sitemap.js
 */

const fs = require('fs');
const path = require('path');

const DOMAIN = 'https://sidecar.bz';
const OUTPUT_PATH = path.join(__dirname, '../public/sitemap.xml');

// Public pages shared with the react-snap prerender list (see package.json)
const pages = require('./public-pages');

function generateSitemap() {
  let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
`;

  const livePages = pages.filter(page => !page.publishDate || new Date(page.publishDate) <= new Date());

  livePages.forEach(page => {
    xml += `
  <url>
    <loc>${DOMAIN}${page.url}</loc>
    <lastmod>${page.lastmod}</lastmod>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>`;

    if (page.hreflang) {
      xml += `
    <xhtml:link rel="alternate" hreflang="en" href="${DOMAIN}${page.url}"/>
    <xhtml:link rel="alternate" hreflang="es" href="${DOMAIN}${page.url}?lang=es"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${DOMAIN}${page.url}"/>`;
    }

    xml += `
  </url>`;
  });

  xml += `

  <!-- Note: Authenticated pages (/app/*) are intentionally excluded from sitemap -->
  <!-- They require login and should not be indexed by search engines -->

</urlset>
`;

  fs.writeFileSync(OUTPUT_PATH, xml, 'utf8');
  console.log(`✅ Sitemap generated successfully at ${OUTPUT_PATH}`);
  console.log(`📊 Total URLs: ${livePages.length}`);
  console.log('\n📝 To add new pages: edit scripts/public-pages.js and the reactSnap.include list in package.json.\n');
}

// Run the generator
generateSitemap();
