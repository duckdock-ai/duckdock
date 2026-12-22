import type { PanelView, Section } from './screens.shared.js';

export const NEW_ITEM = 'new';
export const SAVE_FIELD = 'save';
export const HIDDEN_DRAFT_FIELDS = ['id', 'project_id'];
export const DRAFT_REF = 'ref:';
export const refOf = (value: unknown): string | null => (typeof value === 'string' && value.startsWith(DRAFT_REF) ? value.slice(DRAFT_REF.length) : null);
export const shownDraftKeys = (input: Record<string, unknown>): string[] => Object.keys(input).filter((key) => !HIDDEN_DRAFT_FIELDS.includes(key));

export interface DraftPlace { view: PanelView; section?: Section; item?: string; task?: string }
export interface TextChange { field: string; before: string; after: string }
export interface DraftForm { place: DraftPlace; card?: boolean; shows?: unknown; change?: TextChange }

export interface DraftItem {
  command: string;
  title: string;
  input: Record<string, unknown>;
  place: DraftPlace | null;
  card: boolean;
  shows: unknown;
  change: TextChange | null;
  shape: unknown;
  ref: string | null;
}
export interface Draft { id: string; project_id: string; summary: string; items: DraftItem[]; done?: boolean }
export interface DraftEnd { id: string; saved: string | null }
export interface DraftShown { project_id: string; person: string | null; draft: Draft | null; ended: DraftEnd | null }

const atHome = (draft: Draft, item: DraftItem): boolean => typeof item.input.project_id !== 'string' || item.input.project_id === draft.project_id;
export const ownForm = (draft: Draft): DraftItem | null => {
  const [only, ...rest] = draft.items;
  return only && !rest.length && only.place && !only.card && atHome(draft, only) ? only : null;
};
export const placeOf = (draft: Draft): DraftPlace | null => draft.items.find((item) => item.place && atHome(draft, item))?.place ?? null;
