import { z } from 'zod';
import { getConnection } from '../db.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { setEmbedder } from '../settings/config.js';
import { checkEmbedder, embedConnections, embeds, findEmbedders, onThisMachine } from './embeddings.js';

const MAX_ID_CHARS = 120;
const sendsOutside = (connectionId: string) => { const c = getConnection(connectionId); return !!c && !onThisMachine(c.base_url); };

export const knowledgeVectors = define({
  name: 'knowledge.vectors',
  effect: 'write',
  grants: (input: { connection_id: string }) => sendsOutside(input.connection_id),
  description: 'Turn search by meaning on or off: connection_id is a connection that speaks the OpenAI API (knowledge.embedders lists them and says which run on this machine), model a model it serves that turns text into vectors (bge-m3 finds text written in another language than the question). The model gets one real request before anything is saved. A connection that is not on this machine receives the text of the knowledge. Empty connection_id turns search by meaning off.',
  input: z.object({ connection_id: z.string().trim().max(MAX_ID_CHARS), model: z.string().trim().max(MAX_ID_CHARS).default('') }),
  run: async ({ connection_id, model }, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    if (!connection_id) { setEmbedder('', ''); return { on: false, dimensions: 0 }; }
    const connection = getConnection(connection_id);
    if (!connection) throw new CommandError('not_found', m().connectionNotFound);
    if (!embeds(connection)) throw new CommandError('invalid', m().vectorsNeedOpenAiApi);
    if (!model) throw new CommandError('invalid', m().vectorsNeedModel);
    const checked = await checkEmbedder({ connectionId: connection_id, model });
    if (!checked.ok) throw new CommandError('invalid', m().vectorsCheckFailed(checked.error));
    setEmbedder(connection_id, model);
    return { on: true, dimensions: checked.dimensions };
  },
});

export const knowledgeEmbedders = define({
  name: 'knowledge.embedders',
  effect: 'read',
  description: 'The connections that can turn knowledge into vectors, with whether each runs on this machine; with connection_id, the models that connection serves for vectors.',
  input: z.object({ connection_id: z.string().trim().max(MAX_ID_CHARS).default('') }),
  run: async ({ connection_id }) => ({ connections: embedConnections(), found: connection_id ? await findEmbedders(connection_id) : null }),
});
