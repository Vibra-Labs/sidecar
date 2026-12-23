/**
 * Local multi-draft store (AsyncStorage). The backend has no drafts endpoint.
 * On first read, the legacy single draft written by app/post/create.tsx
 * (key '@post_draft') is migrated into the list.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Draft, Platform, SaveDraftInput } from '../types';
import { logger } from './logger';
import { asArray, asRecord, asString, normalizePlatform } from './normalizers';

export const DRAFTS_KEY = '@sidecar_drafts';
export const LEGACY_DRAFT_KEY = '@post_draft';
/** Stable id so repeated migrations overwrite the same draft instead of duplicating it */
export const LEGACY_DRAFT_ID = 'legacy-draft';

function generateDraftId(): string {
  return `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseDraft(raw: unknown): Draft | null {
  const r = asRecord(raw);
  const id = asString(r.id);
  if (!id) return null;
  const platform: Platform | null = r.platform ? normalizePlatform(r.platform) : null;
  return {
    id,
    text: typeof r.text === 'string' ? r.text : '',
    mediaUris: asArray(r.mediaUris).filter((u): u is string => typeof u === 'string'),
    accountId: asString(r.accountId) ?? null,
    platform,
    updatedAt: asString(r.updatedAt) ?? new Date(0).toISOString(),
  };
}

async function readAll(): Promise<Draft[]> {
  try {
    const raw = await AsyncStorage.getItem(DRAFTS_KEY);
    if (!raw) return [];
    return asArray(JSON.parse(raw))
      .map(parseDraft)
      .filter((d): d is Draft => d !== null);
  } catch (error) {
    logger.error('Drafts', 'Failed to read drafts, starting fresh:', error);
    return [];
  }
}

async function writeAll(drafts: Draft[]): Promise<void> {
  await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
}

/** Legacy shape: { content, schedule, mediaUrls: UploadResult[], savedAt } */
function parseLegacyDraft(raw: string): Draft | null {
  const r = asRecord(JSON.parse(raw));
  const text = typeof r.content === 'string' ? r.content : '';
  if (text.trim().length === 0) return null;
  const mediaUris = asArray(r.mediaUrls)
    .map((m) => (typeof m === 'string' ? m : asString(asRecord(m).url)))
    .filter((u): u is string => typeof u === 'string');
  return {
    id: LEGACY_DRAFT_ID,
    text,
    mediaUris,
    accountId: null,
    platform: null,
    updatedAt: asString(r.savedAt) ?? new Date().toISOString(),
  };
}

async function migrateLegacyDraft(drafts: Draft[]): Promise<Draft[]> {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_DRAFT_KEY);
    if (!raw) return drafts;

    const legacy = parseLegacyDraft(raw);
    let next = drafts;
    if (legacy) {
      next = [legacy, ...drafts.filter((d) => d.id !== LEGACY_DRAFT_ID)];
      await writeAll(next);
    }
    await AsyncStorage.removeItem(LEGACY_DRAFT_KEY);
    return next;
  } catch (error) {
    logger.error('Drafts', 'Failed to migrate legacy draft:', error);
    return drafts;
  }
}

function sortNewestFirst(drafts: Draft[]): Draft[] {
  return [...drafts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listDrafts(): Promise<Draft[]> {
  const drafts = await migrateLegacyDraft(await readAll());
  return sortNewestFirst(drafts);
}

export async function getDraft(id: string): Promise<Draft | null> {
  const drafts = await listDrafts();
  return drafts.find((d) => d.id === id) ?? null;
}

/** Create (no id) or update (existing id) a draft. Returns the saved draft. */
export async function saveDraft(input: SaveDraftInput): Promise<Draft> {
  const draft: Draft = {
    id: input.id || generateDraftId(),
    text: input.text,
    mediaUris: input.mediaUris,
    accountId: input.accountId,
    platform: input.platform,
    updatedAt: input.updatedAt || new Date().toISOString(),
  };

  try {
    const drafts = await listDrafts();
    await writeAll([draft, ...drafts.filter((d) => d.id !== draft.id)]);
    return draft;
  } catch (error) {
    logger.error('Drafts', 'Failed to save draft:', error);
    throw error;
  }
}

export async function deleteDraft(id: string): Promise<void> {
  try {
    const drafts = await listDrafts();
    await writeAll(drafts.filter((d) => d.id !== id));
  } catch (error) {
    logger.error('Drafts', 'Failed to delete draft:', error);
    throw error;
  }
}
