import type { Examples } from './shape.js';

const project = 'acme/shop';
const AT = '/api/v4/projects/acme%2Fshop';
const ISSUE = { iid: 12, web_url: 'https://gitlab.com/acme/shop/-/issues/12' };
const MERGE = { iid: 7, web_url: 'https://gitlab.com/acme/shop/-/merge_requests/7' };
const told = { title: 'Add promo codes', description: 'Details', author: { username: 'mona' } };
const start = { values: { project, ref: 'main' }, sends: { path: `${AT}/pipeline?ref=main` }, answer: { id: 77, web_url: 'https://gitlab.com/acme/shop/-/pipelines/77' } };

export const gitlabExamples: Examples = {
  actions: {
    pipeline: start,
    pipeline_wait: start,
    comment: { values: { project, number: '7', text: 'Done' }, sends: { path: `${AT}/merge_requests/7/notes`, body: { body: 'Done' } } },
    issue: { values: { project, title: 'Add promo codes', text: 'Details' }, sends: { path: `${AT}/issues`, body: { title: 'Add promo codes', description: 'Details' } }, answer: ISSUE },
    issue_comment: { values: { project, number: '12', text: 'Done' }, sends: { path: `${AT}/issues/12/notes`, body: { body: 'Done' } } },
    merge_request: { values: { project, title: 'Add promo codes', head: 'feature/promo', base: 'main' }, sends: { path: `${AT}/merge_requests`, body: { source_branch: 'feature/promo', target_branch: 'main', title: 'Add promo codes' } }, answer: MERGE },
    merge: { values: { project, number: '7', squash: 'true', remove_branch: 'true', sha: 'a1b2c3d' }, sends: { path: `${AT}/merge_requests/7/merge`, body: { squash: true, should_remove_source_branch: true, sha: 'a1b2c3d' } }, answer: { merge_commit_sha: '9fceb02', web_url: 'https://gitlab.com/acme/shop/-/merge_requests/7' } },
  },
  lists: {
    projects: { asks: '/api/v4/projects?membership=true&per_page=100&order_by=last_activity_at', answer: [{ path_with_namespace: project }], options: [{ value: project, label: project }] },
    refs: { values: { project }, asks: `${AT}/repository/branches?per_page=100`, answer: [{ name: 'main' }], options: [{ value: 'main', label: 'main' }] },
  },
  events: {
    issue: { values: { project }, asks: `${AT}/issues?order_by=created_at&sort=desc&per_page=30`, answer: [{ id: 501, ...ISSUE, ...told }], keys: ['501'] },
    merge_request: { values: { project }, asks: `${AT}/merge_requests?order_by=created_at&sort=desc&per_page=30`, answer: [{ id: 601, ...MERGE, ...told, source_branch: 'feature/promo' }], keys: ['601'] },
  },
};
