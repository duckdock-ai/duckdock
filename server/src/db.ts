import { m } from './platform/i18n.js';
import { createAgent, listAgents } from './db/agents.js';
import { promptHash } from './agents/seeds.js';
import { whenOpened } from './db/open.js';

export { newId } from './db/core.js';
export { openDatabase } from './db/open.js';
export { NEWER_DATA_EXIT, NewerData } from './db/migrate.js';
export * from './db/types.js';
export * from './db/transfer.js';
export * from './db/settings.js';
export * from './db/plans.js';
export * from './db/statecharts.js';
export * from './db/chat.js';
export * from './db/chatInputs.js';
export * from './db/projects.js';
export * from './db/memory.js';
export * from './db/chunks.js';
export * from './db/map.js';
export * from './db/connections.js';
export * from './db/places.js';
export * from './db/services.js';
export * from './db/agents.js';
export * from './db/pipelines.js';
export * from './db/tasks.js';
export * from './db/runs.js';
export * from './db/skillChanges.js';
export * from './db/skillUsage.js';
export * from './db/notices.js';
export * from './db/people.js';
export * from './db/notify.js';
export * from './db/deliveries.js';
export * from './db/taskExt.js';
export * from './db/pluginState.js';
export * from './db/agentSessions.js';
export * from './db/flows.js';
export * from './db/trials.js';
export * from './db/views.js';
export * from './db/proposals.js';
export * from './db/environments.js';
export * from './db/triggers.js';
export * from './db/goals.js';
export * from './db/webhooks.js';
export * from './db/apiTokens.js';
export * from './db/processes.js';
export * from './db/improvements.js';
export * from './db/evals.js';
export * from './db/problems.js';
export * from './db/signals.js';
export * from './db/reports.js';
export * from './db/here.js';
export * from './db/evidence.js';
export * from './db/decisions.js';
export * from './db/rules.js';
export * from './db/permissions.js';

export * from './db/pulls.js';
export * from './db/pullWatches.js';
export * from './db/snoozes.js';
export * from './db/changes.js';
export * from './db/find.js';

const CODER_TURNS = 80;
const READER_TURNS = 40;

function seedStarters(): void {
  if (!listAgents().length) {
    createAgent({ name: 'Coder', about: m().seedAbout.coder, role: 'coder', look: 'coder', runtime: '', browser: 1, max_turns: CODER_TURNS, prompt: m().seedCoder, seed: 'coder', seed_hash: promptHash(m().seedCoder) });
    createAgent({ name: 'Reviewer', about: m().seedAbout.reviewer, read_only: 1, role: 'reviewer', look: 'reviewer', runtime: '', max_turns: READER_TURNS, prompt: m().seedReviewer, seed: 'reviewer', seed_hash: promptHash(m().seedReviewer) });
    createAgent({ name: 'Researcher', about: m().seedAbout.researcher, read_only: 1, role: 'researcher', look: 'researcher', runtime: '', max_turns: READER_TURNS, prompt: m().seedResearcher, seed: 'researcher', seed_hash: promptHash(m().seedResearcher) });
  }
}

whenOpened(seedStarters);
