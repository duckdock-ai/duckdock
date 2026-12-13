import { standardRoute } from './steps.js';
import { STEP } from '../shapes/steps.shared.js';
import { createAgent, createPipeline, getPipeline, getSetting, listAgents, newId, setSetting, type Pipeline, type StageKind } from '../db.js';
import { publishFlow } from './flow.js';
import { toEdges } from './pipelineCommands.js';
import { getLanguage, m } from '../platform/i18n.js';

export interface AgentSeed { name: string; about: string; read_only?: number; role: string; prompt: string; max_turns: number }
const CODER_TURNS = 80;
const REVIEWER_TURNS = 40;
const coderSeed = (): AgentSeed => ({ name: 'Coder', about: m().seedAbout.coder, role: 'coder', max_turns: CODER_TURNS, prompt: m().seedCoder });
const reviewerSeed = (): AgentSeed => ({ name: 'Reviewer', about: m().seedAbout.reviewer, read_only: 1, role: 'reviewer', max_turns: REVIEWER_TURNS, prompt: m().seedReviewer });

type SeedKey = 'coder' | 'reviewer';
interface StarterStage { name: string; agent: SeedKey; kind: StageKind }
interface StarterText { name: string; description: string; purpose: string; stages: StarterStage[] }
const chainRu: StarterStage[] = [
  { name: 'Реализация', agent: 'coder', kind: STEP.work },
  { name: 'Код-ревью', agent: 'reviewer', kind: STEP.review },
];
const chainEn: StarterStage[] = [
  { name: 'Build', agent: 'coder', kind: STEP.work },
  { name: 'Code review', agent: 'reviewer', kind: STEP.review },
];
const STARTER_TEXT = {
  ru: { name: 'Обычная задача', description: 'Исполнитель делает, проверка проекта, ревьюер проверяет, человек принимает. Подходит любому языку.', purpose: 'Фича, изменение поведения, исправление бага — любая работа с кодом, где нужен второй взгляд. Берётся, когда нет причины взять другой.', stages: chainRu },
  en: { name: 'Regular task', description: 'A worker builds, the project check runs, a reviewer checks, a person accepts. Fits any language.', purpose: 'A feature, a change of behaviour, a bug fix: any work on code that deserves a second look. Taken when there is no reason to take another.', stages: chainEn },
} satisfies Record<'ru' | 'en', StarterText>;
const STARTER_KEY = 'starter_pipeline:standard';

function makeStarter(): Pipeline {
  const text = STARTER_TEXT[getLanguage()];
  const seeds: Record<SeedKey, AgentSeed> = { coder: coderSeed(), reviewer: reviewerSeed() };
  const existing = listAgents();
  const agentOf = (key: SeedKey) => (existing.find((a) => a.name === seeds[key].name) ?? createAgent({ ...seeds[key], runtime: 'claude-code', look: key })).id;
  const stages = standardRoute(text.stages.map((s) => ({ id: newId(), name: s.name, kind: s.kind, agent_id: agentOf(s.agent) })), newId, m().stepNames);
  const made = createPipeline({ name: text.name, purpose: text.purpose, stages, edges: toEdges(stages.map(() => ({})), stages) });
  publishFlow(made.id, '');
  return getPipeline(made.id) ?? made;
}

export function starterPipeline(): Pipeline {
  const kept = getPipeline(getSetting(STARTER_KEY) ?? null);
  if (kept) return kept;
  const made = makeStarter();
  setSetting(STARTER_KEY, made.id);
  return made;
}
