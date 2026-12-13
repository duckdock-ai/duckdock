import type { Examples } from './shape.js';

const COMMENT_QUERY = 'mutation($issue:String!,$body:String!){commentCreate(input:{issueId:$issue,body:$body}){ success }}';
const ISSUE_QUERY = 'mutation($team:String!,$title:String!,$body:String){issueCreate(input:{teamId:$team,title:$title,description:$body}){ success issue { id identifier url } }}';

export const linearExamples: Examples = {
  actions: {
    comment: { values: { issue: 'ENG-123', text: 'Done' }, sends: { path: '/graphql', body: { query: COMMENT_QUERY, variables: { issue: 'ENG-123', body: 'Done' } } }, answer: { data: { commentCreate: { success: true } } } },
    issue: { values: { team: 'team-1', title: 'Add promo codes', text: 'Details' }, sends: { path: '/graphql', body: { query: ISSUE_QUERY, variables: { team: 'team-1', title: 'Add promo codes', body: 'Details' } } }, answer: { data: { issueCreate: { success: true, issue: { id: 'issue-1', identifier: 'ENG-124', url: 'https://linear.app/acme/issue/ENG-124' } } } } },
  },
};

export const jiraExamples: Examples = {
  actions: {
    comment: { values: { issue: 'ENG-123', text: 'Done' }, sends: { path: '/rest/api/2/issue/ENG-123/comment', body: { body: 'Done' } } },
    issue: { values: { project: 'ENG', title: 'Add promo codes', type: 'Task', text: 'Details' }, sends: { path: '/rest/api/2/issue', body: { fields: { project: { key: 'ENG' }, summary: 'Add promo codes', description: 'Details', issuetype: { name: 'Task' } } } }, answer: { id: '10001', key: 'ENG-124', self: 'https://acme.atlassian.net/rest/api/2/issue/10001' } },
    issue_read: { values: { issue: 'ENG-123' }, sends: { path: '/rest/api/2/issue/ENG-123' }, answer: { key: 'ENG-123', fields: { summary: 'Add promo codes', status: { name: 'In Progress' }, assignee: { displayName: 'Mona' } } } },
    transition: { values: { issue: 'ENG-123', transition: '31' }, sends: { path: '/rest/api/2/issue/ENG-123/transitions', body: { transition: { id: '31' } } } },
  },
};

export const notionExamples: Examples = {
  actions: { comment: { values: { page: 'page-1', text: 'Done' }, sends: { path: '/v1/comments', body: { parent: { page_id: 'page-1' }, rich_text: [{ text: { content: 'Done' } }] } } } },
};
