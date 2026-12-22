import { sandboxReady } from './agents/adapters/duckdock/sandbox.js';
import { pipelineEnds } from './flows/ends.js';
import { mountParts } from './plugins/parts.js';
import { pluginFileRoutes } from './routes/pluginFiles.js';
import { CHAT_EFFORT } from './platform/effort.shared.js';
const ARCHIVE_SWEEP_MS = 3_600_000;
const MAP_SEARCH_SHOWN = 30;
const MAP_SEARCH_BUDGET = 6000;
import { shownServiceConnections } from './services/serviceCommands.js';
import { viewerOf } from './services/connectionOwner.js';
import { products, services } from './services/serviceRegistry.js';
import { flowChartDraw } from './flows/chartCommands.js';
import { projectAnalyse } from './tasks/analysis.js';
import { modelCharts, modelCheck, modelInstall, modelReview, modelToolState, taskChangeMap, taskPlan } from './models/modelCommands.js';
import { taskCodeReach } from './tasks/overlapCommands.js';
import { mapArea, mapBuild, mapDiagram, mapDiff, mapExplain, mapFlows, mapImpact, mapLesson, mapLessonWrite, mapPath, mapSearch, mapSeen, mapStatus, mapTour, projectCodeWhole } from './map/mapCommands.js';
import { startMapUpdates } from './map/mapQueue.js';
import { diagramCreate, diagramsOfTask } from './knowledge/diagramCommands.js';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { taskReport } from './tasks/taskReport.js';
import { processList, processLog, processPoll, processRemove, processRun, processStart, processStop, resumeProcesses, shownProcess } from './processes/processes.js';
import { shownTrigger, watchTriggers } from './tasks/triggers.js';
import './hosting/pullCommands.js';
import './chat/taskOutputs.js';
import './hosting/catchUp.js';
import './notify/snoozeCommands.js';
import './admin/startAtLoginCommands.js';
import './hosting/watchCommands.js';
import { startWatching } from './hosting/watch.js';
import { startPullSync } from './hosting/sync.js';
import { watchReleases } from './tasks/releases.js';
import { newerPrompt, refreshSeededPrompts } from './agents/seededPrompts.js';
import { seedEvidenceKinds } from './flows/evidence.js';
import './flows/evidenceCommands.js';
import './flows/risk.js';
import { shownPlaces } from './places/placeCommands.js';
import { MODEL_PROXY_PATH, modelProxy } from './places/modelProxy.js';
import { reconcilePlaces, watchPlaces } from './places/placeLife.js';
import './flows/rules.js';
import { seedRuleSets } from './flows/ruleCommands.js';
import './flows/taskValues.js';
import './projects/files.js';
import './projects/changes.js';
import './plugins/core/index.js';
import './plugins/runTools.js';
import './plugins/capabilities.js';
import './tasks/taskTools.js';
import './plugins/standard/library.js';
import './agents/registryCommands.js';
import './here/hereCommands.js';
import './plugins/standard/upload.js';
import './admin/measureCommands.js';
import './local/localCommands.js';
import './local/downloadCommands.js';
import { startLocalAtBoot } from './local/serverCommands.js';
import './admin/processCommands.js';
import './admin/contextCommands.js';
import './admin/changeCommands.js';
import './projects/findCommands.js';
import './improve/improvements.js';
import { recoverEvalChecks } from './evals/evalCommands.js';
import { recoverEvalRuns } from './evals/runCommands.js';
import './evals/checkCommands.js';
import './evals/regradeCommands.js';
import './improve/problems.js';
import { IMPROVE_SWEEP_MS, sweepImprovements } from './improve/review.js';
import { THEME_SETTING } from './platform/theme.shared.js';
import { desktopUpdates, keptSettings, settingValue, setupLater } from './settings/config.js';
import { WATCH_MS, environmentRefresh, environmentRemove, environmentSave, environmentStop, shownEnvironment, watchEnvironments } from './projects/environments.js';
import { proposalAccept, proposalList, proposalReject } from './knowledge/proposals.js';
import { gate, peopleRoutes } from './people/access.js';
import { ownRequest } from './people/ownRequest.js';
import { webhookRoutes } from './routes/webhooks.js';
import { openaiRoutes } from './routes/openai.js';
import { projectRoutes } from './routes/projects.js';
import { setupRoutes } from './routes/setup.js';
import { knowledgeRoutes } from './routes/knowledge.js';
import { chatRoutes } from './routes/chat.js';
import { systemRoutes } from './routes/system.js';
import { interfaceRoutes } from './routes/interface.js';
import { HTTP, OPERATOR_MCP_PATH, body, command, noteChange, ownFramesOnly, type Ctx, type Env } from './platform/http.js';
import { arrive, prepareLocalKey, settleOwner, signedBy } from './people/people.ee.js';
import { mayWatch } from './chat/watching.js';
import { recoverDeliveries, watchChatDelivery } from './notify/deliveries.js';
import { watchDigests } from './notify/digest.js';
import { PROJECT_CHANNELS, LEAD_RULES, rulesOf, watchAttention } from './people/attention.js';
import { watchOverlaps } from './tasks/overlapWatch.js';
import { taskAcceptNow, taskAcceptUndo, taskApprove, taskMerged, taskReject, taskUndo, wakeAccepts } from './tasks/reviewCommands.js';
import { taskAcceptReady, taskReadyToAccept } from './tasks/readyBatch.js';
import { shownView, viewRemove, viewSave } from './tasks/viewCommands.js';
import { pipelineDelete, pipelineGraphSave, pipelineLacks, pipelinePublish, pipelineRestore, pipelineVersions } from './flows/pipelineCommands.js';
import { projectStatuses } from './fields/statuses.js';
import { shown } from './tasks/taskView.js';
import { taskActions } from './fields/taskExtensions.js';
import { stepTypeList } from './flows/steps.js';
import { loadPlugins, pluginsDir, shownPlugins } from './plugins/folder.js';
import { watchPlugins } from './plugins/watch.js';
import { wireObservers } from './plugins/hooks.js';
import { pluginSources } from './plugins/manage.js';
import './plugins/settingCommands.js';
import { projectProperties } from './fields/properties.js';
import { Hono } from 'hono';
import { MAX_REQUEST_BYTES } from './fields/uploads.shared.js';
import { timeHosting, type HostingTiming } from './hosting/timing.js';
import { streamSSE } from 'hono/streaming';
import { runtimeInfo } from './agents/adapters/index.js';
import { handleBridge } from './flows/bridge.js';
import { handleOperator } from './chat/operator.js';
import { onEvery } from './platform/bus.js';
import { evidenceKindList, spendToday, listViews, openProposals, listEnvironments, listTriggers, liveProcesses, backupDatabase, getProject, getTask, listAgents, listEvents, listPipelines, listProjects, listTasks } from './db.js';
import { recoverInterrupted } from './flows/recovery.js';
import { recoverChatInputs } from './chat/chatRecovery.js';
import { agentRoute, tick } from './flows/dispatcher.js';
import { idleSteps, mergeOutlook } from './plugins/core/dockSteps.js';
import './tasks/failureFlow.js';
import './flows/tryRun.js';
import './tasks/taskNotes.js';
import './tasks/taskRestart.js';
import './tasks/taskBulk.js';
import './tasks/taskDiscuss.js';
import { opensFolders } from './tasks/openCopy.js';
import { goOnAloneAtStart } from './tasks/autonomy.js';
import { goalsShown, watchGoals } from './chat/goals.js';
import './flows/moveTasks.js';
import './flows/flowRunCommands.js';
import './flows/permissionCommands.js';
import { seedTemplates } from './flows/permissionTemplates.js';
import './flows/groupCommands.js';
import './flows/templateCommands.js';
import './flows/agentTemplates.js';
import './flows/trialCommands.js';
import { taskLearn } from './flows/learning.js';
import { upgradeTaskTypes } from './tasks/taskTypes.js';
import { CommandError, personOf, run } from './platform/command.js';
import { removeFinishedCopies } from './tasks/taskCopies.js';
import { archiveOld, expireOldSnapshots, taskArchive, taskCreate, taskDelete, taskMessage, taskRunFrom, taskSteer, tasksArchiveDone, taskStop, taskUpdate } from './tasks/taskCommands.js';
import { flowChanged, flowOf, flowsInUse, taskRuns, upgradeFlowVersions } from './flows/flow.js';
import { taskDiff } from './platform/git.js';
import { publicConnections, shownLeadPlace } from './agents/connections.js';
import { skillNames } from './db/skillNames.js';
import { tendSkills } from './knowledge/skillCommands.js';
import { publicToolServers } from './agents/toolservers.js';
import { LANGUAGE, m } from './platform/i18n.js';
import { rechunkIfChanged } from './knowledge/chunks.js';
import { startTerms } from './knowledge/terms.js';
import { startEmbeddings } from './knowledge/embeddings.js';
import { checkMachineAtStart } from './admin/setup.js';
import { indexHistoryNow } from './knowledge/history.js';
import { refreshAllDocuments } from './knowledge/documents.js';
const STREAM_PING_MS = 20_000;
const NO_IDLE_TIMEOUT = 0;
export const SERVE_LIMITS = { idleTimeout: NO_IDLE_TIMEOUT, maxRequestBodySize: MAX_REQUEST_BYTES };
const BACKUP_EVERY_MS = 21_600_000;

const fail = (e: unknown) => (e instanceof Error ? e.message : String(e));
async function answered(c: Ctx, status: ContentfulStatusCode, work: () => unknown): Promise<Response> {
  try { return c.json((await work()) as object); }
  catch (e) { return c.json({ error: fail(e) }, status); }
}
const taskWithProject = (id: string) => { const task = getTask(id); const project = task && getProject(task.project_id); return task && project ? { task, project } : undefined; };

function guardedRoutes(app: Hono<Env>): void {
  app.get('/healthz', (c) => c.json({ ok: true }));
  app.get('/readyz', (c) => c.json({ ok: true, projects: listProjects().length }));
  app.use('/api/*', ownRequest);
  app.use('/mcp', ownRequest);
  app.use('/mcp/*', ownRequest);
  app.use('/hooks/*', ownRequest);
  app.use('/v1/*', ownRequest);
  app.use('/api/*', gate);
  app.use('/api/*', noteChange);
  app.use(`${MODEL_PROXY_PATH}/*`, ownRequest);
  app.all(`${MODEL_PROXY_PATH}/:token/*`, modelProxy);
  peopleRoutes(app);
  projectRoutes(app);
  setupRoutes(app);
  knowledgeRoutes(app);
  chatRoutes(app);
  systemRoutes(app);
  webhookRoutes(app);
  openaiRoutes(app);
}

function stateRoute(app: Hono<Env>): void {
  app.get('/api/state', async (c) => {
    const flows = flowsInUse();
    return c.json({
      projects: listProjects().map((p) => ({ ...p, properties: JSON.stringify(projectProperties(p)), statuses: JSON.stringify(projectStatuses(p)), notify: JSON.stringify(rulesOf(p)), idle_steps: idleSteps(p) })), agents: listAgents().map((agent) => ({ ...agent, newer_prompt: newerPrompt(agent), route: agentRoute(agent).map(({ id, name, kind }) => ({ id, name, kind })) })), tasks: listTasks().map((task) => ({ ...shown(task), version_id: flows.tasks[task.id] ?? null })), pipelines: listPipelines().map((p) => ({ ...p, changed: flowChanged(p), start_form: flowOf({ pipeline_id: p.id, run_id: null })?.inputs ?? null, lacks: pipelineLacks(flowOf({ pipeline_id: p.id, run_id: null }) ?? p), ends: pipelineEnds(p) })), flows: flows.versions, task_actions: taskActions(), runtimes: await runtimeInfo(),
      service_connections: shownServiceConnections(viewerOf(c.get('actor'))), spend_today: spendToday(),
      step_types: stepTypeList(LANGUAGE), evidence_kinds: evidenceKindList(), services: services(), products: products(), plugins: shownPlugins(), plugins_folder: pluginsDir(), plugin_sources: pluginSources(), processes: liveProcesses().map(shownProcess), environments: listEnvironments().map(shownEnvironment), triggers: listTriggers().map(shownTrigger), proposals: openProposals().map((p) => ({ id: p.id, task_id: p.task_id })), notice_kinds: LEAD_RULES.map((k) => k.id), notice_channels: PROJECT_CHANNELS, theme: settingValue(THEME_SETTING), chat_model: settingValue('chat_model'), chat_effort: settingValue(CHAT_EFFORT), kept_settings: keptSettings(), setup_later: setupLater(), desktop_updates: desktopUpdates(), connections: publicConnections(), lead_place: shownLeadPlace(), tool_servers: publicToolServers(), views: listViews().map(shownView), places: shownPlaces(), goals: goalsShown(), system_sandbox: sandboxReady(), opens_folders: opensFolders(),
    });
  });
}

function mapRoutes(app: Hono<Env>): void {
  app.post('/api/pipelines', async (c) => command(c, pipelineGraphSave, await c.req.json()));
  app.post('/api/tasks/:id/plan', async (c) => command(c, taskPlan, { ...(await body(c)), task_id: c.req.param('id') }));
  app.get('/api/tasks/:id/change-map', (c) => command(c, taskChangeMap, { task_id: c.req.param('id') }));
  app.get('/api/tasks/:id/code-reach', (c) => command(c, taskCodeReach, { task_id: c.req.param('id') }));
  app.get('/api/projects/:id/code-graph', (c) => command(c, projectCodeWhole, { project_id: c.req.param('id') }));
  app.get('/api/projects/:id/map/status', (c) => command(c, mapStatus, { project_id: c.req.param('id') }));
  app.post('/api/projects/:id/map/build', (c) => command(c, mapBuild, { project_id: c.req.param('id') }));
  app.get('/api/projects/:id/map/search', (c) => command(c, mapSearch, { project_id: c.req.param('id'), query: c.req.query('q') ?? '', limit: MAP_SEARCH_SHOWN, budget: MAP_SEARCH_BUDGET, strong: true }));
  app.get('/api/projects/:id/map/explain', (c) => command(c, mapExplain, { project_id: c.req.param('id'), node: c.req.query('node') ?? '' }));
  app.get('/api/projects/:id/map/area', (c) => command(c, mapArea, { project_id: c.req.param('id'), area: c.req.query('area') ?? '' }));
  app.get('/api/projects/:id/map/flows', (c) => command(c, mapFlows, { project_id: c.req.param('id') }));
  app.post('/api/projects/:id/map/diagram', async (c) => command(c, mapDiagram, { ...(await body(c)), project_id: c.req.param('id') }));
  app.get('/api/projects/:id/map/diff', (c) => command(c, mapDiff, { project_id: c.req.param('id'), ids: true }));
  app.post('/api/projects/:id/map/seen', (c) => command(c, mapSeen, { project_id: c.req.param('id') }));
  app.get('/api/projects/:id/map/path', (c) => command(c, mapPath, { project_id: c.req.param('id'), from: c.req.query('from') ?? '', to: c.req.query('to') ?? '', directed: c.req.query('directed') !== String(false) }));
  app.get('/api/projects/:id/map/impact', (c) => command(c, mapImpact, { project_id: c.req.param('id'), targets: [c.req.query('target') ?? ''], ids: true }));
  app.get('/api/projects/:id/map/tour', (c) => command(c, mapTour, { project_id: c.req.param('id'), goal: c.req.query('goal') ?? undefined, step: c.req.query('step') ? Number(c.req.query('step')) : undefined }));
  app.get('/api/projects/:id/map/lesson', (c) => command(c, mapLesson, { project_id: c.req.param('id'), file: c.req.query('file') ?? '' }));
  app.post('/api/projects/:id/map/lesson', async (c) => command(c, mapLessonWrite, { ...(await body(c)), project_id: c.req.param('id') }));
  app.get('/api/projects/:id/charts', (c) => command(c, modelCharts, { project_id: c.req.param('id') }));
  app.post('/api/projects/:id/analyse', (c) => command(c, projectAnalyse, { project_id: c.req.param('id') }));
  app.post('/api/projects/:id/charts/check', async (c) => command(c, modelReview, { ...(await body(c)), project_id: c.req.param('id') }));
  app.get('/api/models/tool', (c) => command(c, modelToolState, {}));
  app.post('/api/models/install', (c) => command(c, modelInstall, {}));
  app.post('/api/tasks/:id/models/check', async (c) => command(c, modelCheck, { ...(await body(c)), task_id: c.req.param('id') }));
  app.post('/api/pipelines/:id/chart', async (c) => command(c, flowChartDraw, { ...(await body(c)), pipeline_id: c.req.param('id') }));
  app.patch('/api/pipelines/:id', async (c) => command(c, pipelineGraphSave, { ...(await body(c)), id: c.req.param('id') }));
  app.delete('/api/pipelines/:id', (c) => command(c, pipelineDelete, { id: c.req.param('id') }));
}

function workRoutes(app: Hono<Env>): void {
  app.post('/api/projects/:id/views', async (c) => command(c, viewSave, { ...(await body(c)), project_id: c.req.param('id') }));
  app.delete('/api/views/:id', (c) => command(c, viewRemove, { id: c.req.param('id') }));
  app.post('/api/projects/:id/environments', async (c) => command(c, environmentSave, { ...(await body(c)), project_id: c.req.param('id') }));
  app.delete('/api/environments/:id', (c) => command(c, environmentRemove, { id: c.req.param('id') }));
  app.post('/api/environments/:id/refresh', (c) => command(c, environmentRefresh, { id: c.req.param('id') }));
  app.post('/api/environments/:id/stop', (c) => command(c, environmentStop, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/processes', async (c) => command(c, processStart, { ...(await body(c)), task_id: c.req.param('id') }));
  app.post('/api/projects/:id/commands/run', async (c) => command(c, processRun, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/processes/:id/stop', (c) => command(c, processStop, { id: c.req.param('id') }));
  app.get('/api/processes/:id', (c) => command(c, processPoll, { id: c.req.param('id') }));
  app.get('/api/processes/:id/log', (c) => command(c, processLog, { id: c.req.param('id'), ...(c.req.query('offset') ? { offset: Number(c.req.query('offset')) } : {}), ...(c.req.query('limit') ? { limit: Number(c.req.query('limit')) } : {}) }));
  app.delete('/api/processes/:id', (c) => command(c, processRemove, { id: c.req.param('id') }));
  app.get('/api/tasks/:id/processes', (c) => command(c, processList, { task_id: c.req.param('id') }));
  app.get('/api/tasks/:id/proposals', (c) => command(c, proposalList, { task_id: c.req.param('id') }));
  app.get('/api/tasks/:id/diagrams', (c) => command(c, diagramsOfTask, { task_id: c.req.param('id') }));
  app.post('/api/tasks/:id/diagrams', async (c) => { const task = getTask(c.req.param('id')); return command(c, diagramCreate, { ...(await body(c)), task_id: c.req.param('id'), project_id: task?.project_id ?? '' }); });
  app.post('/api/proposals/:id/accept', async (c) => command(c, proposalAccept, { ...(await body(c)), id: c.req.param('id') }));
  app.post('/api/proposals/:id/reject', (c) => command(c, proposalReject, { id: c.req.param('id') }));
  app.post('/api/pipelines/:id/publish', async (c) => command(c, pipelinePublish, { ...(await body(c)), id: c.req.param('id') }));
  app.get('/api/pipelines/:id/versions', (c) => command(c, pipelineVersions, { id: c.req.param('id') }));
  app.post('/api/pipelines/:id/versions/:version/restore', (c) => command(c, pipelineRestore, { id: c.req.param('id'), version: c.req.param('version') }));
}

function taskRoutes(app: Hono<Env>): void {
  app.post('/api/tasks', async (c) => {
    const b = await body(c);
    try {
      return c.json(run(taskCreate, { project_id: b.project_id, title: b.title, description: b.description, pipeline: b.pipeline_id, agent_id: b.agent_id, skills: skillNames(b.skills), ...(Array.isArray(b.pages) ? { pages: b.pages } : {}), ...(b.props && typeof b.props === 'object' ? { props: b.props } : {}), ...(b.kind ? { kind: b.kind } : {}), ...(b.parent_id ? { parent_id: b.parent_id } : {}), ...(b.inputs && typeof b.inputs === 'object' ? { inputs: b.inputs } : {}), ...(b.brief && typeof b.brief === 'object' ? { brief: b.brief } : {}) }, c.get('actor')));
    } catch (e) {
      if (e instanceof CommandError) return c.json({ error: e.code === 'invalid' ? m().taskNeedsProjectAndTitle : e.message }, e.code === 'not_found' ? HTTP.notFound : HTTP.invalid);
      throw e;
    }
  });
  app.patch('/api/tasks/:id', async (c) => {
    const b = await body(c);
    const pick = (k: string) => (typeof b[k] === 'string' ? { [k]: b[k] } : {});
    return command(c, taskUpdate, { id: c.req.param('id'), ...pick('title'), ...pick('description'), ...pick('pipeline_id'), ...(typeof b.pipeline_id === 'string' ? {} : pick('agent_id')), ...(b.status ? { status: String(b.status) } : {}), ...(b.skills !== undefined ? { skills: skillNames(b.skills) } : {}), ...(Array.isArray(b.pages) ? { pages: b.pages } : {}), ...(b.props && typeof b.props === 'object' ? { props: b.props } : {}), ...(Array.isArray(b.needs) ? { needs: b.needs } : {}), ...(Array.isArray(b.criteria) ? { criteria: b.criteria } : {}), ...(b.parent_id !== undefined ? { parent_id: b.parent_id } : {}), ...(b.brief && typeof b.brief === 'object' ? { brief: b.brief } : {}) });
  });
  app.delete('/api/tasks/:id', (c) => command(c, taskDelete, { id: c.req.param('id') }));
  app.get('/api/tasks/:id/runs', (c) => (getTask(c.req.param('id')) ? c.json(taskRuns(c.req.param('id'))) : c.json({ error: m().taskNotFound }, HTTP.notFound)));
  app.get('/api/tasks/:id/events', (c) => c.json(listEvents(c.req.param('id'))));

  app.post('/api/tasks/:id/steer', (c) => command(c, taskSteer, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/message', async (c) => command(c, taskMessage, { id: c.req.param('id'), text: String((await body(c)).text ?? '') }));
  app.post('/api/tasks/:id/run-from', async (c) => command(c, taskRunFrom, { ...(await body(c)), id: c.req.param('id') }));
  app.post('/api/tasks/:id/stop', (c) => command(c, taskStop, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/learn', (c) => command(c, taskLearn, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/archive', async (c) => command(c, taskArchive, { ...(await body(c)), id: c.req.param('id') }));
  app.post('/api/projects/:id/archive-done', (c) => command(c, tasksArchiveDone, { project_id: c.req.param('id') }));

  app.get('/api/tasks/:id/report', (c) => command(c, taskReport, { id: c.req.param('id') }));
  app.get('/api/tasks/:id/diff', async (c) => {
    const found = taskWithProject(c.req.param('id'));
    return found ? answered(c, HTTP.failed, async () => ({ diff: await taskDiff(found.project, found.task) })) : c.json({ error: m().taskNotFound }, HTTP.notFound);
  });
}

function reviewRoutes(app: Hono<Env>): void {
  app.get('/api/tasks/:id/mergeable', async (c) => {
    const found = taskWithProject(c.req.param('id'));
    return found ? answered(c, HTTP.failed, () => mergeOutlook(found.project, found.task)) : c.json({ error: m().taskNotFound }, HTTP.notFound);
  });

  app.post('/api/tasks/:id/approve', async (c) => { const sent = await body(c); return command(c, taskApprove, { id: c.req.param('id'), merge: sent.merge === true, ...(sent.values && typeof sent.values === 'object' ? { values: sent.values } : {}), ...(typeof sent.override === 'string' ? { override: sent.override } : {}), ...(typeof sent.why === 'string' ? { why: sent.why } : {}), undoable: sent.undoable === true }); });
  app.get('/api/projects/:id/ready-tasks', (c) => command(c, taskReadyToAccept, { project_id: c.req.param('id') }));
  app.post('/api/projects/:id/ready-tasks/accept', async (c) => { const sent = await body(c); return command(c, taskAcceptReady, { project_id: c.req.param('id'), ids: Array.isArray(sent.ids) ? sent.ids : [], undoable: sent.undoable === true }); });
  app.post('/api/tasks/:id/accept/undo', (c) => command(c, taskAcceptUndo, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/accept/now', (c) => command(c, taskAcceptNow, { id: c.req.param('id') }));
  app.get('/api/tasks/:id/merged', (c) => command(c, taskMerged, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/undo', (c) => command(c, taskUndo, { id: c.req.param('id') }));
  app.post('/api/tasks/:id/reject', async (c) => command(c, taskReject, { id: c.req.param('id'), comment: String((await body(c)).comment ?? '') }));
}

function liveRoutes(app: Hono<Env>): void {
  app.all('/mcp', handleBridge);
  app.all(OPERATOR_MCP_PATH, handleOperator);
  app.get('/api/stream', (c) =>
    streamSSE(c, async (stream) => {
      const actor = c.get('actor');
      let cut = () => {};
      const cutOff = new Promise<void>((resolve) => { cut = resolve; });
      const leave = actor.kind === 'operator' && actor.person ? arrive(actor.person.id, cut) : undefined;
      const write = (event: object) => { void stream.writeSSE({ data: JSON.stringify(event) }); };
      const viewer = signedBy(personOf(actor));
      const unwatch = onEvery((event) => { if (mayWatch(event, viewer)) write(event.type === 'task' ? { ...event, task: shown(event.task) } : event); });
      const sendPing = () => { void stream.writeSSE({ event: 'ping', data: '' }); };
      sendPing();
      const ping = setInterval(sendPing, STREAM_PING_MS);
      await Promise.race([new Promise<void>((resolve) => stream.onAbort(resolve)), cutOff]);
      clearInterval(ping);
      unwatch();
      leave?.();
    }));
}

export function buildApp(): Hono<Env> {
  const app = new Hono<Env>();
  app.use('*', ownFramesOnly);
  guardedRoutes(app);
  stateRoute(app);
  mapRoutes(app);
  workRoutes(app);
  taskRoutes(app);
  pluginFileRoutes(app);
  reviewRoutes(app);
  liveRoutes(app);
  interfaceRoutes(app);
  return app;
}

function startReading(): Promise<void> {
  rechunkIfChanged();
  startTerms();
  startEmbeddings();
  const machine = checkMachineAtStart();
  indexHistoryNow();
  refreshAllDocuments();
  startMapUpdates();
  return machine;
}
function startPlugins(): void {
  wireObservers();
  mountParts();
}

function resumeAtStart(): void {
  watchPlugins();
  upgradeFlowVersions();
  upgradeTaskTypes();
  watchAttention();
  watchOverlaps();
  watchChatDelivery();
  void watchDigests();
  prepareLocalKey();
  settleOwner();
  recoverInterrupted();
  recoverEvalChecks();
  recoverEvalRuns();
  recoverDeliveries();
  wakeAccepts();
  goOnAloneAtStart();
  watchGoals();
  recoverChatInputs();
  tick();
}

function keepRunning(): void {
  const backup = () => { try { backupDatabase(); } catch (e) { console.error('duckdock backup failed:', fail(e)); } };
  backup();
  setInterval(backup, BACKUP_EVERY_MS).unref();
  archiveOld();
  seedTemplates(m().operator);
  setInterval(archiveOld, ARCHIVE_SWEEP_MS).unref();
  void removeFinishedCopies();
  setInterval(() => void removeFinishedCopies(), ARCHIVE_SWEEP_MS).unref();
  setInterval(tendSkills, ARCHIVE_SWEEP_MS).unref();
  setInterval(sweepImprovements, IMPROVE_SWEEP_MS).unref();
  setInterval(() => void watchEnvironments(), WATCH_MS).unref();
  refreshSeededPrompts();
  seedEvidenceKinds();
  seedRuleSets();
  void watchTriggers();
  startPullSync();
  startWatching();
  watchReleases();
  resumeProcesses();
  startLocalAtBoot();
  watchPlaces();
  void reconcilePlaces().catch(() => undefined);
  expireOldSnapshots();
  setInterval(expireOldSnapshots, ARCHIVE_SWEEP_MS).unref();
}

export interface ServerOptions { hosting?: Partial<HostingTiming> }

export interface Started { read: Promise<void> }

export async function startServices(options: ServerOptions = {}): Promise<Started> {
  timeHosting(options.hosting ?? {});
  const read = startReading();
  startPlugins();
  await loadPlugins();
  resumeAtStart();
  keepRunning();
  return { read };
}
