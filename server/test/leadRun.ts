import { claudeCode, optionsFor } from '../src/agents/adapters/claude.js';
import { leadSpec } from '../src/chat/chat.js';
import type { LeadPlace } from '../src/chat/leadSetup.js';
import { dockTools } from '../src/chat/leadTools.js';
import { currentConversation, listConnections, setConnection, type Project } from '../src/db.js';
import { toolParts } from '../src/flows/bridge.js';
import { present } from '../src/platform/present.shared.js';

export const claudeLead = (): LeadPlace => ({ runtime: claudeCode, connection: present(listConnections()[0], 'connection'), model: '' });

export function leadOptions(project: Project) {
  const conversation = currentConversation(project.id);
  const turn = { text: '', images: [] };
  const tools = toolParts(dockTools(project, turn, new AbortController().signal, conversation), false);
  return optionsFor(leadSpec({ project, turn, abort: new AbortController(), conversation, place: claudeLead(), tools }), { seen: new Set(), noticed: false });
}

export function claudeLeadReady(): void {
  const own = present(listConnections().find((c) => c.runtime === 'claude-code'), 'connection');
  setConnection(own.id, { ok: 1, checked: Date.now(), version: 'test' });
}
