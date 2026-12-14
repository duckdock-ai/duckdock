import { worded, type ActionField, type ServiceSpec } from '../services.shared.js';
import { channel, emoji, listedChannel, message, out, text, title } from './fields.js';

const DISCORD_TEXT_CHANNEL = 0;
const guild: ActionField = { id: 'guild', list: 'guilds', words: worded({ label: 'Server', hint: 'The server to look for the channel in' }, { label: 'Сервер', hint: 'Сервер, в котором искать канал' }) };
const SENT = out('result.message_id', 'Message id', 'Id сообщения');
const NEW_MESSAGE = worded('New message in a channel', 'Новое сообщение в канале');
const messageName = worded('Message to a channel', 'Сообщение в канал');
const reactionName = worded('Add a reaction', 'Поставить реакцию');

export const slack: ServiceSpec = {
  id: 'slack', category: 'chat', about: { en: 'Post to channels and hear messages and mentions', ru: 'Писать в каналы и слышать сообщения и упоминания' }, name: 'Slack', icon: 'slack', popular: true, site: 'https://api.slack.com/apps', fields: [{ key: 'bot_token', secret: true, placeholder: 'xoxb-…' }],
  auth: { kind: 'headers', headers: { authorization: 'Bearer {bot_token}' } }, test: { method: 'POST', url: 'https://slack.com/api/auth.test', mustBeTrue: 'ok', account: 'user' },
  lists: [{ id: 'channels', path: '/api/conversations.list?limit=200&exclude_archived=true&types=public_channel,private_channel', items: 'channels', value: 'id', label: 'name', mustBeTrue: 'ok' }],
  events: [{ id: 'message', name: NEW_MESSAGE, path: '/api/conversations.history?channel={channel}&limit=30', items: 'messages', key: 'ts', mustBeTrue: 'ok', fields: [listedChannel], outputs: [out('text', 'Text', 'Текст'), out('user', 'Author id', 'Id автора'), out('ts', 'Message id', 'Id сообщения')] }],
  actions: [
    { id: 'message', outputs: [out('ts', 'Message id', 'Id сообщения'), out('channel', 'Channel', 'Канал')], name: messageName, method: 'POST', path: '/api/chat.postMessage', body: '{"channel":"{channel}","text":"{text}"}', fields: [listedChannel, text], mustBeTrue: 'ok', sent: { message: 'ts', thread: 'ts' } },
    { id: 'reply', name: worded('Reply in a thread', 'Ответ в треде'), method: 'POST', path: '/api/chat.postMessage', body: '{"channel":"{channel}","thread_ts":"{message}","text":"{text}"}', fields: [listedChannel, message, text], mustBeTrue: 'ok' },
    { id: 'reaction', name: reactionName, method: 'POST', path: '/api/reactions.add', body: '{"channel":"{channel}","timestamp":"{message}","name":"{emoji}"}', fields: [listedChannel, message, emoji], mustBeTrue: 'ok' },
    { id: 'topic', name: worded('Set the channel topic', 'Задать тему канала'), method: 'POST', path: '/api/conversations.setTopic', body: '{"channel":"{channel}","topic":"{text}"}', fields: [listedChannel, text], mustBeTrue: 'ok' },
  ],
};

export const telegram: ServiceSpec = {
  id: 'telegram', category: 'chat', about: { en: 'A bot that sends messages and hears replies', ru: 'Бот, который пишет сообщения и слышит ответы' }, name: 'Telegram', icon: 'telegram', popular: true, site: 'https://t.me/BotFather', fields: [{ key: 'bot_token', secret: true }], auth: { kind: 'address' },
  base: 'https://api.telegram.org/bot{bot_token}', test: { method: 'GET', url: 'https://api.telegram.org/bot{bot_token}/getMe', mustBeTrue: 'ok', account: 'result.username' },
  actions: [
    { id: 'message', outputs: [SENT], name: worded('Message to a chat', 'Сообщение в чат'), method: 'POST', path: '/sendMessage', body: '{"chat_id":"{channel}","text":"{text}"}', fields: [channel, text], mustBeTrue: 'ok', sent: { message: 'result.message_id' } },
    { id: 'reply', outputs: [SENT], name: worded('Reply to a message', 'Ответ на сообщение'), method: 'POST', path: '/sendMessage', body: '{"chat_id":"{channel}","reply_to_message_id":"{message}","text":"{text}"}', fields: [channel, { ...message, numeric: true }, text], mustBeTrue: 'ok' },
  ],
};

export const discord: ServiceSpec = {
  id: 'discord', category: 'chat', about: { en: 'Post to channels through a bot or a webhook', ru: 'Писать в каналы через бота или вебхук' }, name: 'Discord', icon: 'discord', popular: false, site: 'https://discord.com/developers/applications', fields: [{ key: 'bot_token', secret: true }],
  auth: { kind: 'headers', headers: { authorization: 'Bot {bot_token}' } }, test: { method: 'GET', url: 'https://discord.com/api/v10/users/@me', account: 'username' },
  lists: [
    { id: 'guilds', path: '/api/v10/users/@me/guilds', items: '', value: 'id', label: 'name' },
    { id: 'channels', path: '/api/v10/guilds/{guild}/channels', items: '', value: 'id', label: 'name', needs: ['guild'], only: { key: 'type', equals: DISCORD_TEXT_CHANNEL } },
  ],
  events: [{ id: 'message', name: NEW_MESSAGE, path: '/api/v10/channels/{channel}/messages?limit=30', items: '', key: 'id', fields: [guild, listedChannel], outputs: [out('content', 'Text', 'Текст'), out('author.username', 'Author', 'Автор'), out('id', 'Message id', 'Id сообщения')] }],
  actions: [
    { id: 'message', outputs: [out('id', 'Message id', 'Id сообщения')], name: messageName, method: 'POST', path: '/api/v10/channels/{channel}/messages', body: '{"content":"{text}"}', fields: [guild, listedChannel, text], sent: { message: 'id' } },
    { id: 'thread', outputs: [out('id', 'Thread id', 'Id треда')], name: worded('Start a thread from a message', 'Начать тред от сообщения'), method: 'POST', path: '/api/v10/channels/{channel}/messages/{message}/threads', body: '{"name":"{title}"}', fields: [guild, listedChannel, message, title] },
    { id: 'reaction', name: reactionName, method: 'PUT', path: '/api/v10/channels/{channel}/messages/{message}/reactions/{emoji}/@me', fields: [guild, listedChannel, message, { ...emoji, whole: true }] },
  ],
};
