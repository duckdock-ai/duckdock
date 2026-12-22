import { signedBy } from '../../src/people/people.ee.js';
import { claudeCode, optionsFor, turnsOf } from '../../src/agents/adapters/claude.js';
import { leadSpec } from '../../src/chat/chat.js';
import type { LeadPlace } from '../../src/chat/leadSetup.js';
import { dockTools } from '../../src/chat/leadTools.js';
import { currentConversation, listConnections, setConnection, setSetting, type Project } from '../../src/db.js';
import { toolParts } from '../../src/flows/bridge.js';
import { present } from '../../src/platform/present.shared.js';

export const claudeLead = (): LeadPlace => ({ runtime: claudeCode, connection: present(listConnections()[0], 'connection'), model: '' });

export function leadOptions(project: Project) {
  const conversation = currentConversation(project.id, signedBy());
  const turn = { text: '', images: [] };
  const tools = toolParts(dockTools(project, turn, new AbortController().signal, conversation), false);
  return optionsFor(leadSpec({ project, turn, abort: new AbortController(), conversation, place: claudeLead(), tools }), turnsOf());
}

export function claudeLeadReady(): void {
  const own = present(listConnections().find((c) => c.runtime === 'claude-code'), 'connection');
  setConnection(own.id, { ok: 1, checked: Date.now(), version: 'test' });
  setSetting('chat_connection', own.id);
  setSetting('chat_runtime', 'claude-code');
}
