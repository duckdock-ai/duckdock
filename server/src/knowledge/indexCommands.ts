import { z } from 'zod';
import { getConnection, getProject, updateProject } from '../db.js';
import { CommandError, define, mayManage } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { setEmbedder } from '../settings/config.js';
import { checkEmbedder, embedConnections, embeds, findEmbedders, onThisMachine } from './embeddings.js';
import { allowPictures, DEFAULT_DOCUMENT_GLOBS, documentGlobs, projectDocuments, refreshDocuments, reportOf } from './documents.js';
import { documentParsers } from './documentParsers.js';

const MAX_ID_CHARS = 120;
const missingProject = (): never => { throw new CommandError('not_found', m().projectMissing); };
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

const MAX_GLOBS = 40;
const MAX_GLOB_CHARS = 200;
export const knowledgeDocuments = define({
  name: 'knowledge.documents',
  effect: 'write',
  description: `Choose which files of the project's repository agents can search as knowledge, or stop it: globs relative to the root of the repository (default ${DEFAULT_DOCUMENT_GLOBS.join(', ')}), an empty list turns it off. The files stay in the repository and are read from the main branch; AGENTS.md and CLAUDE.md are never taken, agents get them as rules. Every format DuckDock has a reader for is indexed: text, PDF, Word, Excel, CSV, PowerPoint, HTML and pictures, whose pictures and scanned pages the pictures service model reads once when one is chosen; knowledge.documents_list shows what was indexed and what was skipped and why.`,
  input: z.object({ project_id: z.string(), globs: z.array(z.string().trim().min(1).max(MAX_GLOB_CHARS)).max(MAX_GLOBS) }),
  run: async ({ project_id, globs }, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    if (!getProject(project_id)) missingProject();
    updateProject(project_id, { knowledge_globs: JSON.stringify([...new Set(globs)]) });
    await refreshDocuments(project_id);
    return { globs, documents: projectDocuments(project_id).length };
  },
});

export const knowledgeDocumentsList = define({
  name: 'knowledge.documents_list',
  effect: 'read',
  description: 'The repository documents of a project that agents search: the globs, the formats DuckDock reads, and every matching file with its state (indexed, or skipped with the reason: no text in a scanned PDF or a picture that was not read, encrypted, too large, unreadable, empty), its pages and size, and how it was read: its parts, the pictures and scanned pages a model read, what was left out and why (small, format, limit, large, hidden, outside: a picture the page only links to, off: no model reads pictures, budget, failed, waiting: more pictures than the cap, with the estimated price, until a person allows it with knowledge.document_read).',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => listedDocuments(project_id),
});
function listedDocuments(projectId: string) {
  const project = getProject(projectId) ?? missingProject();
  return { globs: documentGlobs(project), defaults: DEFAULT_DOCUMENT_GLOBS, formats: documentParsers().map((p) => ({ id: p.id, name: p.name, extensions: p.extensions })), documents: projectDocuments(projectId).map((item) => ({ path: item.ref, format: item.format, state: item.state, reason: item.reason, detail: item.detail, pages: item.pages, chars: item.chars, indexed: item.indexed, report: reportOf(item) })) };
}

export const knowledgeDocumentRead = define({
  name: 'knowledge.document_read',
  effect: 'write',
  lead: 'ask',
  description: 'Allow the pictures service model to read every picture and scanned page of one repository document that waits because it has more than knowledge_pictures_cap of them; knowledge.documents_list shows such a document with its estimated price. The reading is paid model work and starts at once; the document is searched with what was read when it ends.',
  input: z.object({ project_id: z.string(), path: z.string().trim().min(1) }),
  run: async ({ project_id, path }, actor) => {
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    if (!getProject(project_id)) missingProject();
    const report = allowPictures(project_id, path);
    if (!report?.waiting) throw new CommandError('invalid', m().documentNotWaiting);
    void refreshDocuments(project_id);
    return { pictures: report.waiting.pictures, dollars: report.waiting.dollars };
  },
});
