import { Router } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/auth';
import { FirestoreDAO } from '../dao/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { createRateLimit, ipKeyGenerator } from '../middleware/rateLimiter';
import logger from '../utils/logger';
import type { Transaction, Firestore } from 'firebase-admin/firestore';

// ==================== SECURITY CONSTANTS ====================

// Allowed fields for page updates (whitelist to prevent NoSQL injection)
const ALLOWED_PAGE_UPDATE_FIELDS = [
  'title', 'bio', 'avatarUrl', 'theme', 'socialLinks',
  'isPublished', 'slug', 'seoTitle', 'seoDescription', 'customDomain'
];

// Allowed fields for link updates
const ALLOWED_LINK_UPDATE_FIELDS = [
  'title', 'url', 'thumbnailUrl', 'isActive', 'scheduledStart', 'scheduledEnd'
];

// Field length limits to prevent DoS
const FIELD_LIMITS = {
  title: 200,
  bio: 1000,
  url: 2000,
  seoTitle: 100,
  seoDescription: 300,
  slug: 100,
  customDomain: 253,
  thumbnailUrl: 2000,
  avatarUrl: 2000,
  colorField: 100, // For theme colors
  fontFamily: 100,
};

// Valid social platforms
const VALID_SOCIAL_PLATFORMS = [
  'instagram', 'twitter', 'tiktok', 'youtube', 'facebook',
  'linkedin', 'threads', 'bluesky', 'mastodon'
];

// ==================== VALIDATION HELPERS ====================

/**
 * Validates a URL is safe (no javascript:, data:, or malformed URLs)
 */
function isValidUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  if (url.length > FIELD_LIMITS.url) return false;

  try {
    const parsed = new URL(url);
    // Only allow http and https protocols
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

/**
 * Sanitizes and validates a string field
 */
function validateStringField(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return null;
  if (value.length > maxLength) return null;
  return value;
}

/**
 * Validates theme object fields
 */
function validateTheme(theme: unknown): LinkInBioTheme | null {
  if (!theme || typeof theme !== 'object') return null;

  const t = theme as Record<string, unknown>;
  const validButtonStyles = ['rounded', 'pill', 'square'];

  // Validate each field
  const validated: LinkInBioTheme = {
    backgroundColor: validateStringField(t.backgroundColor, FIELD_LIMITS.colorField) || '#ffffff',    textColor: validateStringField(t.textColor, FIELD_LIMITS.colorField) || '#000000',
    buttonColor: validateStringField(t.buttonColor, FIELD_LIMITS.colorField) || '#7c3aed',
    buttonTextColor: validateStringField(t.buttonTextColor, FIELD_LIMITS.colorField) || '#ffffff',
    buttonStyle: validButtonStyles.includes(t.buttonStyle as string)
      ? (t.buttonStyle as 'rounded' | 'pill' | 'square')
      : 'rounded',
    fontFamily: validateStringField(t.fontFamily, FIELD_LIMITS.fontFamily) || 'Inter',
  };

  // Optional fields
  for (const key of OPTIONAL_THEME_COLORS) {
    const color = validateStringField(t[key], FIELD_LIMITS.colorField);
    if (color) validated[key] = color;
  }

  if (t.backgroundImage !== undefined) {
    const bgImage = validateStringField(t.backgroundImage, FIELD_LIMITS.url);
    if (bgImage && isValidUrl(bgImage)) {
      validated.backgroundImage = bgImage;
    }
  }

  if (t.backgroundOverlay !== undefined) {
    const overlay = Number(t.backgroundOverlay);
    if (!isNaN(overlay) && overlay >= 0 && overlay <= 1) {
      validated.backgroundOverlay = overlay;
    }
  }

  return validated;
}

/**
 * Validates social links array
 */
function validateSocialLinks(socialLinks: unknown): SocialLink[] {
  if (!Array.isArray(socialLinks)) return [];

  return socialLinks
    .filter((link): link is SocialLink => {
      if (!link || typeof link !== 'object') return false;
      const l = link as Record<string, unknown>;
      return (
        VALID_SOCIAL_PLATFORMS.includes(l.platform as string) &&
        typeof l.url === 'string' &&
        isValidUrl(l.url)
      );
    })
    .slice(0, 20); // Max 20 social links
}

/**
 * Filters update object to only allowed fields
 */
function filterAllowedFields<T extends Record<string, unknown>>(
  updates: T,
  allowedFields: string[]
): Partial<T> {
  return Object.keys(updates)
    .filter(key => allowedFields.includes(key))
    .reduce((obj, key) => {
      obj[key as keyof T] = updates[key] as T[keyof T];
      return obj;
    }, {} as Partial<T>);
}

// Types for Link in Bio feature
export interface LinkInBioPage {
  id: string;
  userId: string;
  slug: string;
  title: string;
  bio?: string;
  avatarUrl?: string;
  theme: LinkInBioTheme;
  socialLinks?: SocialLink[];
  links: LinkItem[];
  isPublished: boolean;
  customDomain?: string;
  seoTitle?: string;
  seoDescription?: string;
  analytics: PageAnalytics;
  createdAt: Date;
  updatedAt: Date;
}

export interface LinkInBioTheme {
  backgroundColor: string;
  textColor: string;
  buttonColor: string;
  buttonTextColor: string;
  buttonStyle: 'rounded' | 'pill' | 'square';
  fontFamily: string;
  mutedTextColor?: string;
  buttonBorderColor?: string;
  accentColor?: string;
  backgroundImage?: string;
  backgroundOverlay?: number;
}

const OPTIONAL_THEME_COLORS = ['mutedTextColor', 'buttonBorderColor', 'accentColor'] as const;

// Theme saved on newly created pages ("Sidecar" preset). Existing pages keep their saved theme.
export const DEFAULT_LINK_IN_BIO_THEME: LinkInBioTheme = {
  backgroundColor: '#f8f7f4',
  textColor: '#1c1917',
  mutedTextColor: '#5c5650',
  buttonColor: '#ffffff',
  buttonTextColor: '#1c1917',
  buttonBorderColor: '#e8e4de',
  accentColor: '#f97316',
  buttonStyle: 'rounded',
  fontFamily: 'system',
};

export interface SocialLink {
  platform: 'instagram' | 'twitter' | 'tiktok' | 'youtube' | 'facebook' | 'linkedin' | 'threads' | 'bluesky' | 'mastodon';
  url: string;
}

export interface LinkItem {
  id: string;
  title: string;
  url: string;
  thumbnailUrl?: string;
  isActive: boolean;
  order: number;
  scheduledStart?: Date;
  scheduledEnd?: Date;
  clicks: number;
  createdAt: Date;
}

export interface PageAnalytics {
  totalViews: number;
  totalClicks: number;
  uniqueVisitors: number;
  lastViewedAt?: Date;
}

// Note: Click tracking uses integer counters on links instead of separate documents
// This is more cost-efficient for high-traffic pages

// Rate limit for public page views (100 per minute per IP)
const publicViewRateLimit = createRateLimit({
  windowMs: 60 * 1000,
  maxRequests: 100,
  keyGenerator: ipKeyGenerator,
  message: 'Too many requests. Please try again later.'
});

// Rate limit for click tracking (50 per minute per IP)
const clickTrackingRateLimit = createRateLimit({
  windowMs: 60 * 1000,
  maxRequests: 50,
  keyGenerator: ipKeyGenerator,
  message: 'Too many requests. Please try again later.'
});

export function createLinkInBioRoutes(dao: FirestoreDAO): Router {
  const router = Router();

  // Normalize slug string
  const normalizeSlug = (baseSlug: string): string => {
    return baseSlug.toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .substring(0, FIELD_LIMITS.slug);
  };

  // Generate a unique slug with collision handling
  const generateSlug = async (baseSlug: string): Promise<string> => {
    const slug = normalizeSlug(baseSlug);

    let attempt = 0;
    let finalSlug = slug;

    while (attempt < 10) {
      const existing = await dao.getLinkInBioPublicPage(finalSlug);

      if (!existing.exists) {
        return finalSlug;
      }

      attempt++;
      finalSlug = `${slug}-${Math.random().toString(36).substring(2, 6)}`;
    }

    return `${slug}-${Date.now().toString(36)}`;
  };

  // Atomically reserve a slug using transaction
  const reserveSlugAtomic = async (
    baseSlug: string,
    userId: string,
    pageId: string
  ): Promise<string> => {
    const slug = normalizeSlug(baseSlug);
    let attempt = 0;
    let finalSlug = slug;
    let reserved = false;

    while (attempt < 10 && !reserved) {
      try {
        const currentSlug = finalSlug;
        await dao.runLinkInBioSlugTransaction(async (transaction: Transaction, db: Firestore) => {
          const slugRef = db.collection('linkInBioPublicPages').doc(currentSlug);
          const slugDoc = await transaction.get(slugRef);

          if (slugDoc.exists) {
            throw new Error('SLUG_EXISTS');
          }

          transaction.set(slugRef, {
            userId,
            pageId,
            isPublished: false,
            createdAt: FieldValue.serverTimestamp(),
          });
        });
        reserved = true;
      } catch (error: unknown) {
        if (error instanceof Error && error.message === 'SLUG_EXISTS') {
          attempt++;
          finalSlug = `${slug}-${Math.random().toString(36).substring(2, 6)}`;
        } else {
          throw error;
        }
      }
    }

    if (!reserved) {
      // Fallback with timestamp (virtually guaranteed unique)
      finalSlug = `${slug}-${Date.now().toString(36)}`;
      await dao.setLinkInBioPublicPage(finalSlug, {
        userId,
        pageId,
        isPublished: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    return finalSlug;
  };

  // GET /link-in-bio/pages - Get user's Link in Bio pages
  router.get('/pages', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;

      const pagesData = await dao.getUserLinkInBioPagesOrdered(userId);

      const pages = pagesData.map(data => {
        return {
          ...data,
          createdAt: data.createdAt?.toDate?.()?.toISOString() || new Date().toISOString(),
          updatedAt: data.updatedAt?.toDate?.()?.toISOString() || new Date().toISOString(),
        };
      });

      res.json({ pages });
    } catch (error) {
      logger.error('Get Link in Bio pages error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch pages' });
    }
  });

  // GET /link-in-bio/pages/:pageId - Get a specific page
  router.get('/pages/:pageId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      const { exists, data } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !data) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      res.json({
        page: {
          id: pageId,
          ...data,
          createdAt: data?.createdAt?.toDate?.()?.toISOString() || new Date().toISOString(),
          updatedAt: data?.updatedAt?.toDate?.()?.toISOString() || new Date().toISOString(),
        }
      });
    } catch (error) {
      logger.error('Get Link in Bio page error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch page' });
    }
  });

  // POST /link-in-bio/pages - Create a new page
  router.post('/pages', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { title, slug: requestedSlug, bio, avatarUrl, theme, socialLinks } = req.body;

      if (!title) {
        res.status(400).json({ code: 'MISSING_TITLE', message: 'Title is required' });
        return;
      }

      // Check page limit (free: 1, premium: 5)
      const isPremium = await dao.isPremiumUser(userId);
      const pageLimit = isPremium ? 5 : 1;

      const existingPagesCount = await dao.countUserLinkInBioPages(userId);

      if (existingPagesCount >= pageLimit) {
        res.status(403).json({
          code: 'PAGE_LIMIT_REACHED',
          message: isPremium
            ? `You've reached the maximum of ${pageLimit} Link in Bio pages.`
            : 'Upgrade to Premium to create more Link in Bio pages.',
          limit: pageLimit,
          current: existingPagesCount,
        });
        return;
      }

      // Validate and prepare theme
      const validatedTheme = theme ? validateTheme(theme) : { ...DEFAULT_LINK_IN_BIO_THEME };
      if (!validatedTheme) {
        res.status(400).json({ code: 'INVALID_THEME', message: 'Invalid theme configuration' });
        return;
      }

      // Validate social links if provided
      const validatedSocialLinks = socialLinks ? validateSocialLinks(socialLinks) : [];

      // Generate page ID first
      const pageId = dao.generateLinkInBioPageId(userId);

      // ATOMIC slug reservation to prevent race conditions
      const baseSlug = requestedSlug || title.toLowerCase().replace(/\s+/g, '-');
      const slug = await reserveSlugAtomic(baseSlug, userId, pageId);

      const newPage: Omit<LinkInBioPage, 'id'> = {
        userId,
        slug,
        title,
        bio: bio || '',
        avatarUrl: avatarUrl || '',
        theme: validatedTheme,
        socialLinks: validatedSocialLinks,
        links: [],
        isPublished: false,
        analytics: {
          totalViews: 0,
          totalClicks: 0,
          uniqueVisitors: 0,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Save to user's collection
      await dao.createLinkInBioPage(userId, pageId, newPage);

      // Note: Slug already reserved atomically by reserveSlugAtomic

      res.status(201).json({
        message: 'Page created successfully',
        page: { id: pageId, ...newPage },
        slug,
      });
    } catch (error) {
      logger.error('Create Link in Bio page error:', error);
      res.status(500).json({ code: 'CREATE_FAILED', message: 'Failed to create page' });
    }
  });

  // PATCH /link-in-bio/pages/:pageId - Update a page
  router.patch('/pages/:pageId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      // SECURITY: Filter to only allowed fields (prevents NoSQL injection)
      const rawUpdates = filterAllowedFields(req.body, ALLOWED_PAGE_UPDATE_FIELDS);

      // Validate individual fields
      const validatedUpdates: Record<string, unknown> = {};

      // Validate string fields with length limits
      if (rawUpdates.title !== undefined) {
        const title = validateStringField(rawUpdates.title, FIELD_LIMITS.title);
        if (!title) {
          res.status(400).json({ code: 'INVALID_TITLE', message: 'Title must be a string under 200 characters' });
          return;
        }
        validatedUpdates.title = title;
      }

      if (rawUpdates.bio !== undefined) {
        const bio = validateStringField(rawUpdates.bio, FIELD_LIMITS.bio);
        if (bio === null && rawUpdates.bio !== '') {
          res.status(400).json({ code: 'INVALID_BIO', message: 'Bio must be a string under 1000 characters' });
          return;
        }
        validatedUpdates.bio = bio || '';
      }

      if (rawUpdates.avatarUrl !== undefined) {
        if (rawUpdates.avatarUrl === '') {
          validatedUpdates.avatarUrl = '';
        } else if (!isValidUrl(rawUpdates.avatarUrl as string)) {
          res.status(400).json({ code: 'INVALID_AVATAR_URL', message: 'Avatar URL must be a valid http/https URL' });
          return;
        } else {
          validatedUpdates.avatarUrl = rawUpdates.avatarUrl;
        }
      }

      if (rawUpdates.seoTitle !== undefined) {
        const seoTitle = validateStringField(rawUpdates.seoTitle, FIELD_LIMITS.seoTitle);
        validatedUpdates.seoTitle = seoTitle || '';
      }

      if (rawUpdates.seoDescription !== undefined) {
        const seoDescription = validateStringField(rawUpdates.seoDescription, FIELD_LIMITS.seoDescription);
        validatedUpdates.seoDescription = seoDescription || '';
      }

      // Validate theme
      if (rawUpdates.theme !== undefined) {
        const theme = validateTheme(rawUpdates.theme);
        if (!theme) {
          res.status(400).json({ code: 'INVALID_THEME', message: 'Invalid theme configuration' });
          return;
        }
        validatedUpdates.theme = theme;
      }

      // Validate social links
      if (rawUpdates.socialLinks !== undefined) {
        validatedUpdates.socialLinks = validateSocialLinks(rawUpdates.socialLinks);
      }

      // Validate isPublished
      if (rawUpdates.isPublished !== undefined) {
        if (typeof rawUpdates.isPublished !== 'boolean') {
          res.status(400).json({ code: 'INVALID_PUBLISHED', message: 'isPublished must be a boolean' });
          return;
        }
        validatedUpdates.isPublished = rawUpdates.isPublished;
      }

      // Validate slug
      if (rawUpdates.slug !== undefined) {
        const slug = validateStringField(rawUpdates.slug, FIELD_LIMITS.slug);
        if (!slug) {
          res.status(400).json({ code: 'INVALID_SLUG', message: 'Slug must be a string under 100 characters' });
          return;
        }
        validatedUpdates.slug = slug;
      }

      const { exists, data: currentData } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !currentData) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Handle slug change with ATOMIC transaction to prevent race conditions
      if (validatedUpdates.slug && validatedUpdates.slug !== currentData.slug) {
        const newSlug = await generateSlug(validatedUpdates.slug as string);

        // Use transaction to atomically update slug references
        try {
          await dao.runLinkInBioSlugTransaction(async (transaction: Transaction, db: Firestore) => {
            const oldSlugRef = db.collection('linkInBioPublicPages').doc(currentData.slug);
            const newSlugRef = db.collection('linkInBioPublicPages').doc(newSlug);

            // Check if new slug is taken (within transaction for consistency)
            const newSlugDoc = await transaction.get(newSlugRef);
            if (newSlugDoc.exists) {
              throw new Error('SLUG_TAKEN');
            }

            // Delete old and create new atomically
            transaction.delete(oldSlugRef);
            transaction.set(newSlugRef, {
              userId,
              pageId,
              isPublished: currentData.isPublished,
              createdAt: FieldValue.serverTimestamp(),
            });
          });
        } catch (txError: unknown) {
          if (txError instanceof Error && txError.message === 'SLUG_TAKEN') {
            res.status(409).json({ code: 'SLUG_TAKEN', message: 'This URL is already taken' });
            return;
          }
          throw txError;
        }

        validatedUpdates.slug = newSlug;
      }

      // Handle publishing/unpublishing
      if (validatedUpdates.isPublished !== undefined && validatedUpdates.isPublished !== currentData.isPublished) {
        await dao.updateLinkInBioPublicPage(
          (validatedUpdates.slug as string) || currentData.slug,
          { isPublished: validatedUpdates.isPublished }
        );
      }

      const updateData = {
        ...validatedUpdates,
        updatedAt: new Date(),
      };

      await dao.updateLinkInBioPage(userId, pageId, updateData);

      res.json({
        message: 'Page updated successfully',
        page: { id: pageId, ...currentData, ...updateData },
      });
    } catch (error) {
      logger.error('Update Link in Bio page error:', error);
      res.status(500).json({ code: 'UPDATE_FAILED', message: 'Failed to update page' });
    }
  });

  // DELETE /link-in-bio/pages/:pageId - Delete a page
  router.delete('/pages/:pageId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;

      const { exists, data } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !data) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Delete public page reference
      await dao.deleteLinkInBioPublicPage(data.slug);

      // Delete the page
      await dao.deleteLinkInBioPage(userId, pageId);

      res.json({ message: 'Page deleted successfully' });
    } catch (error) {
      logger.error('Delete Link in Bio page error:', error);
      res.status(500).json({ code: 'DELETE_FAILED', message: 'Failed to delete page' });
    }
  });

  // POST /link-in-bio/pages/:pageId/links - Add a link to a page
  router.post('/pages/:pageId/links', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;
      const { title, url, thumbnailUrl, isActive = true, scheduledStart, scheduledEnd } = req.body;

      // Validate required fields
      if (!title || !url) {
        res.status(400).json({ code: 'MISSING_FIELDS', message: 'Title and URL are required' });
        return;
      }

      // SECURITY: Validate title length
      const validatedTitle = validateStringField(title, FIELD_LIMITS.title);
      if (!validatedTitle) {
        res.status(400).json({ code: 'INVALID_TITLE', message: 'Title must be under 200 characters' });
        return;
      }

      // SECURITY: Validate URL to prevent XSS (javascript:, data: URLs)
      if (!isValidUrl(url)) {
        res.status(400).json({ code: 'INVALID_URL', message: 'URL must be a valid http or https URL' });
        return;
      }

      // SECURITY: Validate thumbnail URL if provided
      if (thumbnailUrl && thumbnailUrl !== '' && !isValidUrl(thumbnailUrl)) {
        res.status(400).json({ code: 'INVALID_THUMBNAIL_URL', message: 'Thumbnail URL must be a valid http or https URL' });
        return;
      }

      const { exists, data } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !data) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      const links = data.links || [];

      // Check link limit (free: 5, premium: unlimited)
      const isPremium = await dao.isPremiumUser(userId);
      const linkLimit = isPremium ? 100 : 5;

      if (links.length >= linkLimit) {
        res.status(403).json({
          code: 'LINK_LIMIT_REACHED',
          message: isPremium
            ? 'Maximum 100 links per page.'
            : 'Free plan limited to 5 links. Upgrade to Premium for unlimited links.',
          limit: linkLimit,
          current: links.length,
          isPremium,
        });
        return;
      }

      // Validate scheduled dates
      let parsedScheduledStart: Date | undefined;
      let parsedScheduledEnd: Date | undefined;

      if (scheduledStart) {
        parsedScheduledStart = new Date(scheduledStart);
        if (isNaN(parsedScheduledStart.getTime())) {
          res.status(400).json({ code: 'INVALID_DATE', message: 'Invalid scheduledStart date format' });
          return;
        }
      }

      if (scheduledEnd) {
        parsedScheduledEnd = new Date(scheduledEnd);
        if (isNaN(parsedScheduledEnd.getTime())) {
          res.status(400).json({ code: 'INVALID_DATE', message: 'Invalid scheduledEnd date format' });
          return;
        }
      }

      const newLink: LinkItem = {
        id: `link_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
        title: validatedTitle,
        url,
        thumbnailUrl: thumbnailUrl || '',
        isActive: Boolean(isActive),
        order: links.length,
        clicks: 0,
        createdAt: new Date(),
      };

      // Only add scheduled dates if they are defined (Firestore doesn't allow undefined)
      if (parsedScheduledStart) {
        newLink.scheduledStart = parsedScheduledStart;
      }
      if (parsedScheduledEnd) {
        newLink.scheduledEnd = parsedScheduledEnd;
      }

      links.push(newLink);

      await dao.updateLinkInBioPage(userId, pageId, {
        links,
        updatedAt: new Date(),
      });

      res.status(201).json({
        message: 'Link added successfully',
        link: newLink,
      });
    } catch (error) {
      logger.error('Add link error:', error);
      res.status(500).json({ code: 'ADD_FAILED', message: 'Failed to add link' });
    }
  });

  // PATCH /link-in-bio/pages/:pageId/links/:linkId - Update a link
  router.patch('/pages/:pageId/links/:linkId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId, linkId } = req.params;

      // SECURITY: Filter to only allowed fields (prevents field injection)
      const rawUpdates = filterAllowedFields(req.body, ALLOWED_LINK_UPDATE_FIELDS);

      // Validate each field
      const validatedUpdates: Partial<LinkItem> = {};

      if (rawUpdates.title !== undefined) {
        const title = validateStringField(rawUpdates.title, FIELD_LIMITS.title);
        if (!title) {
          res.status(400).json({ code: 'INVALID_TITLE', message: 'Title must be under 200 characters' });
          return;
        }
        validatedUpdates.title = title;
      }

      if (rawUpdates.url !== undefined) {
        if (!isValidUrl(rawUpdates.url as string)) {
          res.status(400).json({ code: 'INVALID_URL', message: 'URL must be a valid http or https URL' });
          return;
        }
        validatedUpdates.url = rawUpdates.url as string;
      }

      if (rawUpdates.thumbnailUrl !== undefined) {
        if (rawUpdates.thumbnailUrl === '') {
          validatedUpdates.thumbnailUrl = '';
        } else if (!isValidUrl(rawUpdates.thumbnailUrl as string)) {
          res.status(400).json({ code: 'INVALID_THUMBNAIL_URL', message: 'Thumbnail URL must be a valid http or https URL' });
          return;
        } else {
          validatedUpdates.thumbnailUrl = rawUpdates.thumbnailUrl as string;
        }
      }

      if (rawUpdates.isActive !== undefined) {
        validatedUpdates.isActive = Boolean(rawUpdates.isActive);
      }

      if (rawUpdates.scheduledStart !== undefined) {
        if (rawUpdates.scheduledStart === null) {
          validatedUpdates.scheduledStart = undefined;
        } else {
          const date = new Date(rawUpdates.scheduledStart as string);
          if (isNaN(date.getTime())) {
            res.status(400).json({ code: 'INVALID_DATE', message: 'Invalid scheduledStart date format' });
            return;
          }
          validatedUpdates.scheduledStart = date;
        }
      }

      if (rawUpdates.scheduledEnd !== undefined) {
        if (rawUpdates.scheduledEnd === null) {
          validatedUpdates.scheduledEnd = undefined;
        } else {
          const date = new Date(rawUpdates.scheduledEnd as string);
          if (isNaN(date.getTime())) {
            res.status(400).json({ code: 'INVALID_DATE', message: 'Invalid scheduledEnd date format' });
            return;
          }
          validatedUpdates.scheduledEnd = date;
        }
      }

      const { exists, data } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !data) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      const links = data.links || [];
      const linkIndex = links.findIndex((l: LinkItem) => l.id === linkId);

      if (linkIndex === -1) {
        res.status(404).json({ code: 'LINK_NOT_FOUND', message: 'Link not found' });
        return;
      }

      // Only apply validated fields
      links[linkIndex] = {
        ...links[linkIndex],
        ...validatedUpdates,
      };

      await dao.updateLinkInBioPage(userId, pageId, {
        links,
        updatedAt: new Date(),
      });

      res.json({
        message: 'Link updated successfully',
        link: links[linkIndex],
      });
    } catch (error) {
      logger.error('Update link error:', error);
      res.status(500).json({ code: 'UPDATE_FAILED', message: 'Failed to update link' });
    }
  });

  // DELETE /link-in-bio/pages/:pageId/links/:linkId - Delete a link
  router.delete('/pages/:pageId/links/:linkId', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId, linkId } = req.params;

      const { exists, data } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !data) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      const links = (data.links || []).filter((l: LinkItem) => l.id !== linkId);

      // Reorder remaining links
      links.forEach((link: LinkItem, index: number) => {
        link.order = index;
      });

      await dao.updateLinkInBioPage(userId, pageId, {
        links,
        updatedAt: new Date(),
      });

      res.json({ message: 'Link deleted successfully' });
    } catch (error) {
      logger.error('Delete link error:', error);
      res.status(500).json({ code: 'DELETE_FAILED', message: 'Failed to delete link' });
    }
  });

  // POST /link-in-bio/pages/:pageId/reorder - Reorder links
  router.post('/pages/:pageId/reorder', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;
      const { linkIds } = req.body;

      if (!linkIds || !Array.isArray(linkIds)) {
        res.status(400).json({ code: 'MISSING_LINK_IDS', message: 'linkIds array is required' });
        return;
      }

      // SECURITY: Validate linkIds are all strings
      if (!linkIds.every(id => typeof id === 'string' && id.length < 100)) {
        res.status(400).json({ code: 'INVALID_LINK_IDS', message: 'All linkIds must be valid strings' });
        return;
      }

      const { exists, data } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !data) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      const links: LinkItem[] = data.links || [];

      // Create a map of links by ID
      const linkMap = new Map<string, LinkItem>(links.map((l: LinkItem) => [l.id, l]));

      // SECURITY: Validate all provided IDs exist in the page and match count
      if (linkIds.length !== links.length) {
        res.status(400).json({
          code: 'INVALID_LINK_IDS',
          message: 'linkIds array must contain exactly all existing link IDs'
        });
        return;
      }

      const allIdsExist = linkIds.every((id: string) => linkMap.has(id));
      if (!allIdsExist) {
        res.status(400).json({
          code: 'INVALID_LINK_IDS',
          message: 'All linkIds must belong to this page'
        });
        return;
      }

      // Reorder based on provided order
      const reorderedLinks = linkIds.map((id: string, index: number) => {
        const link = linkMap.get(id)!;
        return {
          ...link,
          order: index,
        };
      });

      await dao.updateLinkInBioPage(userId, pageId, {
        links: reorderedLinks,
        updatedAt: new Date(),
      });

      res.json({
        message: 'Links reordered successfully',
        links: reorderedLinks,
      });
    } catch (error) {
      logger.error('Reorder links error:', error);
      res.status(500).json({ code: 'REORDER_FAILED', message: 'Failed to reorder links' });
    }
  });

  // GET /link-in-bio/pages/:pageId/analytics - Get page analytics
  router.get('/pages/:pageId/analytics', requireAuth, async (req, res): Promise<void> => {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.effectiveUserId || authReq.user.uid;
      const { pageId } = req.params;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { days = '30' } = req.query;

      const { exists, data } = await dao.getLinkInBioPage(userId, pageId);

      if (!exists || !data) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Get click counts from link counters (cost-efficient - no separate documents)
      const topLinks = (data?.links || [])
        .map(link => ({
          id: link?.id || '',
          title: link?.title || '',
          url: link?.url || '',
          clicks: link?.clicks || 0,
        }))
        .sort((a, b) => b.clicks - a.clicks)
        .slice(0, 10);

      // Calculate total clicks from all links
      const totalClicksFromLinks = (data?.links || []).reduce((sum, link) => sum + (link?.clicks || 0), 0);

      // All analytics now use counters - no document queries needed
      res.json({
        summary: {
          totalViews: data?.analytics?.totalViews || 0,
          totalClicks: totalClicksFromLinks,
          uniqueVisitors: data?.analytics?.uniqueVisitors || 0,
        },
        topLinks: topLinks || [],
      });
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      const errorStack = error instanceof Error ? error.stack : '';
      logger.error('Get analytics error:', errorMessage, errorStack);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch analytics', details: errorMessage });
    }
  });

  // ==================== PUBLIC ROUTES ====================

  // GET /link-in-bio/public/:slug - Get public page by slug
  router.get('/public/:slug', publicViewRateLimit, async (req, res): Promise<void> => {
    try {
      const { slug } = req.params;

      // Look up the page in public collection
      const { exists: publicExists, data: publicData } = await dao.getLinkInBioPublicPage(slug);

      if (!publicExists || !publicData) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      if (!publicData.isPublished) {
        res.status(404).json({ code: 'NOT_PUBLISHED', message: 'Page not published' });
        return;
      }

      // Get the actual page data
      const { exists: pageExists, data: pageData } = await dao.getLinkInBioPage(publicData.userId, publicData.pageId);

      if (!pageExists || !pageData) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Check if page owner is premium (for branding badge)
      const isPremium = await dao.isPremiumUser(publicData.userId);

      // Filter active links and check scheduling
      const now = new Date();
      const activeLinks = (pageData.links || [])
        .filter((link: LinkItem) => {
          if (!link.isActive) return false;
          if (link.scheduledStart && new Date(link.scheduledStart) > now) return false;
          if (link.scheduledEnd && new Date(link.scheduledEnd) < now) return false;
          return true;
        })
        .sort((a: LinkItem, b: LinkItem) => a.order - b.order)
        .map((link: LinkItem) => ({
          id: link.id,
          title: link.title,
          url: link.url,
          thumbnailUrl: link.thumbnailUrl,
        }));

      // Update view counter (async, no document per view - cost efficient)
      dao.trackLinkInBioPageView(publicData.userId, publicData.pageId)
        .catch(err => logger.warn('Failed to update view count:', err));

      res.json({
        page: {
          title: pageData.title,
          bio: pageData.bio,
          avatarUrl: pageData.avatarUrl,
          theme: pageData.theme,
          socialLinks: pageData.socialLinks,
          links: activeLinks,
        },
        // Show "Powered by Sidecar" branding for free users only
        showBranding: !isPremium,
      });
    } catch (error) {
      logger.error('Get public page error:', error);
      res.status(500).json({ code: 'FETCH_FAILED', message: 'Failed to fetch page' });
    }
  });

  // POST /link-in-bio/public/:slug/click/:linkId - Track link click
  router.post('/public/:slug/click/:linkId', clickTrackingRateLimit, async (req, res): Promise<void> => {
    try {
      const { slug, linkId } = req.params;

      // SECURITY: Validate linkId format
      if (!linkId || typeof linkId !== 'string' || linkId.length > 100) {
        res.status(400).json({ code: 'INVALID_LINK_ID', message: 'Invalid link ID' });
        return;
      }

      // Look up the page
      const { exists: publicExists, data: publicData } = await dao.getLinkInBioPublicPage(slug);

      if (!publicExists || !publicData?.isPublished) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      // Get page data to validate linkId exists
      const { exists: pageExists, data: pageData } = await dao.getLinkInBioPage(publicData.userId, publicData.pageId);

      if (!pageExists || !pageData) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'Page not found' });
        return;
      }

      // SECURITY: Validate linkId exists in this page
      const linkIndex = (pageData.links || []).findIndex((link: LinkItem) => link.id === linkId);
      if (linkIndex === -1) {
        res.status(404).json({ code: 'LINK_NOT_FOUND', message: 'Link not found' });
        return;
      }

      // Update link click count using atomic increment (no document per click - cost efficient)
      // Note: We only increment counters, not creating individual click documents
      await dao.updateLinkClickInTransaction(publicData.userId, publicData.pageId, linkId);

      res.json({ success: true });
    } catch (error) {
      logger.error('Track click error:', error);
      res.status(500).json({ code: 'TRACK_FAILED', message: 'Failed to track click' });
    }
  });

  // GET /link-in-bio/check-slug/:slug - Check if slug is available
  router.get('/check-slug/:slug', requireAuth, async (req, res): Promise<void> => {
    try {
      const { slug } = req.params;
      const normalizedSlug = slug.toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');

      const { exists } = await dao.getLinkInBioPublicPage(normalizedSlug);

      res.json({
        slug: normalizedSlug,
        available: !exists,
      });
    } catch (error) {
      logger.error('Check slug error:', error);
      res.status(500).json({ code: 'CHECK_FAILED', message: 'Failed to check slug' });
    }
  });

  return router;
}
