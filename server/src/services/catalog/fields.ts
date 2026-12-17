import { worded, type ActionField, type ActionOutput, type ServiceAuth, type ServiceField } from '../services.shared.js';

export const token: ServiceField = { key: 'token', secret: true };
export const app: ServiceField[] = [{ key: 'client_id' }, { key: 'client_secret', secret: true }];
export const bearer: ServiceAuth = { kind: 'headers', headers: { authorization: 'Bearer {token}' } };

export const out = (path: string, en: string): ActionOutput => ({ path, words: worded(en) });
export const LINK = out('html_url', 'Link');

export const text: ActionField = { id: 'text', required: true, long: true, words: worded({ label: 'Text', example: 'Done: {{task.title}}\n{{report}}' }) };
export const note: ActionField = { ...text, required: false };
export const title: ActionField = { id: 'title', required: true, words: worded({ label: 'Title', example: '{{task.title}}' }) };
export const number: ActionField = { id: 'number', required: true, words: worded({ label: 'Number', hint: 'The number of the issue, pull request or merge request', example: '42' }) };
export const issue: ActionField = { id: 'issue', required: true, words: worded({ label: 'Issue', hint: 'The key or id of the issue in the tracker', example: 'ENG-123' }) };
export const channel: ActionField = { id: 'channel', required: true, words: worded({ label: 'Channel or chat', hint: 'The id of the channel or chat', example: 'C0123456789' }) };
export const listedChannel: ActionField = { ...channel, list: 'channels' };
export const message: ActionField = { id: 'message', required: true, words: worded({ label: 'Message', hint: 'The id of the message; in a chat with threads, its timestamp' }) };
export const emoji: ActionField = { id: 'emoji', required: true, words: worded({ label: 'Reaction', hint: 'A name without colons, or the emoji itself', example: 'white_check_mark' }) };
export const ref: ActionField = { id: 'ref', required: true, list: 'refs', words: worded({ label: 'Branch or tag', example: 'main' }) };
export const head: ActionField = { id: 'head', required: true, list: 'refs', words: worded({ label: 'From branch', hint: 'The branch with the changes', example: '{{task.branch}}' }) };
export const base: ActionField = { id: 'base', required: true, list: 'refs', words: worded({ label: 'Into branch', example: 'main' }) };

export const commitTitle: ActionField = { id: 'commit_title', words: worded({ label: 'Commit title', hint: 'Empty: the service default', example: 'Merge {{task.title}}' }) };
export const commitMessage: ActionField = { id: 'commit_message', long: true, words: worded({ label: 'Commit text', example: '{{report}}' }) };
export const headSha: ActionField = { id: 'sha', words: worded({ label: 'Only at this commit', hint: 'The merge is refused if the request head moved away from this commit', example: '{{step.Merge.commit}}' }) };
export const yesNo = (id: string, en: string): ActionField => ({ id, json: true, words: worded({ label: en }), choices: [{ value: 'true', words: worded('Yes') }, { value: 'false', words: worded('No') }] });
export const branchName: ActionField = { id: 'branch', required: true, list: 'refs', words: worded({ label: 'Branch', example: '{{task.branch}}' }) };
