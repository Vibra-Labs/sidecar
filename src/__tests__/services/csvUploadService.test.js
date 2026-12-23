import csvUploadService from '../../services/csvUploadService';
import threadsApiService from '../../services/threadsApi';
import aiAnalysisService from '../../services/aiAnalysisService';

jest.mock('../../services/threadsApi');
jest.mock('../../services/aiAnalysisService');

const ACCOUNTS = [
  { accountId: 'acc-secondary', handle: 'seconduser', isPrimary: false },
  { accountId: 'acc-primary', handle: 'testuser', isPrimary: true },
];
const FUTURE = '2099-01-01T15:00:00.000Z';

const scheduledPosts = () => aiAnalysisService.scheduleGeneratedPosts.mock.calls[0][0];

describe('csvUploadService.uploadPosts', () => {
  beforeEach(() => {
    threadsApiService.getAccounts.mockResolvedValue({ accounts: ACCOUNTS });
    aiAnalysisService.scheduleGeneratedPosts.mockResolvedValue({ success: true });
    // The API responds with { posts }
    aiAnalysisService.getScheduledPosts.mockResolvedValue({ posts: [] });
  });

  test.each([
    ['null', null, 'No posts to upload'],
    ['empty', [], 'No posts to upload'],
    ['501 posts', Array(501).fill({ content: 'x' }), /Too many posts\. Maximum 500/],
  ])('rejects %s input before scheduling anything', async (_label, posts, error) => {
    await expect(csvUploadService.uploadPosts(posts)).rejects.toThrow(error);
    expect(aiAnalysisService.scheduleGeneratedPosts).not.toHaveBeenCalled();
  });

  test('accepts exactly 500 posts', async () => {
    const result = await csvUploadService.uploadPosts(Array(500).fill({ content: 'x', scheduledFor: FUTURE }));
    expect(result.scheduled).toBe(500);
  });

  test('rejects when no account is connected', async () => {
    threadsApiService.getAccounts.mockResolvedValue({ accounts: [] });
    await expect(csvUploadService.uploadPosts([{ content: 'x' }])).rejects.toThrow('No Threads accounts connected');
  });

  test('routes posts by handle (case/@ insensitive) and falls back to the primary account', async () => {
    await csvUploadService.uploadPosts([
      { content: 'a', scheduledFor: FUTURE, accountHandle: ' @SecondUser' },
      { content: 'b', scheduledFor: FUTURE },
      { content: 'c', scheduledFor: FUTURE, accountHandle: 'unknown' },
    ]);
    expect(scheduledPosts().map((p) => p.accountId)).toEqual(['acc-secondary', 'acc-primary', 'acc-primary']);
  });

  test('neutralises spreadsheet formulas and strips HTML from content', async () => {
    await csvUploadService.uploadPosts([
      { content: '=HYPERLINK("http://evil")', scheduledFor: FUTURE },
      { content: 'Hi <script>alert(1)</script><b>there</b>', scheduledFor: FUTURE },
    ]);
    const [formula, html] = scheduledPosts().map((p) => p.content);
    expect(formula).toBe('\'=HYPERLINK("http://evil")');
    expect(html).toBe('Hi there');
  });

  test('truncates content over 500 chars and reports it', async () => {
    const result = await csvUploadService.uploadPosts([{ content: 'a'.repeat(600), scheduledFor: FUTURE }]);
    expect(scheduledPosts()[0].content).toHaveLength(500);
    expect(result.contentIssues).toEqual([expect.objectContaining({ post: 1, length: 600 })]);
  });

  test('rejects posts that are only invisible characters', async () => {
    await expect(csvUploadService.uploadPosts([{ content: '​​ ' }])).rejects.toThrow(
      'Post 1 has no content'
    );
  });

  test('rejects an unparseable date', async () => {
    await expect(
      csvUploadService.uploadPosts([{ content: 'x', scheduledFor: 'next tuesday-ish' }])
    ).rejects.toThrow('Post 1 has invalid scheduled date');
  });

  test('keeps future dates and moves past dates to ~30s from now', async () => {
    const before = Date.now();
    await csvUploadService.uploadPosts([
      { content: 'future', scheduledFor: FUTURE },
      { content: 'past', scheduledFor: '2020-01-01T00:00:00.000Z' },
    ]);
    const [future, past] = scheduledPosts();
    expect(future.scheduledFor).toBe(FUTURE);
    const pastTime = new Date(past.scheduledFor).getTime();
    expect(pastTime).toBeGreaterThanOrEqual(before + 29000);
    expect(pastTime).toBeLessThan(before + 60000);
  });

  test('fans posts out to every target account with unique ids', async () => {
    const result = await csvUploadService.uploadPosts(
      [
        { content: 'one', scheduledFor: FUTURE },
        { content: 'two', scheduledFor: FUTURE },
      ],
      { targetAccounts: [{ accountId: 't1' }, { accountId: 'b1', channelType: 'bluesky' }] }
    );
    expect(result.scheduled).toBe(4);
    const posts = scheduledPosts();
    expect(new Set(posts.map((p) => p.id)).size).toBe(4);
    expect(posts.map((p) => `${p.accountId}:${p.channelType}`).sort()).toEqual([
      'b1:bluesky',
      'b1:bluesky',
      't1:threads',
      't1:threads',
    ]);
  });

  test('routes posts to single targetAccount when targetAccounts has 1 account without handle in CSV', async () => {
    await csvUploadService.uploadPosts(
      [{ content: 'test post', scheduledFor: FUTURE }],
      { targetAccounts: [{ accountId: 'acc-secondary', channelType: 'threads' }] }
    );
    expect(scheduledPosts()[0].accountId).toBe('acc-secondary');
  });

  test('smart scheduling never exceeds posts-per-day, counting already scheduled posts', async () => {
    const start = new Date();
    start.setDate(start.getDate() + 2);
    start.setHours(0, 0, 0, 0);
    // One post already queued on the first day.
    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: [{ accountId: 'acc-primary', status: 'scheduled', scheduledFor: new Date(start.getTime() + 10 * 3600000).toISOString() }],
    });
    const schedulingConfig = {
      startDate: start,
      timeRanges: [{ start: '09:00', end: '17:00' }],
      postsPerDay: 2,
      respectExistingSchedule: true,
    };
    const posts = Array.from({ length: 5 }, (_, i) => ({
      content: `p${i}`,
      useRandomScheduling: true,
      schedulingConfig,
    }));

    await csvUploadService.uploadPosts(posts);

    const perDay = {};
    scheduledPosts().forEach((p) => {
      const d = new Date(p.scheduledFor);
      const key = d.toDateString();
      perDay[key] = (perDay[key] || 0) + 1;
      expect(d.getHours()).toBeGreaterThanOrEqual(9);
      expect(d.getHours()).toBeLessThan(17);
    });
    expect(perDay[start.toDateString()]).toBe(1); // 2 per day minus the existing one
    expect(Math.max(...Object.values(perDay))).toBeLessThanOrEqual(2);
  });

  test('smart scheduling can start the day after the last scheduled post', async () => {
    const last = new Date();
    last.setDate(last.getDate() + 10);
    last.setHours(12, 0, 0, 0);
    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: [{ accountId: 'acc-primary', status: 'scheduled', scheduledFor: last.toISOString() }],
    });
    const schedulingConfig = {
      startDate: new Date(),
      timeRanges: [{ start: '09:00', end: '17:00' }],
      postsPerDay: 1,
      startAfterLastPost: true,
    };

    await csvUploadService.uploadPosts([{ content: 'x', useRandomScheduling: true, schedulingConfig }]);

    const dayAfter = new Date(last);
    dayAfter.setDate(dayAfter.getDate() + 1);
    expect(new Date(scheduledPosts()[0].scheduledFor).toDateString()).toBe(dayAfter.toDateString());
  });

  test('smart scheduling ignores other accounts and posts that already went out', async () => {
    const start = new Date();
    start.setDate(start.getDate() + 2);
    start.setHours(0, 0, 0, 0);
    const sameDay = new Date(start.getTime() + 10 * 3600000).toISOString();
    const muchLater = new Date(start.getTime() + 20 * 86400000).toISOString();
    aiAnalysisService.getScheduledPosts.mockResolvedValue({
      posts: [
        { accountId: 'someone-else', status: 'scheduled', scheduledFor: sameDay },
        { accountId: 'acc-primary', status: 'failed', scheduledFor: sameDay },
        { accountId: 'acc-primary', status: 'published', scheduledFor: muchLater },
      ],
    });
    const schedulingConfig = {
      startDate: start,
      timeRanges: [{ start: '09:00', end: '17:00' }],
      postsPerDay: 1,
      respectExistingSchedule: true,
      startAfterLastPost: true,
    };

    await csvUploadService.uploadPosts([{ content: 'x', useRandomScheduling: true, schedulingConfig }]);

    // Nothing counted: the post goes on the start day, not after the published one
    expect(new Date(scheduledPosts()[0].scheduledFor).toDateString()).toBe(start.toDateString());
  });

  test('smart scheduling rejects an inverted time range', async () => {
    const schedulingConfig = { startDate: new Date(), timeRanges: [{ start: '17:00', end: '09:00' }], postsPerDay: 1 };
    await expect(
      csvUploadService.uploadPosts([{ content: 'x', useRandomScheduling: true, schedulingConfig }])
    ).rejects.toThrow('Invalid time range');
  });
});

describe('csvUploadService.sanitizeCSVContent', () => {
  test.each(['=1+1', '+1234', '-value', '@mention', '|pipe', '%percent', '  =padded'])(
    'escapes formula trigger %p',
    (input) => {
      expect(csvUploadService.sanitizeCSVContent(input)).toBe(`'${input}`);
    }
  );

  test.each(['Normal text', '12345', ''])('leaves %p alone', (input) => {
    expect(csvUploadService.sanitizeCSVContent(input)).toBe(input);
  });
});

describe('csvUploadService.validateCSV', () => {
  const file = (name, text, size = text.length) => ({ name, size, text: async () => text });

  test.each([
    ['no file', null, 'No file provided'],
    ['wrong extension', file('posts.txt', 'content\nhi'), 'File must be a CSV file'],
    ['over 5MB', file('posts.csv', 'content\nhi', 5 * 1024 * 1024 + 1), 'File size must be less than 5MB'],
    ['header only', file('posts.csv', 'content\n'), 'CSV file must contain at least one post'],
    ['missing content column', file('posts.csv', 'text,date\nhi,2025-01-01'), 'CSV must include "content" column'],
  ])('rejects %s', async (_label, input, error) => {
    expect(await csvUploadService.validateCSV(input)).toEqual({ valid: false, error });
  });

  test('accepts a quoted content header and counts rows', async () => {
    const result = await csvUploadService.validateCSV(file('posts.csv', '"Content",date\nhi,1\nthere,2\n'));
    expect(result).toEqual({ valid: true, rows: 2, headers: ['content', 'date'] });
  });
});
