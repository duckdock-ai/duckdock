import { worded, type ActionField, type RunWatch, type ServiceAction, type ServiceSpec } from '../services.shared.js';
import { base, commitMessage, head, headSha, note, number, out, ref, text, title, token, yesNo } from './fields.js';

const project: ActionField = { id: 'project', required: true, whole: true, list: 'projects', words: worded({ label: 'Project', hint: 'The project path or its id', example: 'group/name' }, { label: 'Проект', hint: 'Путь проекта или его id', example: 'group/name' }) };
export const GITLAB_COM = 'https://gitlab.com';
export const DUCKDOCK_GITLAB_REDIRECT = 'https://duckdock.ai/oauth/gitlab';
const PIPELINES = worded('Pipelines', 'Pipelines');
const ISSUES = worded('Issues', 'Issues');
const MERGES = worded('Merge requests', 'Merge requests');
const CREATED = [out('iid', 'Number', 'Номер'), out('web_url', 'Link', 'Ссылка')];
const HAPPENED = [...CREATED, out('title', 'Title', 'Заголовок'), out('description', 'Text', 'Текст'), out('author.username', 'Author', 'Автор')];
const START: Pick<ServiceAction, 'method' | 'path' | 'fields'> = { method: 'POST', path: '/api/v4/projects/{project}/pipeline?ref={ref}', fields: [project, ref] };
const RUNS: RunWatch = { path: '/api/v4/projects/{project}/pipelines?ref={ref}&source=api&per_page=10', items: '', whole: ['project'], created: 'created_at', done: { key: 'status', among: ['success', 'failed', 'canceled', 'skipped'] }, passed: { key: 'status', equals: 'success' }, link: 'web_url' };

export const gitlab: ServiceSpec = {
  id: 'gitlab', category: 'code', about: { en: 'Issues, merge requests and pipeline events', ru: 'Задачи, merge request и события конвейеров' }, name: 'GitLab', icon: 'gitlab', popular: false, site: 'https://gitlab.com/-/user_settings/personal_access_tokens', fields: [{ key: 'site', placeholder: GITLAB_COM, fallback: GITLAB_COM }, token],
  auth: { kind: 'headers', headers: { 'private-token': '{token}' } }, test: { method: 'GET', url: '{site}/api/v4/user', account: 'username' },
  device: { codeUrl: '{site}/oauth/authorize_device', tokenUrl: '{site}/oauth/token', scope: 'api read_repository write_repository read_user', page: '{site}/oauth/device', redirect: DUCKDOCK_GITLAB_REDIRECT, fields: [{ key: 'site', placeholder: GITLAB_COM, fallback: GITLAB_COM }, { key: 'client_id' }] },
  lists: [
    { id: 'projects', path: '/api/v4/projects?membership=true&per_page=100&order_by=last_activity_at', items: '', value: 'path_with_namespace', label: 'path_with_namespace' },
    { id: 'refs', path: '/api/v4/projects/{project}/repository/branches?per_page=100', items: '', value: 'name', label: 'name', needs: ['project'], whole: ['project'] },
  ],
  events: [
    { id: 'issue', name: worded('New issue', 'Новый issue'), path: '/api/v4/projects/{project}/issues?order_by=created_at&sort=desc&per_page=30', items: '', key: 'id', whole: ['project'], fields: [project], outputs: HAPPENED },
    { id: 'merge_request', name: worded('New merge request', 'Новый merge request'), path: '/api/v4/projects/{project}/merge_requests?order_by=created_at&sort=desc&per_page=30', items: '', key: 'id', whole: ['project'], fields: [project], outputs: [...HAPPENED, out('source_branch', 'From branch', 'Из ветки')] },
  ],
  actions: [
    { id: 'pipeline', group: PIPELINES, outputs: [out('id', 'Pipeline id', 'Id pipeline'), out('web_url', 'Link', 'Ссылка')], name: worded('Run a pipeline', 'Запустить pipeline'), ...START },
    { id: 'pipeline_wait', group: PIPELINES, name: worded('Run a pipeline and wait for its result', 'Запустить pipeline и дождаться итога'), ...START, watch: RUNS },
    { id: 'comment', group: MERGES, name: worded('Comment on a merge request', 'Комментарий в merge request'), method: 'POST', path: '/api/v4/projects/{project}/merge_requests/{number}/notes', body: '{"body":"{text}"}', fields: [project, number, text] },
    { id: 'issue', group: ISSUES, outputs: CREATED, name: worded('Create an issue', 'Создать issue'), method: 'POST', path: '/api/v4/projects/{project}/issues', body: '{"title":"{title}","description":"{text}"}', fields: [project, title, note] },
    { id: 'issue_comment', group: ISSUES, name: worded('Comment on an issue', 'Комментарий в issue'), method: 'POST', path: '/api/v4/projects/{project}/issues/{number}/notes', body: '{"body":"{text}"}', fields: [project, number, text] },
    { id: 'merge_request', group: MERGES, outputs: CREATED, name: worded('Open a merge request', 'Открыть merge request'), method: 'POST', path: '/api/v4/projects/{project}/merge_requests', body: '{"source_branch":"{head}","target_branch":"{base}","title":"{title}","description":"{text}"}', fields: [project, title, head, base, note] },
    { id: 'merge', group: MERGES, effect: 'write', outputs: [out('merge_commit_sha', 'Merge commit', 'Коммит слияния'), out('web_url', 'Link', 'Ссылка')], name: worded('Merge a merge request', 'Слить merge request'), method: 'PUT', path: '/api/v4/projects/{project}/merge_requests/{number}/merge', body: '{"squash":"{squash}","should_remove_source_branch":"{remove_branch}","merge_commit_message":"{commit_message}","squash_commit_message":"{commit_message}","sha":"{sha}"}', fields: [project, number, yesNo('squash', 'Squash into one commit', 'Сжать в один коммит'), yesNo('remove_branch', 'Delete the source branch', 'Удалить исходную ветку'), commitMessage, headSha] },
  ],
};
