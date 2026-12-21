import type { Hono } from 'hono';
import { notices } from '../people/attention.js';
import { personKey } from '../people/notifySettings.js';
import { notifySave, notifySettings, notifyTest } from '../notify/notifyCommands.js';
import { digestSend, digestToday } from '../notify/digest.js';
import { reportWeek } from '../notify/week.js';
import { reportState } from '../notify/projectState.js';
import { chatBusy, personConversation } from '../chat/chat.js';
import { signedBy } from '../people/people.ee.js';
import { conversationRemember } from '../chat/remember.js';
import { personNoteAdd, personNoteRemove, personNotesList } from '../chat/personNotes.js';
import { chatRestore, chatRetry, chatRewind, conversationFork } from '../chat/branch.js';
import { chatAside, chatAsideDismiss } from '../chat/aside.js';
import { contextOf } from '../chat/context.js';
import { draftDiscard, draftSave } from '../chat/drafts.js';
import { proposalRun } from '../chat/proposals.js';
import { chatCompact, chatDismiss, chatAnswer, chatClear, chatDecide, chatResolveUnknown, chatSend, chatSendNow, chatStop, chatUnqueue, conversationDelete, conversationMove, conversationOpen, conversationUpdate, noticeRead } from '../chat/chatCommands.js';
import { CommandError, personOf, run } from '../platform/command.js';
import { taskTalk, taskThread } from '../chat/taskThread.js';
import { conversationShown } from '../chat/chatShown.js';
import { currentConversation, listConversations, listProjects, personWrote } from '../db.js';
import { HTTP, body, command, type Env } from '../platform/http.js';

export function chatRoutes(app: Hono<Env>): void {
  app.get('/api/projects/:id/chat', (c) => c.json(conversationShown(personConversation(c.req.param('id'), personOf(c.get('actor'))), c.get('actor'))));
  app.get('/api/tasks/:id/thread', (c) => command(c, taskThread, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/talk', async (c) => command(c, taskTalk, { ...(await body(c)), id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/aside', async (c) => command(c, chatAside, { ...(await body(c)), project_id: c.req.param('id') }));
  app.delete('/api/projects/:id/chat/aside/:aid', (c) => command(c, chatAsideDismiss, { project_id: c.req.param('id'), id: c.req.param('aid') }));
  app.post('/api/projects/:id/chat/compact', async (c) => command(c, chatCompact, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/rewind', async (c) => command(c, chatRewind, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/retry', (c) => command(c, chatRetry, { project_id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/restore', (c) => command(c, chatRestore, { project_id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/fork', async (c) => command(c, conversationFork, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/queue/:qid/now', (c) => command(c, chatSendNow, { project_id: c.req.param('id'), id: c.req.param('qid') }));
  app.delete('/api/projects/:id/chat/queue/:qid', (c) => command(c, chatUnqueue, { project_id: c.req.param('id'), id: c.req.param('qid') }));
  app.post('/api/projects/:id/chat', async (c) => command(c, chatSend, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/answer', async (c) => command(c, chatAnswer, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/projects/:id/drafts/:draft/save', async (c) => command(c, draftSave, { ...(await body(c)), project_id: c.req.param('id'), id: c.req.param('draft') }));
  app.post('/api/projects/:id/drafts/:draft/discard', async (c) => command(c, draftDiscard, { project_id: c.req.param('id'), id: c.req.param('draft') }));
  app.post('/api/projects/:id/chat/dismiss', async (c) => command(c, chatDismiss, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/projects/:id/chat/decide', async (c) => {
    try { return c.json(await run(chatDecide, { ...(await body(c)), project_id: c.req.param('id') }, c.get('actor'))); }
    catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, e instanceof CommandError && e.code === 'conflict' ? HTTP.conflict : HTTP.invalid); }
  });
  app.post('/api/projects/:id/chat/proposals/:mid/run', async (c) => command(c, proposalRun, { ...(await body(c)), project_id: c.req.param('id'), message_id: c.req.param('mid') }));
  app.post('/api/projects/:id/chat/unknown/:input', async (c) => command(c, chatResolveUnknown, { ...(await body(c)), project_id: c.req.param('id'), input_id: c.req.param('input') }));
  app.post('/api/projects/:id/chat/stop', (c) => command(c, chatStop, { project_id: c.req.param('id') }));
  app.delete('/api/projects/:id/chat', (c) => command(c, chatClear, { project_id: c.req.param('id') }));

  app.get('/api/projects/:id/conversations', (c) => {
    const person = signedBy(personOf(c.get('actor')));
    const open = currentConversation(c.req.param('id'), person);
    return c.json({ current: open.id, busy: chatBusy(open.id), list: listConversations(c.req.param('id'), person, c.req.query('q') ?? '').map(({ session_id: _s, ...x }) => ({ ...x, mine: x.person_id === person, context: contextOf({ ...x, session_id: _s }) })) });
  });
  app.get('/api/conversations/recent', (c) => {
    const person = signedBy(personOf(c.get('actor')));
    const recent = listProjects().flatMap((project) => {
      const open = currentConversation(project.id, person).id;
      return listConversations(project.id, person).filter((x) => !x.task_id && !x.archived && personWrote(x.id)).map((x) => ({ id: x.id, project_id: project.id, title: x.title, updated: x.updated, messages: x.messages, mine: x.person_id === person, shared: x.shared, current: x.id === open, busy: chatBusy(x.id) }));
    });
    return c.json(recent.sort((a, b) => b.updated - a.updated));
  });
  app.post('/api/projects/:id/conversations/:cid/open', (c) => command(c, conversationOpen, { project_id: c.req.param('id'), id: c.req.param('cid') }));
  app.post('/api/conversations/:cid/remember', (c) => command(c, conversationRemember, { id: c.req.param('cid') }));
  app.get('/api/person/notes', (c) => command(c, personNotesList, {}));
  app.post('/api/person/notes', async (c) => command(c, personNoteAdd, await body(c)));
  app.delete('/api/person/notes', async (c) => command(c, personNoteRemove, await body(c)));
  app.patch('/api/conversations/:cid', async (c) => command(c, conversationUpdate, { ...(await body(c)), id: c.req.param('cid') }));
  app.delete('/api/conversations/:cid', (c) => command(c, conversationDelete, { id: c.req.param('cid') }));
  app.post('/api/conversations/:cid/move', async (c) => command(c, conversationMove, { ...(await body(c)), id: c.req.param('cid') }));

  app.get('/api/person/notify', (c) => command(c, notifySettings, {}));
  app.patch('/api/person/notify', async (c) => command(c, notifySave, await body(c)));
  app.post('/api/person/notify/test', (c) => command(c, notifyTest, {}));
  app.get('/api/digest', (c) => command(c, digestToday, {}));
  app.post('/api/digest/send', (c) => command(c, digestSend, {}));
  app.get('/api/projects/:id/week', (c) => command(c, reportWeek, { project_id: c.req.param('id'), weeks_ago: c.req.query('weeks_ago') ?? 0 }));
  app.get('/api/projects/:id/state', (c) => command(c, reportState, { project_id: c.req.param('id'), parts: c.req.query('parts')?.split(',') }));
  app.get('/api/notices', (c) => c.json(notices(personKey(personOf(c.get('actor'))))));
  app.post('/api/notices/read', async (c) => command(c, noticeRead, await body(c)));
}
