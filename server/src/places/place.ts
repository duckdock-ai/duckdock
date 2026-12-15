import type { z } from 'zod';
import type { HostCheck } from '../agents/adapters/duckdock/proxy.js';
import type { RunsAt, RuntimeNeed } from '../agents/adapters/types.js';
import type { GitProject, GitTask } from '../platform/git.js';

export interface Prepared { worktree: string; branch: string; made: boolean }
export interface Workspace { prepare(project: GitProject, task: GitTask): Promise<Prepared> }
export interface PlaceRef { id: string; name: string; kind: string; settings: string }

export interface GitReach { store: string; write: string[]; denyWrite: string[] }
export interface Entering { taskId: string; worktree: string; git: () => GitReach; readOnly: boolean; check: HostCheck }
export interface Entered { at: RunsAt; env: Record<string, string>; recreated: boolean; close(): void }

export interface Opened {
  place: PlaceRef;
  workspace: Workspace;
  keepsKeysOut: boolean;
  enter(entering: Entering): Promise<Entered>;
}

export interface PlaceKind {
  id: string;
  usesHostFiles: boolean;
  sameMachine: boolean;
  confines: boolean;
  meets(need: RuntimeNeed): boolean;
  open(place: PlaceRef): Promise<Opened>;
  release(taskId: string): Promise<void>;
  settings?: z.ZodType;
  probe?(place: PlaceRef): Promise<Probe>;
}

export interface Probe { ok: boolean; lines: string[] }
