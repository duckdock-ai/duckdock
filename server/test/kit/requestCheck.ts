import { z } from 'zod';
import { createConnection, deleteConnection, forgetSettingsStartingWith, getSetting, setConnection, setSetting } from '../../src/db.js';
import { serviceKeys } from '../../src/settings/serviceRoles.shared.js';
import { fakeServer } from './server.js';

const SMALL = 'request-check-model';
const KEYS = serviceKeys('requests');
const asked = z.object({ model: z.string(), system: z.string(), messages: z.array(z.object({ content: z.string() })) });
const QUOTED = /<quoted_as_request>\n([\s\S]*)\n<\/quoted_as_request>/;

export interface RequestCheck { quoted: string[]; stop: () => Promise<void> }

export type CheckAnswer = 'yes' | 'no' | 'fails';

export function fakeRequestCheck(answer: (words: string) => CheckAnswer): RequestCheck {
  const quoted: string[] = [];
  const model = fakeServer(async (request) => {
    if (new URL(request.url).pathname === '/v1/models') return Response.json({ data: [{ type: 'model', id: SMALL, display_name: 'Small', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: SMALL, last_id: SMALL });
    const body = asked.parse(await request.json());
    const words = QUOTED.exec(body.messages[0]?.content ?? '')?.[1] ?? '';
    quoted.push(words);
    const said = answer(words);
    if (said === 'fails') return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'refused' } }, { status: 400 });
    return Response.json({ id: 'm', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: `The message ${said === 'yes' ? 'asks' : 'does not ask'} the agent to act.\n${said === 'yes' ? 'request' : 'wish'}` }], usage: { input_tokens: 200, output_tokens: 1 } });
  });
  const before = [KEYS.model, KEYS.connection].map((key) => [key, getSetting(key)] as const);
  const endpoint = createConnection({ name: 'Request check', runtime: 'claude-code', auth: 'endpoint', base_url: model.url });
  setConnection(endpoint.id, { ok: 1, checked: Date.now() });
  setSetting(KEYS.model, SMALL);
  setSetting(KEYS.connection, endpoint.id);
  return {
    quoted,
    stop: async () => {
      await model.stop();
      deleteConnection(endpoint.id);
      for (const [key, value] of before) {
        if (value === undefined) forgetSettingsStartingWith(key);
        else setSetting(key, value);
      }
    },
  };
}
