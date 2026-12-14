import { addDecision, listMemory, saveMemory, setDecisionPage, type Decision, type DecisionKind, type DeciderKind, type MemoryEntry, type Task } from '../db.js';
import type { Actor } from '../platform/command.js';
import { machineOwner } from '../people/people.ee.js';
import { m } from '../platform/i18n.js';
import { announce } from '../platform/bus.js';
import { taskEvidence } from '../flows/evidenceCommands.js';
import { NO_GATE, unmetOf, type Gate } from '../flows/gate.js';
import { wouldRun } from '../flows/rules.js';
import { announce as told } from '../platform/lifecycle.js';
import type { EvidenceShown } from '../flows/evidence.js';

export interface Decided { task: Task; kind: DecisionKind; actor: Actor; why?: string; gate?: Gate }

const SHORT_HEAD = 7;
const APPROVE = 'task.approve';
const deciderOf = (actor: Actor): { kind: DeciderKind; name: string; ruleId: string | null } => {
  if (actor.kind === 'rule') return { kind: 'rule', name: m().ruleDecider(actor.name, actor.by), ruleId: actor.ruleId };
  if (actor.kind === 'lead') return { kind: 'lead', name: actor.behalf?.name ?? m().chatAgentName, ruleId: null };
  if (actor.kind === 'agent') return { kind: 'person', name: actor.name, ruleId: null };
  return { kind: 'person', name: actor.person?.name ?? (actor.kind === 'external' ? actor.name : machineOwner().name), ruleId: null };
};

const evidenceLine = (one: EvidenceShown): string => {
  const open = one.open !== null ? `, ${m().decisionOpen(one.open)}` : '';
  const head = one.head ? ` ${m().decisionOn(one.head.slice(0, SHORT_HEAD))}` : '';
  return `- ${m().evidenceKindName(one.kind, one.name)}: ${m().evidenceStateWord[one.state]}${open}${head}`;
};

function decisionsArea(projectId: string): MemoryEntry {
  const title = m().decisionsArea;
  return listMemory(projectId).find((page) => page.kind === 'area' && page.title === title)
    ?? saveMemory({ project_id: projectId, kind: 'area', title, body: m().decisionsAreaAbout, author: 'DuckDock', origin: 'dock' });
}

function pageBody(decided: Decided, evidence: EvidenceShown[], decider: string): string {
  const { task, kind, why, gate } = decided;
  const unmet = gate ? unmetOf(gate) : [];
  return [
    `**${m().decisionWhat}:** ${m().decisionKindWord[kind]} — ${task.title}`,
    `**${m().decisionWho}:** ${decider}`,
    why ? `**${m().decisionWhy}:** ${why}` : '',
    evidence.length ? `**${m().decisionEvidence}:**\n${evidence.map(evidenceLine).join('\n')}` : '',
    unmet.length ? `**${m().decisionUnmet}:**\n${unmet.map((check) => `- ${check.left} ${check.operator} ${check.right} (${check.value || '—'})`).join('\n')}` : '',
    gate?.holds.length ? `**${m().decisionHolds}:**\n${gate.holds.map((hold) => `- ${m().heldBy(hold.by, hold.why)}`).join('\n')}` : '',
    `**${m().decisionTask}:** ${task.title} [${task.id}]`,
  ].filter(Boolean).join('\n\n');
}

export function logDecision(decided: Decided): Decision {
  const { task, kind, actor, why = '', gate = NO_GATE } = decided;
  const decider = deciderOf(actor);
  const evidence = taskEvidence(task);
  const row = addDecision({ project_id: task.project_id, task_id: task.id, task_title: task.title, kind, decider_kind: decider.kind, decider: decider.name, rule_id: decider.ruleId, would: JSON.stringify(decider.kind === 'person' && (kind === 'accepted' || kind === 'overridden') ? wouldRun(task, APPROVE) : []), why, evidence: JSON.stringify(evidence), gate: JSON.stringify(gate), page_id: null });
  told('decisionMade', { taskId: task.id, kind, decider: decider.name, by: decider.kind });
  const kept = decider.kind === 'person' && ((kind === 'accepted' && why) || kind === 'overridden');
  if (!kept) { announce({ type: 'state' }); return row; }
  const area = decisionsArea(task.project_id);
  const page = saveMemory({ project_id: task.project_id, kind: 'decision', title: m().decisionPageTitle(m().decisionKindWord[kind], task.title), body: pageBody(decided, evidence, decider.name), parent_id: area.id, author: decider.name, origin: 'person', from: { task_id: task.id } });
  setDecisionPage(row.id, page.id);
  announce({ type: 'state' });
  return { ...row, page_id: page.id };
}
