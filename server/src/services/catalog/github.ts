import { GITHUB_API } from '../hostApps.js';
import { worded, type ActionField, type RunWatch, type ServiceAction, type ServiceSpec } from '../services.shared.js';
import { base, bearer, branchName, commitMessage, commitTitle, head, headSha, LINK, note, number, out, ref, text, title, token, yesNo } from './fields.js';

const repo: ActionField = { id: 'repo', required: true, list: 'repos', words: worded({ label: 'Repository', hint: 'owner/name', example: 'owner/name' }, { label: 'Репозиторий', hint: 'владелец/имя', example: 'owner/name' }) };
const workflow: ActionField = { id: 'workflow', required: true, list: 'workflows', words: worded({ label: 'Workflow', hint: 'The workflow file name or its id', example: 'deploy.yml' }, { label: 'Workflow', hint: 'Имя файла workflow или его id', example: 'deploy.yml' }) };
const label: ActionField = { id: 'label', required: true, words: worded({ label: 'Label', example: 'bug' }, { label: 'Метка', example: 'bug' }) };
const tag: ActionField = { id: 'tag', required: true, words: worded({ label: 'Release tag', example: 'v1.2.0' }, { label: 'Метка релиза', example: 'v1.2.0' }) };
const ISSUES = worded('Issues', 'Issues');
const PULLS = worded('Pull requests', 'Pull requests');
const RUNS_GROUP = worded('Workflows', 'Workflows');
const RELEASES = worded('Releases', 'Релизы');
const NUMBER = out('number', 'Number', 'Номер');
const TITLE = out('title', 'Title', 'Заголовок');
const AUTHOR = out('user.login', 'Author', 'Автор');
const how: ActionField = { id: 'how', words: worded({ label: 'How to merge' }, { label: 'Как сливать' }), choices: [{ value: 'merge', words: worded('Merge commit', 'Коммит слияния') }, { value: 'squash', words: worded('Squash into one commit', 'Сжать в один коммит') }, { value: 'rebase', words: worded('Rebase', 'Перенести коммиты') }] };
const DISPATCH: Pick<ServiceAction, 'method' | 'path' | 'body' | 'fields'> = { method: 'POST', path: '/repos/{repo}/actions/workflows/{workflow}/dispatches', body: '{"ref":"{ref}"}', fields: [repo, workflow, ref] };
const RUNS: RunWatch = { path: '/repos/{repo}/actions/workflows/{workflow}/runs?event=workflow_dispatch&branch={ref}&per_page=10', items: 'workflow_runs', created: 'created_at', done: { key: 'status', among: ['completed'] }, passed: { key: 'conclusion', equals: 'success' }, link: 'html_url' };

export const github: ServiceSpec = {
  id: 'github', category: 'code', about: { en: 'Issues, pull requests, reviews and repository events', ru: 'Задачи, pull request, ревью и события репозитория' }, name: 'GitHub', icon: 'github', popular: true, site: 'https://github.com/settings/tokens', fields: [token], auth: bearer,
  test: { method: 'GET', url: `${GITHUB_API}/user`, account: 'login' },
  device: { codeUrl: 'https://github.com/login/device/code', tokenUrl: 'https://github.com/login/oauth/access_token', scope: '', page: 'https://github.com/login/device', fields: [{ key: 'client_id' }] },
  lists: [
    { id: 'repos', path: '/user/repos?per_page=100&sort=pushed', items: '', value: 'full_name', label: 'full_name' },
    { id: 'workflows', path: '/repos/{repo}/actions/workflows?per_page=100', items: 'workflows', value: 'id', label: 'name', needs: ['repo'] },
    { id: 'refs', path: '/repos/{repo}/branches?per_page=100', items: '', value: 'name', label: 'name', needs: ['repo'] },
  ],
  events: [
    { id: 'issue', name: worded('New issue or pull request', 'Новый issue или pull request'), path: '/repos/{repo}/issues?state=all&sort=created&direction=desc&per_page=30', items: '', key: 'id', fields: [repo], outputs: [NUMBER, TITLE, out('body', 'Text', 'Текст'), AUTHOR, LINK] },
    { id: 'pull', name: worded('New pull request', 'Новый pull request'), path: '/repos/{repo}/pulls?state=all&sort=created&direction=desc&per_page=30', items: '', key: 'id', fields: [repo], outputs: [NUMBER, TITLE, out('head.ref', 'From branch', 'Из ветки'), AUTHOR, LINK] },
    { id: 'commit', name: worded('New commit in a branch', 'Новый коммит в ветке'), path: '/repos/{repo}/commits?sha={ref}&per_page=30', items: '', key: 'sha', fields: [repo, ref], outputs: [out('sha', 'Commit', 'Коммит'), out('commit.message', 'Message', 'Сообщение'), out('commit.author.name', 'Author', 'Автор'), LINK] },
    { id: 'release', name: worded('New release', 'Новый релиз'), path: '/repos/{repo}/releases?per_page=10', items: '', key: 'id', fields: [repo], outputs: [out('tag_name', 'Tag', 'Метка'), out('name', 'Title', 'Заголовок'), out('body', 'Text', 'Текст'), LINK] },
  ],
  actions: [
    { id: 'comment', group: ISSUES, outputs: [LINK, out('id', 'Comment id', 'Id комментария')], name: worded('Comment on an issue or pull request', 'Комментарий в issue или pull request'), method: 'POST', path: '/repos/{repo}/issues/{number}/comments', body: '{"body":"{text}"}', fields: [repo, number, text] },
    { id: 'issue', group: ISSUES, outputs: [NUMBER, LINK], name: worded('Create an issue', 'Создать issue'), method: 'POST', path: '/repos/{repo}/issues', body: '{"title":"{title}","body":"{text}"}', fields: [repo, title, note] },
    { id: 'issue_read', group: ISSUES, outputs: [TITLE, out('state', 'State', 'Состояние'), out('body', 'Text', 'Текст'), AUTHOR, LINK], name: worded('Read an issue or pull request', 'Прочитать issue или pull request'), method: 'GET', path: '/repos/{repo}/issues/{number}', fields: [repo, number] },
    { id: 'issue_close', group: ISSUES, name: worded('Close an issue', 'Закрыть issue'), method: 'PATCH', path: '/repos/{repo}/issues/{number}', body: '{"state":"closed"}', fields: [repo, number] },
    { id: 'label', group: ISSUES, name: worded('Add a label', 'Добавить метку'), method: 'POST', path: '/repos/{repo}/issues/{number}/labels', body: '{"labels":["{label}"]}', fields: [repo, number, label] },
    { id: 'pull', group: PULLS, outputs: [NUMBER, LINK], name: worded('Open a pull request', 'Открыть pull request'), method: 'POST', path: '/repos/{repo}/pulls', body: '{"title":"{title}","head":"{head}","base":"{base}","body":"{text}","draft":"{draft}"}', fields: [repo, title, head, base, note, yesNo('draft', 'Draft', 'Черновик')] },
    { id: 'merge', group: PULLS, outputs: [out('sha', 'Merge commit', 'Коммит слияния')], name: worded('Merge a pull request', 'Слить pull request'), method: 'PUT', path: '/repos/{repo}/pulls/{number}/merge', body: '{"merge_method":"{how}","commit_title":"{commit_title}","commit_message":"{commit_message}","sha":"{sha}"}', fields: [repo, number, how, commitTitle, commitMessage, headSha] },
    { id: 'branch_delete', group: PULLS, effect: 'destructive', name: worded('Delete a branch', 'Удалить ветку'), method: 'DELETE', path: '/repos/{repo}/git/refs/heads/{branch}', fields: [repo, branchName] },
    { id: 'workflow', group: RUNS_GROUP, name: worded('Run a workflow', 'Запустить workflow'), ...DISPATCH },
    { id: 'workflow_wait', group: RUNS_GROUP, name: worded('Run a workflow and wait for its result', 'Запустить workflow и дождаться итога'), ...DISPATCH, watch: RUNS },
    { id: 'release', group: RELEASES, outputs: [LINK, out('tag_name', 'Tag', 'Метка')], name: worded('Create a release', 'Создать релиз'), method: 'POST', path: '/repos/{repo}/releases', body: '{"tag_name":"{tag}","name":"{title}","body":"{text}"}', fields: [repo, tag, { ...title, required: false }, note] },
  ],
};
