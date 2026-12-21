import type { ScoreGroup, ScoreSum } from '../shapes/score.shared.js';

export type WaitingKind = 'repeated' | 'stopped' | 'question' | 'conflict' | 'held' | 'unfinished' | 'unreported' | 'accept' | 'start';
export type StuckHow = 'stopped' | 'returned' | 'failed';

export interface TaskRef { id: string; project_id: string; project: string; title: string }
export interface Finished extends TaskRef { merged: boolean; at: number; created: number; author: string }
export interface Stuck extends TaskRef { how: StuckHow; why: string; at: number; by: string }
export interface Waiting extends TaskRef { kind: WaitingKind; why: string; since: number }
export interface WaitingPage extends TaskRef { since: number }
export interface KindTokens { kind: string; tokens: number; before: number }
export interface ProjectTokens { project_id: string; project: string; tokens: number; before: number; kinds: KindTokens[] }

export interface Digest {
  person: string; since: number; until: number;
  finished: Finished[]; waiting: Waiting[]; questions: Waiting[]; knowledge: WaitingPage[]; stuck: Stuck[];
  spend: ProjectTokens[]; tokens: number; tokens_before: number; improvements_open: number;
  lead: string;
}

export const waitingCount = (d: Pick<Digest, 'waiting' | 'questions' | 'knowledge'>): number => d.waiting.length + d.questions.length + d.knowledge.length;

export interface WeekDay { day: number; done: number; stuck: number; tokens: number; cached: number }
export interface Reason { reason: string; by: string; count: number; tasks: { id: string; title: string }[] }
export interface Named { name: string; tokens: number; before: number }
export interface Lesson { skill: string; op: string; task_id: string | null; why: string; created: number }
export interface DecisionPage { id: string; title: string; task_id: string | null; created: number }
export interface ImprovementMove { id: string; title: string; kind: string; status: string; created: number; decided: number | null }

export interface Week {
  project_id: string; project: string; since: number; until: number; days: WeekDay[];
  done: number; done_before: number; stuck: number; stuck_before: number;
  lead_hours: number | null; lead_hours_before: number | null;
  hands_free: number; hands_free_before: number;
  returned: number; reviewed: number; returned_before: number; reviewed_before: number; reasons: Reason[];
  tokens: number; tokens_before: number; cached: number; cached_before: number; by_role: Named[]; by_step: Named[];
  lessons: Lesson[]; decisions: DecisionPage[];
  improvements: ImprovementMove[]; proposed: number; accepted: number;
  finished: Finished[]; stuck_tasks: Stuck[];
  score: ScoreSum; score_before: ScoreSum; score_by: { agents: ScoreGroup[]; pipelines: ScoreGroup[]; models: ScoreGroup[] };
}
