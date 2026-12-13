import { worded, type ActionField, type ActionOutput, type ServiceAuth, type ServiceField } from '../services.shared.js';

export const token: ServiceField = { key: 'token', secret: true };
export const app: ServiceField[] = [{ key: 'client_id' }, { key: 'client_secret', secret: true }];
export const bearer: ServiceAuth = { kind: 'headers', headers: { authorization: 'Bearer {token}' } };

export const out = (path: string, en: string, ru: string): ActionOutput => ({ path, words: worded(en, ru) });
export const LINK = out('html_url', 'Link', 'Ссылка');

export const text: ActionField = { id: 'text', required: true, long: true, words: worded({ label: 'Text', example: 'Done: {{task.title}}\n{{report}}' }, { label: 'Текст', example: 'Готово: {{task.title}}\n{{report}}' }) };
export const note: ActionField = { ...text, required: false };
export const title: ActionField = { id: 'title', required: true, words: worded({ label: 'Title', example: '{{task.title}}' }, { label: 'Заголовок', example: '{{task.title}}' }) };
export const number: ActionField = { id: 'number', required: true, words: worded({ label: 'Number', hint: 'The number of the issue, pull request or merge request', example: '42' }, { label: 'Номер', hint: 'Номер issue, pull request или merge request', example: '42' }) };
export const issue: ActionField = { id: 'issue', required: true, words: worded({ label: 'Issue', hint: 'The key or id of the issue in the tracker', example: 'ENG-123' }, { label: 'Задача', hint: 'Ключ или id задачи в трекере', example: 'ENG-123' }) };
export const channel: ActionField = { id: 'channel', required: true, words: worded({ label: 'Channel or chat', hint: 'The id of the channel or chat', example: 'C0123456789' }, { label: 'Канал или чат', hint: 'Id канала или чата', example: 'C0123456789' }) };
export const listedChannel: ActionField = { ...channel, list: 'channels' };
export const message: ActionField = { id: 'message', required: true, words: worded({ label: 'Message', hint: 'The id of the message; in a chat with threads, its timestamp' }, { label: 'Сообщение', hint: 'Id сообщения; в чате с тредами — его отметка времени' }) };
export const emoji: ActionField = { id: 'emoji', required: true, words: worded({ label: 'Reaction', hint: 'A name without colons, or the emoji itself', example: 'white_check_mark' }, { label: 'Реакция', hint: 'Имя без двоеточий или сам эмодзи', example: 'white_check_mark' }) };
export const ref: ActionField = { id: 'ref', required: true, list: 'refs', words: worded({ label: 'Branch or tag', example: 'main' }, { label: 'Ветка или метка', example: 'main' }) };
export const head: ActionField = { id: 'head', required: true, list: 'refs', words: worded({ label: 'From branch', hint: 'The branch with the changes', example: '{{task.branch}}' }, { label: 'Из ветки', hint: 'Ветка с изменениями', example: '{{task.branch}}' }) };
export const base: ActionField = { id: 'base', required: true, list: 'refs', words: worded({ label: 'Into branch', example: 'main' }, { label: 'В ветку', example: 'main' }) };

export const commitTitle: ActionField = { id: 'commit_title', words: worded({ label: 'Commit title', hint: 'Empty: the service default', example: 'Merge {{task.title}}' }, { label: 'Заголовок коммита', hint: 'Пусто — как у сервиса по умолчанию', example: 'Merge {{task.title}}' }) };
export const commitMessage: ActionField = { id: 'commit_message', long: true, words: worded({ label: 'Commit text', example: '{{report}}' }, { label: 'Текст коммита', example: '{{report}}' }) };
export const headSha: ActionField = { id: 'sha', words: worded({ label: 'Only at this commit', hint: 'The merge is refused if the request head moved away from this commit', example: '{{step.Merge.commit}}' }, { label: 'Только этот коммит', hint: 'Слияние откажет, если голова запроса ушла от этого коммита', example: '{{step.Merge.commit}}' }) };
export const yesNo = (id: string, en: string, ru: string): ActionField => ({ id, json: true, words: worded({ label: en }, { label: ru }), choices: [{ value: 'true', words: worded('Yes', 'Да') }, { value: 'false', words: worded('No', 'Нет') }] });
export const branchName: ActionField = { id: 'branch', required: true, list: 'refs', words: worded({ label: 'Branch', example: '{{task.branch}}' }, { label: 'Ветка', example: '{{task.branch}}' }) };
