import type { Prefix, RuntimeNeed } from '../agents/adapters/types.js';
import type { GitProject, GitTask } from '../platform/git.js';

export interface Prepared { worktree: string; branch: string; made: boolean }
export interface Workspace { prepare(project: GitProject, task: GitTask): Promise<Prepared> }
export interface PlaceRef { id: string; name: string; kind: string }
export interface Opened { place: PlaceRef; prefix: Prefix; workspace: Workspace }

export interface PlaceKind {
  id: string;
  usesHostFiles: boolean;
  sameMachine: boolean;
  meets(need: RuntimeNeed): boolean;
  open(place: PlaceRef): Promise<Opened>;
}
