import { describe, expect, test } from 'bun:test';
import { replyPieces } from '../src/chat/replyPieces.js';
import { completionChunk, completionWhole, DONE_LINE } from '../src/chat/completions.js';

describe('the lead agent answer streamed as pieces', () => {
  test('the streamed pieces add up to what the lead agent said, with the word held back at the end', () => {
    const reply = replyPieces();
    const pieces = [
      ...reply.drafted([{ key: '1:0', kind: 'text', delta: 'Hel' }]),
      ...reply.drafted([{ key: '1:0', kind: 'thinking', delta: 'ignored' }, { key: '1:0', kind: 'text', delta: 'lo wor' }]),
      ...reply.said('Hello world'),
    ];
    expect(pieces.join('')).toBe('Hello world');
    expect(reply.whole()).toBe('Hello world');
  });

  test('a second message is set apart, and a message that was never drafted still arrives whole', () => {
    const reply = replyPieces();
    const pieces = [...reply.said('First.'), ...reply.drafted([{ key: '2:0', kind: 'text', delta: 'Sec' }]), ...reply.said('Second.'), ...reply.said('Third.')];
    expect(pieces.join('')).toBe('First.\n\nSecond.\n\nThird.');
    expect(reply.whole()).toBe('First.\n\nSecond.\n\nThird.');
  });

  test('a draft rewritten in place sends nothing it cannot take back', () => {
    const reply = replyPieces();
    const pieces = [...reply.drafted([{ key: '1:0', kind: 'text', delta: 'key is ' }]), ...reply.drafted([{ key: '1:0', kind: 'text', delta: 'key is [hidden]', replace: true }]), ...reply.said('key is [hidden] now')];
    expect(pieces.join('')).toBe('key is [hidden] now');
  });
});

describe('the answer in the shape of the chat completions API', () => {
  test('a chunk carries the delta and the closing one the stop reason; the stream ends with DONE', () => {
    const first = completionChunk({ id: 'c1', model: 'lead/p', created: 1 }, { role: 'assistant', content: 'Hi' }, null);
    expect(first).toEqual({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'lead/p', choices: [{ index: 0, delta: { role: 'assistant', content: 'Hi' }, finish_reason: null }] });
    expect(completionChunk({ id: 'c1', model: 'lead/p', created: 1 }, {}, 'stop').choices[0]?.finish_reason).toBe('stop');
    expect(DONE_LINE).toBe('[DONE]');
  });

  test('a whole answer is one choice with the message and the stop reason', () => {
    const whole = completionWhole({ id: 'c2', model: 'lead/p', created: 2 }, 'Done.');
    expect(whole.object).toBe('chat.completion');
    expect(whole.choices).toEqual([{ index: 0, message: { role: 'assistant', content: 'Done.' }, finish_reason: 'stop' }]);
    expect(whole.usage).toEqual({ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 });
  });
});
