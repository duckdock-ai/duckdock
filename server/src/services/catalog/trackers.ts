import { worded, type ActionField, type ServiceSpec } from '../services.shared.js';
import { app, issue, note, out, text, title, token } from './fields.js';

const LINEAR_COMMENT = '{"query":"mutation($issue:String!,$body:String!){commentCreate(input:{issueId:$issue,body:$body}){ success }}","variables":{"issue":"{issue}","body":"{text}"}}';
const LINEAR_ISSUE = '{"query":"mutation($team:String!,$title:String!,$body:String){issueCreate(input:{teamId:$team,title:$title,description:$body}){ success issue { id identifier url } }}","variables":{"team":"{team}","title":"{title}","body":"{text}"}}';
const NOTION_COMMENT = '{"parent":{"page_id":"{page}"},"rich_text":[{"text":{"content":"{text}"}}]}';
const JIRA_ISSUE = '{"fields":{"project":{"key":"{project}"},"summary":"{title}","description":"{text}","issuetype":{"name":"{type}"}}}';
const team: ActionField = { id: 'team', required: true, words: worded({ label: 'Team', hint: 'The id of the team' }, { label: 'Команда', hint: 'Id команды' }) };
const page: ActionField = { id: 'page', required: true, words: worded({ label: 'Page', hint: 'The id of the page' }, { label: 'Страница', hint: 'Id страницы' }) };
const jiraProject: ActionField = { id: 'project', required: true, words: worded({ label: 'Project', hint: 'The key of the project', example: 'ENG' }, { label: 'Проект', hint: 'Ключ проекта', example: 'ENG' }) };
const kind: ActionField = { id: 'type', required: true, words: worded({ label: 'Issue type', example: 'Task' }, { label: 'Тип задачи', example: 'Task' }) };
const transition: ActionField = { id: 'transition', required: true, words: worded({ label: 'Transition', hint: 'The id of the transition of the workflow', example: '31' }, { label: 'Переход', hint: 'Id перехода в схеме статусов', example: '31' }) };

export const linear: ServiceSpec = {
  id: 'linear', category: 'tasks', about: { en: 'Create and update issues of your teams', ru: 'Создавать и обновлять задачи команд' }, name: 'Linear', icon: 'linear', popular: true, site: 'https://linear.app/settings/account/security', fields: [{ key: 'api_key', secret: true }],
  auth: { kind: 'headers', headers: { authorization: '{api_key}' } }, test: { method: 'POST', url: 'https://api.linear.app/graphql', body: '{"query":"{ viewer { id name } }"}', mustBeTrue: 'data', account: 'data.viewer.name' },
  oauth: { authUrl: 'https://linear.app/oauth/authorize', tokenUrl: 'https://api.linear.app/oauth/token', scope: 'read write', fields: app, apps: 'https://linear.app/settings/api/applications/new' },
  actions: [
    { id: 'comment', name: worded('Comment on an issue', 'Комментарий к задаче'), method: 'POST', path: '/graphql', body: LINEAR_COMMENT, fields: [issue, text], mustBeTrue: 'data' },
    { id: 'issue', outputs: [out('data.issueCreate.issue.identifier', 'Issue key', 'Ключ задачи'), out('data.issueCreate.issue.url', 'Link', 'Ссылка')], name: worded('Create an issue', 'Создать задачу'), method: 'POST', path: '/graphql', body: LINEAR_ISSUE, fields: [team, title, note], mustBeTrue: 'data' },
  ],
};

export const jira: ServiceSpec = {
  id: 'jira', category: 'tasks', about: { en: 'Issues, comments and transitions in projects', ru: 'Задачи, комментарии и переходы в проектах' }, name: 'Jira', icon: 'jira', popular: true, site: 'https://id.atlassian.com/manage-profile/security/api-tokens',
  fields: [{ key: 'site', placeholder: 'https://your-team.atlassian.net' }, { key: 'email' }, token], auth: { kind: 'basic', user: 'email', password: 'token' }, test: { method: 'GET', url: '{site}/rest/api/3/myself', account: 'displayName' },
  actions: [
    { id: 'comment', name: worded('Comment on an issue', 'Комментарий к задаче'), method: 'POST', path: '/rest/api/2/issue/{issue}/comment', body: '{"body":"{text}"}', fields: [issue, text] },
    { id: 'issue', outputs: [out('key', 'Issue key', 'Ключ задачи'), out('self', 'Address in the API', 'Адрес в API')], name: worded('Create an issue', 'Создать задачу'), method: 'POST', path: '/rest/api/2/issue', body: JIRA_ISSUE, fields: [jiraProject, title, kind, note] },
    { id: 'issue_read', outputs: [out('fields.summary', 'Title', 'Заголовок'), out('fields.status.name', 'Status', 'Статус'), out('fields.assignee.displayName', 'Assignee', 'Исполнитель')], name: worded('Read an issue', 'Прочитать задачу'), method: 'GET', path: '/rest/api/2/issue/{issue}', fields: [issue] },
    { id: 'transition', name: worded('Move an issue to another status', 'Перевести задачу в другой статус'), method: 'POST', path: '/rest/api/2/issue/{issue}/transitions', body: '{"transition":{"id":"{transition}"}}', fields: [issue, transition] },
  ],
};

export const notion: ServiceSpec = {
  id: 'notion', category: 'docs', about: { en: 'Search, read and write pages and databases', ru: 'Искать, читать и писать страницы и базы' }, name: 'Notion', icon: 'notion', popular: true, site: 'https://www.notion.so/profile/integrations', fields: [token],
  auth: { kind: 'headers', headers: { authorization: 'Bearer {token}', 'notion-version': '2022-06-28' } }, test: { method: 'GET', url: 'https://api.notion.com/v1/users/me', account: 'name' },
  actions: [{ id: 'comment', name: worded('Comment on a page', 'Комментарий к странице'), method: 'POST', path: '/v1/comments', body: NOTION_COMMENT, fields: [page, text] }],
};
