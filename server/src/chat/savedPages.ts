import { addChat, changedIn } from '../db.js';
import type { Saved, SavedBy } from './saved.shared.js';

interface Kept { notes?: string[]; tokens?: number }
export function showSaved(projectId: string, conversationId: string, by: SavedBy, since: number, kept: Kept = {}): Saved | undefined {
  const pages = changedIn(conversationId, by, since).map((page) => ({ id: page.id, title: page.title }));
  const notes = kept.notes ?? [];
  if (!pages.length && !notes.length) return undefined;
  const saved: Saved = { by, pages, notes, tokens: kept.tokens ?? 0 };
  addChat(projectId, 'knowledge', JSON.stringify(saved), { conversationId });
  return saved;
}
