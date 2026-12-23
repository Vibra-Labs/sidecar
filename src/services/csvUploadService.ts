import threadsApiService from './threadsApi';
import aiAnalysisService, { ScheduledPost } from './aiAnalysisService';
import DOMPurify from 'dompurify';

/** A "HH:MM" to "HH:MM" posting window. */
export interface TimeRange {
  start: string;
  end: string;
}

export interface SchedulingConfig {
  startDate: string | number | Date;
  timeRanges: TimeRange[];
  postsPerDay: number;
  respectExistingSchedule?: boolean;
  startAfterLastPost?: boolean;
}

/** One parsed CSV row. Scheduling options are read from the first row. */
export interface CSVPostRow {
  content: string;
  scheduledFor?: string;
  accountHandle?: string;
  useRandomScheduling?: boolean;
  schedulingConfig?: SchedulingConfig;
}

export interface TargetAccount {
  accountId: string;
  channelType?: string;
}

export interface UploadOptions {
  targetAccounts?: TargetAccount[];
}

export interface CSVScheduledPost extends ScheduledPost {
  id: string;
  content: string;
  accountId: string;
  reasoning: string;
  confidence: number;
  topics: string[];
  scheduledFor?: string;
  channelType?: string;
}

export interface ContentIssue {
  post: number;
  length: number;
  preview: string;
}

export interface UploadResult {
  success: true;
  scheduled: number;
  posts: CSVScheduledPost[];
  contentIssues: ContentIssue[];
}

export type CSVValidationResult =
  | { valid: true; rows: number; headers: string[] }
  | { valid: false; error: string };

interface ParsedRange {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  minutes: number;
}

// Scheduled posts in these states no longer take up a slot
const FINISHED_STATUSES: string[] = ['published', 'failed', 'cancelled', 'deleted'];

const toDayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

class CSVUploadService {
  /**
   * Sanitize content to prevent CSV injection attacks
   */
  sanitizeCSVContent(content: string): string {
    if (!content) return content;

    const dangerousChars = ['=', '+', '-', '@', '|', '%'];
    const firstChar = content.toString().trim()[0];

    // Prepend single quote to escape formula execution in spreadsheets
    if (dangerousChars.includes(firstChar)) {
      return "'" + content;
    }

    return content;
  }

  /**
   * Normalize account handle for matching
   */
  normalizeHandle(handle: string | undefined): string {
    if (!handle) return '';
    return handle
      .trim()
      .toLowerCase()
      .replace(/^@+/, '') // Remove leading @ symbols
      .replace(/\s+/g, ''); // Remove all whitespace
  }

  /**
   * Generate smart schedule times for posts (sets `scheduledFor` on each post)
   */
  async generateSmartSchedule(posts: CSVScheduledPost[], config: SchedulingConfig): Promise<CSVScheduledPost[]> {
    const {
      startDate,
      timeRanges, // Array of { start, end } objects for multiple time windows
      postsPerDay,
      respectExistingSchedule,
      startAfterLastPost,
    } = config;

    // Get existing scheduled posts if needed
    const existingPostsPerDay = new Map<string, number>(); // dateKey -> count
    let lastScheduledDate: Date | null = null;

    if (respectExistingSchedule || startAfterLastPost) {
      try {
        // The API responds with { posts }
        const result = await aiAnalysisService.getScheduledPosts();
        // Only posts still waiting to go out, on the accounts being uploaded to, take up slots
        const targetAccountIds = new Set(posts.map((post) => post.accountId));
        const existingPosts: ScheduledPost[] = (result?.posts || []).filter((post) =>
          Boolean(post.accountId && targetAccountIds.has(post.accountId))
          && !FINISHED_STATUSES.includes(post.status || '')
        );

        for (const post of existingPosts) {
          if (post.scheduledFor) {
            const date = new Date(post.scheduledFor);
            const dateKey = toDayKey(date);

            // Count posts per day
            existingPostsPerDay.set(dateKey, (existingPostsPerDay.get(dateKey) || 0) + 1);

            if (!lastScheduledDate || date > lastScheduledDate) {
              lastScheduledDate = date;
            }
          }
        }
      } catch (error) {
        console.warn('Could not fetch existing posts, continuing without conflict checking:', error);
      }
    }

    // Determine actual start date
    let currentDate = new Date(startDate);

    if (startAfterLastPost && lastScheduledDate) {
      const dayAfterLast = new Date(lastScheduledDate);
      dayAfterLast.setDate(dayAfterLast.getDate() + 1);
      dayAfterLast.setHours(0, 0, 0, 0);

      if (dayAfterLast > currentDate) {
        currentDate = dayAfterLast;
      }
    }

    // Validate timeRanges
    if (!timeRanges || timeRanges.length === 0) {
      throw new Error('At least one time range is required for scheduling');
    }

    // Parse all time ranges and calculate total available minutes
    const parsedRanges: ParsedRange[] = timeRanges.map(range => {
      const [startHour, startMinute] = range.start.split(':').map(Number);
      const [endHour, endMinute] = range.end.split(':').map(Number);
      const minutes = (endHour * 60 + endMinute) - (startHour * 60 + startMinute);

      if (minutes <= 0) {
        throw new Error(`Invalid time range: ${range.start} - ${range.end}. End time must be after start time.`);
      }

      return {
        startHour,
        startMinute,
        endHour,
        endMinute,
        minutes
      };
    });

    // Calculate total minutes across all ranges for weighted random selection
    const totalMinutes = parsedRanges.reduce((sum, r) => sum + r.minutes, 0);

    /**
     * Generate a random time within one of the time ranges
     * Uses weighted selection based on range duration
     */
    const generateRandomTimeInRanges = (): { hour: number; minute: number } => {
      // Pick a random minute across all ranges
      let randomMinute = Math.floor(Math.random() * totalMinutes);

      // Find which range this minute falls into
      for (const range of parsedRanges) {
        if (randomMinute < range.minutes) {
          // This is the selected range
          const scheduledHour = range.startHour + Math.floor((range.startMinute + randomMinute) / 60);
          const scheduledMinute = (range.startMinute + randomMinute) % 60;
          return { hour: scheduledHour, minute: scheduledMinute };
        }
        randomMinute -= range.minutes;
      }

      // Fallback to first range (shouldn't happen)
      const firstRange = parsedRanges[0];
      return { hour: firstRange.startHour, minute: firstRange.startMinute };
    };

    // Schedule posts
    const scheduledPosts: CSVScheduledPost[] = [];
    let postsScheduledToday = 0;
    let currentDayKey: string | null = null;

    for (const post of posts) {
      let scheduled = false;
      let attempts = 0;
      const maxAttempts = 365; // Limit to 1 year of attempts

      while (!scheduled && attempts < maxAttempts) {
        const dayKey = toDayKey(currentDate);

        // Check if we need to move to next day
        if (dayKey !== currentDayKey) {
          currentDayKey = dayKey;
          postsScheduledToday = 0;
        }

        // Calculate total posts for this day (existing + new posts we're adding)
        const existingPostsCount = respectExistingSchedule ? (existingPostsPerDay.get(dayKey) || 0) : 0;
        const totalPostsToday = existingPostsCount + postsScheduledToday;

        // Check if we've hit the daily limit (considering existing posts)
        if (totalPostsToday >= postsPerDay) {
          currentDate.setDate(currentDate.getDate() + 1);
          currentDate.setHours(0, 0, 0, 0);
          attempts++;
          continue;
        }

        // Generate random time within one of the available time ranges
        const { hour: scheduledHour, minute: scheduledMinute } = generateRandomTimeInRanges();

        const scheduledTime = new Date(currentDate);
        scheduledTime.setHours(scheduledHour, scheduledMinute, 0, 0);

        // Make sure we're not scheduling in the past
        if (scheduledTime > new Date()) {
          post.scheduledFor = scheduledTime.toISOString();
          scheduledPosts.push(post);
          postsScheduledToday++;
          scheduled = true;
        } else {
          // If this time is in the past, move to next day
          currentDate.setDate(currentDate.getDate() + 1);
          currentDate.setHours(0, 0, 0, 0);
          attempts++;
        }
      }

      if (!scheduled) {
        throw new Error(`Could not schedule post after ${maxAttempts} attempts. Try adjusting your scheduling constraints.`);
      }
    }

    return scheduledPosts;
  }

  /**
   * Upload and schedule posts from CSV data
   * @param posts - Post rows from the CSV
   * @param options.targetAccounts - Accounts to post to (multi-account)
   */
  async uploadPosts(posts: CSVPostRow[] | null | undefined, options: UploadOptions = {}): Promise<UploadResult> {
    try {
      if (!posts || posts.length === 0) {
        throw new Error('No posts to upload');
      }

      // Rate limiting: Maximum 500 posts per CSV
      const MAX_POSTS_PER_CSV = 500;
      if (posts.length > MAX_POSTS_PER_CSV) {
        throw new Error(`Too many posts. Maximum ${MAX_POSTS_PER_CSV} posts per CSV allowed. Your CSV has ${posts.length} posts.`);
      }

      // Get current user's accounts to validate handles
      const accountsResponse = await threadsApiService.getAccounts();
      const accounts = accountsResponse.accounts || [];

      if (accounts.length === 0) {
        throw new Error('No Threads accounts connected. Please connect an account first.');
      }

      // Determine target accounts for multi-account posting
      const targetAccounts = options.targetAccounts && options.targetAccounts.length > 0
        ? options.targetAccounts
        : null;

      // Default to target account if provided, otherwise primary account or first account
      const defaultAccount = targetAccounts && targetAccounts.length > 0
        ? targetAccounts[0]
        : (accounts.find(acc => acc.isPrimary) || accounts[0]);
      const defaultAccountId = (defaultAccount.accountId || (defaultAccount as { id?: string }).id) as string;

      // Track content issues for user warning
      const contentIssues: ContentIssue[] = [];

      // Check if we need to use smart scheduling
      let useSmartScheduling = false;
      let schedulingConfig: SchedulingConfig | undefined;

      if (posts.length > 0 && posts[0].useRandomScheduling) {
        useSmartScheduling = true;
        schedulingConfig = posts[0].schedulingConfig;
      }

      // Process each post
      const processedPosts: CSVScheduledPost[] = posts.map((post, index) => {
        // Find account by handle if provided, otherwise use default
        let accountId = defaultAccountId;

        if (post.accountHandle) {
          const matchedAccount = accounts.find(
            acc => this.normalizeHandle(acc.handle) === this.normalizeHandle(post.accountHandle)
          );

          if (matchedAccount) {
            accountId = matchedAccount.accountId;
          } else {
            console.warn(`Account handle "${post.accountHandle}" not found, using default account`);
          }
        }

        // Validate and clean content
        const cleanContent = post.content
          .trim()
          .normalize('NFKC') // Normalize Unicode
          .replace(/[\u200B-\u200D\uFEFF]/g, ''); // Remove zero-width characters

        if (!cleanContent || cleanContent.length === 0) {
          throw new Error(`Post ${index + 1} has no content after removing invisible characters`);
        }

        // Check for truncation
        if (cleanContent.length > 500) {
          contentIssues.push({
            post: index + 1,
            length: cleanContent.length,
            preview: cleanContent.substring(0, 50) + '...'
          });
        }

        // Sanitize content for CSV injection and XSS
        const sanitizedContent = this.sanitizeCSVContent(
          DOMPurify.sanitize(cleanContent.substring(0, 500), {
            ALLOWED_TAGS: [], // Allow no HTML tags for plain text
            ALLOWED_ATTR: [],
            KEEP_CONTENT: true,
          })
        );

        // Build scheduled post object with secure ID
        const scheduledPost: CSVScheduledPost = {
          id: crypto.randomUUID(), // Cryptographically secure ID
          content: sanitizedContent,
          accountId: accountId,
          reasoning: 'CSV bulk upload',
          confidence: 100,
          topics: [],
        };

        // Add scheduled time if provided (and not using smart scheduling)
        if (!useSmartScheduling && post.scheduledFor) {
          const scheduleDate = new Date(post.scheduledFor);

          // Validate date
          if (isNaN(scheduleDate.getTime())) {
            throw new Error(`Post ${index + 1} has invalid scheduled date: ${post.scheduledFor}`);
          }

          // Check if date is in the future
          if (scheduleDate <= new Date()) {
            // If date is in the past, schedule for immediate posting (30 seconds from now)
            const immediateDate = new Date(Date.now() + 30 * 1000);
            scheduledPost.scheduledFor = immediateDate.toISOString();
            console.warn(`Post ${index + 1} has past date, scheduling for immediate posting`);
          } else {
            scheduledPost.scheduledFor = scheduleDate.toISOString();
          }
        } else if (!useSmartScheduling) {
          // No scheduled time provided and not using smart scheduling, distribute over 24 hours
          const DISTRIBUTION_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
          const delayMs = 30000 + (index * (DISTRIBUTION_WINDOW_MS / posts.length));
          const immediateDate = new Date(Date.now() + delayMs);
          scheduledPost.scheduledFor = immediateDate.toISOString();
        }

        return scheduledPost;
      });

      // Apply smart scheduling if enabled
      let scheduledPosts: CSVScheduledPost[];
      if (useSmartScheduling) {
        // A missing config fails inside generateSmartSchedule, as before
        scheduledPosts = await this.generateSmartSchedule(processedPosts, schedulingConfig as SchedulingConfig);
      } else {
        scheduledPosts = processedPosts;
      }

      // Warn user about truncated content
      if (contentIssues.length > 0) {
        console.warn(`${contentIssues.length} post(s) exceeded 500 characters and were truncated:`, contentIssues);
      }

      // Handle multi-account posting: create copies for each target account
      let allScheduledPosts = scheduledPosts;
      if (targetAccounts && targetAccounts.length > 1) {
        allScheduledPosts = [];
        targetAccounts.forEach(account => {
          const accountPosts = scheduledPosts.map(post => ({
            ...post,
            id: `${post.id}_${account.accountId}`, // Unique ID per account
            accountId: account.accountId,
            channelType: account.channelType || 'threads',
          }));
          allScheduledPosts.push(...accountPosts);
        });
        console.log(`Multi-account CSV upload: ${scheduledPosts.length} posts × ${targetAccounts.length} accounts = ${allScheduledPosts.length} total`);
      } else if (targetAccounts && targetAccounts.length === 1) {
        // Single target account specified - use it for all posts
        const targetId = (targetAccounts[0].accountId || (targetAccounts[0] as { id?: string }).id) as string;
        allScheduledPosts = scheduledPosts.map(post => ({
          ...post,
          accountId: targetId,
          channelType: targetAccounts[0].channelType || 'threads',
        }));
      }

      // Schedule all posts using the existing scheduling service
      await aiAnalysisService.scheduleGeneratedPosts(allScheduledPosts);

      return {
        success: true,
        scheduled: allScheduledPosts.length,
        posts: allScheduledPosts,
        contentIssues: contentIssues, // Return truncation warnings
      };

    } catch (error) {
      console.error('CSV upload service error:', error);
      throw error;
    }
  }

  /**
   * Validate CSV file before processing
   */
  async validateCSV(file: File | null | undefined): Promise<CSVValidationResult> {
    try {
      if (!file) {
        throw new Error('No file provided');
      }

      if (!file.name.endsWith('.csv')) {
        throw new Error('File must be a CSV file');
      }

      if (file.size > 5 * 1024 * 1024) {
        throw new Error('File size must be less than 5MB');
      }

      const text = await file.text();
      const lines = text.split('\n').filter(line => line.trim());

      if (lines.length < 2) {
        throw new Error('CSV file must contain at least one post');
      }

      const headers = lines[0].toLowerCase().split(',').map(h => h.trim().replace(/^"|"$/g, ''));

      if (!headers.includes('content')) {
        throw new Error('CSV must include "content" column');
      }

      return {
        valid: true,
        rows: lines.length - 1,
        headers: headers,
      };

    } catch (error) {
      console.warn('CSV validation failed:', error);
      return {
        valid: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

const csvUploadService = new CSVUploadService();
export default csvUploadService;
