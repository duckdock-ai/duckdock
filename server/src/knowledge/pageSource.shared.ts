export const waitsConfirmation = (page: { confirmed: number; status: string }): boolean => !page.confirmed && page.status === 'active';

export type MemoryOrigin = 'person' | 'lead' | 'agent' | 'review' | 'dock';

export interface ShownSource {
  origin: MemoryOrigin | '';
  author: string;
  ts: number;
  conversation: { id: string; title: string; message_id: number | null } | null;
  task: { id: string; title: string } | null;
}
