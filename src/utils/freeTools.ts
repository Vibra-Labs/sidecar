// Pure helpers for the public Free tools page (src/pages/FreeTools.js).

export type FreeTool = 'thread-creator' | 'resizer' | 'colors' | 'utm' | 'compressor';

export interface ImageSize {
  width: number;
  height: number;
}

export interface UtmParams {
  url?: string;
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
}

const ROUTE_TOOLS: Record<string, FreeTool> = {
  '/thread-creator': 'thread-creator',
  '/image-resizer': 'resizer',
  '/color-extractor': 'colors',
  '/utm-builder': 'utm',
  '/image-compressor': 'compressor',
};

const HASH_TOOLS: Record<string, FreeTool> = {
  '#thread-creator': 'thread-creator',
  '#resizer': 'resizer',
  '#colors': 'colors',
  '#utm': 'utm',
  '#compressor': 'compressor',
};

const RESIZER_PRESETS: Record<string, ImageSize> = {
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
};

/** The tool a route or hash asks for, or null to keep the current one. */
export function getToolFromLocation(pathname: string, hash: string): FreeTool | null {
  return ROUTE_TOOLS[pathname] || HASH_TOOLS[hash] || null;
}

/**
 * Splits long text into posts of at most maxLength characters, breaking on spaces,
 * keeping line breaks, and numbering posts as (1/N) when there is more than one.
 */
export function splitIntoThread(text: string, maxLength: number): string[] {
  if (!text.trim()) return [];

  const chunks: string[] = [];
  let currentChunk = '';

  text.split('\n').forEach((paragraph, pIndex) => {
    paragraph.split(' ').forEach((word, wIndex) => {
      const separator = wIndex === 0 ? (pIndex === 0 ? '' : '\n') : ' ';

      if ((currentChunk + separator + word).length <= maxLength) {
        currentChunk += separator + word;
        return;
      }

      if (word.length <= maxLength) {
        chunks.push(currentChunk);
        currentChunk = word;
        return;
      }

      // A single word longer than the limit is cut into pieces
      if (currentChunk) chunks.push(currentChunk);
      let remaining = word;
      while (remaining.length > maxLength) {
        chunks.push(remaining.slice(0, maxLength));
        remaining = remaining.slice(maxLength);
      }
      currentChunk = remaining;
    });
  });

  if (currentChunk) chunks.push(currentChunk);

  if (chunks.length < 2) return chunks;
  return chunks.map((chunk, i) => `${chunk}\n\n(${i + 1}/${chunks.length})`);
}

/** Adds the filled-in utm_* parameters to a URL. Returns the raw text if it can't be parsed. */
export function buildUtmUrl({ url, source, medium, campaign, term, content }: UtmParams): string {
  if (!url) return '';

  try {
    const result = new URL(url.startsWith('http') ? url : `https://${url}`);
    const params = { utm_source: source, utm_medium: medium, utm_campaign: campaign, utm_term: term, utm_content: content };
    Object.entries(params).forEach(([key, value]) => {
      if (value) result.searchParams.set(key, value);
    });
    return result.toString();
  } catch (error) {
    console.warn('Could not parse URL for UTM builder:', error);
    return url;
  }
}

/** Output size in pixels for a resizer format. */
export function getResizerSize(format: string, customSize: ImageSize): ImageSize {
  return RESIZER_PRESETS[format] || { width: customSize.width, height: customSize.height };
}

export function formatKb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}
