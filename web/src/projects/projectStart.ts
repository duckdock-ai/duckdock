export interface PickedRepo { clone: string; connection: string | null; label: string }
export interface Picked { path: string; file: File }

interface PlanItem { act: string; widens: string[]; shared: unknown[] }
interface Plan { items: PlanItem[]; refused: unknown }

export type Context = { kind: 'none' } | { kind: 'folder'; path: string } | { kind: 'repo'; repo: PickedRepo } | { kind: 'files'; files: Picked[] };
export const NO_CONTEXT: Context = { kind: 'none' };

export const asksConsent = (plan: Plan): boolean => plan.refused !== null || plan.items.some((item) => item.act === 'remove' || item.widens.length > 0 || item.shared.length > 0);

export const lastPart = (path: string): string => path.replace(/[/\\]+$/, '').replace(/\.git$/, '').split(/[/\\:]/).filter(Boolean).pop() ?? '';

export function nameOf(context: Context): string {
  if (context.kind === 'folder') return lastPart(context.path);
  if (context.kind === 'repo') return lastPart(context.repo.clone);
  return '';
}

export function sourceOf(context: Context, signer: string | null): { repo_path?: string; clone?: string; connection?: string } {
  if (context.kind === 'folder') return { repo_path: context.path };
  if (context.kind === 'repo') {
    const connection = context.repo.connection ?? signer;
    return { clone: context.repo.clone, ...(connection ? { connection } : {}) };
  }
  return {};
}

export const readyToCreate = (name: string, context: Context): boolean => !!name.trim() || context.kind !== 'none';

export const bytesOf = (files: Picked[]): number => files.reduce((sum, one) => sum + one.file.size, 0);
