import type { Examples } from './shape.js';

const channel = 'C0123456789';
const stamp = '1712345678.000100';

export const slackExamples: Examples = {
  actions: {
    message: { values: { channel, text: 'Done' }, sends: { path: '/api/chat.postMessage', body: { channel, text: 'Done' } }, answer: { ok: true, ts: stamp, channel } },
    reply: { values: { channel, message: stamp, text: 'Done' }, sends: { path: '/api/chat.postMessage', body: { channel, thread_ts: stamp, text: 'Done' } }, answer: { ok: true } },
    reaction: { values: { channel, message: stamp, emoji: 'white_check_mark' }, sends: { path: '/api/reactions.add', body: { channel, timestamp: stamp, name: 'white_check_mark' } }, answer: { ok: true } },
    topic: { values: { channel, text: 'Release on Friday' }, sends: { path: '/api/conversations.setTopic', body: { channel, topic: 'Release on Friday' } }, answer: { ok: true } },
  },
  lists: { channels: { asks: '/api/conversations.list?limit=200&exclude_archived=true&types=public_channel,private_channel', answer: { ok: true, channels: [{ id: channel, name: 'general' }] }, options: [{ value: channel, label: 'general' }] } },
  events: { message: { values: { channel }, asks: `/api/conversations.history?channel=${channel}&limit=30`, answer: { ok: true, messages: [{ ts: stamp, text: 'Is the release ready?', user: 'U0001' }] }, keys: [stamp] } },
};

const chat = '-1001234567890';
export const telegramExamples: Examples = {
  actions: {
    message: { values: { channel: chat, text: 'Done' }, sends: { path: '/sendMessage', body: { chat_id: chat, text: 'Done' } }, answer: { ok: true, result: { message_id: 55 } } },
    reply: { values: { channel: chat, message: '54', text: 'Done' }, sends: { path: '/sendMessage', body: { chat_id: chat, reply_to_message_id: 54, text: 'Done' } }, answer: { ok: true, result: { message_id: 56 } } },
  },
};

const room = '111';
export const discordExamples: Examples = {
  actions: {
    message: { values: { channel: room, text: 'Done' }, sends: { path: '/api/v10/channels/111/messages', body: { content: 'Done' } }, answer: { id: '222' } },
    thread: { values: { channel: room, message: '222', title: 'Promo codes' }, sends: { path: '/api/v10/channels/111/messages/222/threads', body: { name: 'Promo codes' } }, answer: { id: '333' } },
    reaction: { values: { channel: room, message: '222', emoji: '✅' }, sends: { path: '/api/v10/channels/111/messages/222/reactions/%E2%9C%85/@me' } },
  },
  lists: {
    guilds: { asks: '/api/v10/users/@me/guilds', answer: [{ id: '9', name: 'Acme' }], options: [{ value: '9', label: 'Acme' }] },
    channels: { values: { guild: '9' }, asks: '/api/v10/guilds/9/channels', answer: [{ id: room, name: 'general', type: 0 }, { id: '112', name: 'Voice', type: 2 }], options: [{ value: room, label: 'general' }] },
  },
  events: { message: { values: { channel: room }, asks: '/api/v10/channels/111/messages?limit=30', answer: [{ id: '222', content: 'Is the release ready?', author: { username: 'mona' } }], keys: ['222'] } },
};
