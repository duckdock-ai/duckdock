import { GITHUB_API } from '../hostApps.js';
import { worded, type ActionField, type RunWatch, type ServiceAction, type ServiceSpec } from '../services.shared.js';
import { base, bearer, branchName, commitMessage, commitTitle, head, headSha, LINK, note, number, out, ref, text, title, token, yesNo } from './fields.js';

const repo: ActionField = { id: 'repo', required: true, list: 'repos', words: worded({ label: 'Repository', hint: 'owner/name', example: 'owner/name' }) };
const workflow: ActionField = { id: 'workflow', required: true, list: 'workflows', words: worded({ label: 'Workflow', hint: 'The workflow file name or its id', example: 'deploy.yml' }) };
const label: ActionField = { id: 'label', required: true, words: worded({ label: 'Label', example: 'bug' }) };
const tag: ActionField = { id: 'tag', required: true, words: worded({ label: 'Release tag', example: 'v1.2.0' }) };
const ISSUES = worded('Issues');
const PULLS = worded('Pull requests');
const RUNS_GROUP = worded('Workflows');
const RELEASES = worded('Releases');
const NUMBER = out('number', 'Number');
const TITLE = out('title', 'Title');
const AUTHOR = out('user.login', 'Author');
const how: ActionField = { id: 'how', words: worded({ label: 'How to merge' }), choices: [{ value: 'merge', words: worded('Merge commit') }, { value: 'squash', words: worded('Squash into one commit') }, { value: 'rebase', words: worded('Rebase') }] };
const DISPATCH: Pick<ServiceAction, 'method' | 'path' | 'body' | 'fields'> = { method: 'POST', path: '/repos/{repo}/actions/workflows/{workflow}/dispatches', body: '{"ref":"{ref}"}', fields: [repo, workflow, ref] };
const RUNS: RunWatch = { path: '/repos/{repo}/actions/workflows/{workflow}/runs?event=workflow_dispatch&branch={ref}&per_page=10', items: 'workflow_runs', created: 'created_at', done: { key: 'status', among: ['completed'] }, passed: { key: 'conclusion', equals: 'success' }, link: 'html_url' };

export const github: ServiceSpec = {
  id: 'github', category: 'code', about: { en: 'Issues, pull requests, reviews and repository events' }, name: 'GitHub', icon: 'github', popular: true, site: 'https://github.com/settings/tokens', fields: [token], auth: bearer,
  test: { method: 'GET', url: `${GITHUB_API}/user`, account: 'login' },
  device: { codeUrl: 'https://github.com/login/device/code', tokenUrl: 'https://github.com/login/oauth/access_token', scope: '', page: 'https://github.com/login/device', fields: [{ key: 'client_id' }] },
  lists: [
    { id: 'repos', path: '/user/repos?per_page=100&sort=pushed', items: '', value: 'full_name', label: 'full_name' },
    { id: 'workflows', path: '/repos/{repo}/actions/workflows?per_page=100', items: 'workflows', value: 'id', label: 'name', needs: ['repo'] },
    { id: 'refs', path: '/repos/{repo}/branches?per_page=100', items: '', value: 'name', label: 'name', needs: ['repo'] },
  ],
  events: [
    { id: 'issue', name: worded('New issue or pull request'), path: '/repos/{repo}/issues?state=all&sort=created&direction=desc&per_page=30', items: '', key: 'id', fields: [repo], outputs: [NUMBER, TITLE, out('body', 'Text'), AUTHOR, LINK] },
    { id: 'pull', name: worded('New pull request'), path: '/repos/{repo}/pulls?state=all&sort=created&direction=desc&per_page=30', items: '', key: 'id', fields: [repo], outputs: [NUMBER, TITLE, out('head.ref', 'From branch'), AUTHOR, LINK] },
    { id: 'commit', name: worded('New commit in a branch'), path: '/repos/{repo}/commits?sha={ref}&per_page=30', items: '', key: 'sha', fields: [repo, ref], outputs: [out('sha', 'Commit'), out('commit.message', 'Message'), out('commit.author.name', 'Author'), LINK] },
    { id: 'release', name: worded('New release'), path: '/repos/{repo}/releases?per_page=10', items: '', key: 'id', fields: [repo], outputs: [out('tag_name', 'Tag'), out('name', 'Title'), out('body', 'Text'), LINK] },
  ],
  actions: [
    { id: 'comment', group: ISSUES, outputs: [LINK, out('id', 'Comment id')], name: worded('Comment on an issue or pull request'), method: 'POST', path: '/repos/{repo}/issues/{number}/comments', body: '{"body":"{text}"}', fields: [repo, number, text] },
    { id: 'issue', group: ISSUES, outputs: [NUMBER, LINK], name: worded('Create an issue'), method: 'POST', path: '/repos/{repo}/issues', body: '{"title":"{title}","body":"{text}"}', fields: [repo, title, note] },
    { id: 'issue_read', group: ISSUES, outputs: [TITLE, out('state', 'State'), out('body', 'Text'), AUTHOR, LINK], name: worded('Read an issue or pull request'), method: 'GET', path: '/repos/{repo}/issues/{number}', fields: [repo, number] },
    { id: 'issue_close', group: ISSUES, name: worded('Close an issue'), method: 'PATCH', path: '/repos/{repo}/issues/{number}', body: '{"state":"closed"}', fields: [repo, number] },
    { id: 'label', group: ISSUES, name: worded('Add a label'), method: 'POST', path: '/repos/{repo}/issues/{number}/labels', body: '{"labels":["{label}"]}', fields: [repo, number, label] },
    { id: 'pull', group: PULLS, outputs: [NUMBER, LINK], name: worded('Open a pull request'), method: 'POST', path: '/repos/{repo}/pulls', body: '{"title":"{title}","head":"{head}","base":"{base}","body":"{text}","draft":"{draft}"}', fields: [repo, title, head, base, note, yesNo('draft', 'Draft')] },
    { id: 'merge', group: PULLS, outputs: [out('sha', 'Merge commit')], name: worded('Merge a pull request'), method: 'PUT', path: '/repos/{repo}/pulls/{number}/merge', body: '{"merge_method":"{how}","commit_title":"{commit_title}","commit_message":"{commit_message}","sha":"{sha}"}', fields: [repo, number, how, commitTitle, commitMessage, headSha] },
    { id: 'branch_delete', group: PULLS, effect: 'destructive', name: worded('Delete a branch'), method: 'DELETE', path: '/repos/{repo}/git/refs/heads/{branch}', fields: [repo, branchName] },
    { id: 'workflow', group: RUNS_GROUP, name: worded('Run a workflow'), ...DISPATCH },
    { id: 'workflow_wait', group: RUNS_GROUP, name: worded('Run a workflow and wait for its result'), ...DISPATCH, watch: RUNS },
    { id: 'release', group: RELEASES, outputs: [LINK, out('tag_name', 'Tag')], name: worded('Create a release'), method: 'POST', path: '/repos/{repo}/releases', body: '{"tag_name":"{tag}","name":"{title}","body":"{text}"}', fields: [repo, tag, { ...title, required: false }, note] },
  ],
};
