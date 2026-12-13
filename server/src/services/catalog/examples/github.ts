import type { Examples } from './shape.js';

const repo = 'acme/shop';
const ISSUE_LINK = 'https://github.com/acme/shop/issues/43';
const PULL_LINK = 'https://github.com/acme/shop/pull/44';
const dispatch = { values: { repo, workflow: 'deploy.yml', ref: 'main' }, sends: { path: '/repos/acme/shop/actions/workflows/deploy.yml/dispatches', body: { ref: 'main' } } };

export const githubExamples: Examples = {
  actions: {
    comment: { values: { repo, number: '43', text: 'Done' }, sends: { path: '/repos/acme/shop/issues/43/comments', body: { body: 'Done' } }, answer: { id: 9001, html_url: `${ISSUE_LINK}#issuecomment-9001` } },
    issue: { values: { repo, title: 'Add promo codes', text: 'Details' }, sends: { path: '/repos/acme/shop/issues', body: { title: 'Add promo codes', body: 'Details' } }, answer: { number: 43, html_url: ISSUE_LINK } },
    issue_read: { values: { repo, number: '43' }, sends: { path: '/repos/acme/shop/issues/43' }, answer: { title: 'Add promo codes', state: 'open', body: 'Details', user: { login: 'mona' }, html_url: ISSUE_LINK } },
    issue_close: { values: { repo, number: '43' }, sends: { path: '/repos/acme/shop/issues/43', body: { state: 'closed' } } },
    label: { values: { repo, number: '43', label: 'bug' }, sends: { path: '/repos/acme/shop/issues/43/labels', body: { labels: ['bug'] } } },
    pull: { values: { repo, title: 'Add promo codes', head: 'feature/promo', base: 'main', draft: 'true' }, sends: { path: '/repos/acme/shop/pulls', body: { title: 'Add promo codes', head: 'feature/promo', base: 'main', draft: true } }, answer: { number: 44, html_url: PULL_LINK } },
    merge: { values: { repo, number: '44', how: 'squash', commit_title: 'Promo codes', sha: 'a1b2c3d' }, sends: { path: '/repos/acme/shop/pulls/44/merge', body: { merge_method: 'squash', commit_title: 'Promo codes', sha: 'a1b2c3d' } }, answer: { sha: '9fceb02', merged: true } },
    branch_delete: { values: { repo, branch: 'duckdock/44-promo' }, sends: { path: '/repos/acme/shop/git/refs/heads/duckdock/44-promo' } },
    workflow: dispatch,
    workflow_wait: dispatch,
    release: { values: { repo, tag: 'v1.2.0', title: 'Promo codes', text: 'Notes' }, sends: { path: '/repos/acme/shop/releases', body: { tag_name: 'v1.2.0', name: 'Promo codes', body: 'Notes' } }, answer: { html_url: 'https://github.com/acme/shop/releases/tag/v1.2.0', tag_name: 'v1.2.0' } },
  },
  lists: {
    repos: { asks: '/user/repos?per_page=100&sort=pushed', answer: [{ full_name: repo }], options: [{ value: repo, label: repo }] },
    workflows: { values: { repo }, asks: '/repos/acme/shop/actions/workflows?per_page=100', answer: { workflows: [{ id: 161335, name: 'Deploy' }] }, options: [{ value: '161335', label: 'Deploy' }] },
    refs: { values: { repo }, asks: '/repos/acme/shop/branches?per_page=100', answer: [{ name: 'main' }], options: [{ value: 'main', label: 'main' }] },
  },
  events: {
    issue: { values: { repo }, asks: '/repos/acme/shop/issues?state=all&sort=created&direction=desc&per_page=30', answer: [{ id: 1001, number: 43, title: 'Add promo codes', body: 'Details', user: { login: 'mona' }, html_url: ISSUE_LINK }], keys: ['1001'] },
    pull: { values: { repo }, asks: '/repos/acme/shop/pulls?state=all&sort=created&direction=desc&per_page=30', answer: [{ id: 2001, number: 44, title: 'Add promo codes', head: { ref: 'feature/promo' }, user: { login: 'mona' }, html_url: PULL_LINK }], keys: ['2001'] },
    commit: { values: { repo, ref: 'main' }, asks: '/repos/acme/shop/commits?sha=main&per_page=30', answer: [{ sha: '9fceb02', commit: { message: 'Fix the total', author: { name: 'Mona' } }, html_url: 'https://github.com/acme/shop/commit/9fceb02' }], keys: ['9fceb02'] },
    release: { values: { repo }, asks: '/repos/acme/shop/releases?per_page=10', answer: [{ id: 3001, tag_name: 'v1.2.0', name: 'Promo codes', body: 'Notes', html_url: 'https://github.com/acme/shop/releases/tag/v1.2.0' }], keys: ['3001'] },
  },
};
