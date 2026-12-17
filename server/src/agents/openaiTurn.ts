import type { ResponseCreateAndStreamParams } from 'openai/lib/responses/ResponseStream';
import type { Response, ResponseInputContent, ResponseInputItem, ResponseOutputItem, ResponseStreamEvent } from 'openai/resources/responses/responses';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import type { Answer, Message, Part, Stop, TurnEvent, TurnRequest, Usage } from './adapters/duckdock/transcript.js';
import { unguarded, type Quiet } from './modelRetry.js';
import { openaiEffort, UNKNOWN_SHAPE, type ModelShape } from './modelEffort.js';

const toolInput = z.record(z.string(), z.unknown());
export const dataUrl = (type: string, data: string) => `data:${type};base64,${data}`;

function userItems(parts: Part[]): ResponseInputItem[] {
  const results: ResponseInputItem[] = parts.flatMap((p) => (p.type === 'tool_result' ? [{ type: 'function_call_output' as const, call_id: p.id, output: p.isError ? `Error: ${p.text}` : p.text }] : []));
  const content: ResponseInputContent[] = parts.flatMap((p): ResponseInputContent[] => {
    if (p.type === 'text' && p.text) return [{ type: 'input_text', text: p.text }];
    if (p.type === 'image') return [{ type: 'input_image', image_url: dataUrl(p.picture.type, p.picture.data), detail: 'auto' }];
    if (p.type === 'tool_result') return p.pictures.map((picture) => ({ type: 'input_image', image_url: dataUrl(picture.type, picture.data), detail: 'auto' }));
    return [];
  });
  return [...results, ...(content.length ? [{ role: 'user' as const, content }] : [])];
}

function assistantItems(parts: Part[]): ResponseInputItem[] {
  return parts.flatMap((p): ResponseInputItem[] => {
    if (p.type === 'text' && p.text) return [{ role: 'assistant', content: p.text }];
    if (p.type === 'reasoning') return [{ type: 'reasoning', id: p.id, encrypted_content: p.encrypted, summary: [] }];
    if (p.type === 'tool_call') return [{ type: 'function_call', call_id: p.id, name: p.name, arguments: JSON.stringify(p.input) }];
    return [];
  });
}

export const openaiInput = (messages: Message[]): ResponseInputItem[] => messages.flatMap((m) => (m.role === 'user' ? userItems(m.parts) : assistantItems(m.parts)));

function partsOf(item: ResponseOutputItem): { parts: Part[]; refusal: string } {
  if (item.type === 'reasoning') return { parts: item.encrypted_content ? [{ type: 'reasoning', id: item.id, encrypted: item.encrypted_content }] : [], refusal: '' };
  if (item.type === 'function_call') return { parts: [{ type: 'tool_call', id: item.call_id, name: item.name, input: readJson(item.arguments, toolInput, {}) }], refusal: '' };
  if (item.type !== 'message') return { parts: [], refusal: '' };
  const parts = item.content.flatMap((c): Part[] => (c.type === 'output_text' && c.text ? [{ type: 'text', text: c.text }] : []));
  const refusal = item.content.flatMap((c) => (c.type === 'refusal' ? [c.refusal] : [])).join('\n');
  return { parts, refusal };
}

type Finished = Pick<Response, 'output' | 'usage' | 'incomplete_details'>;
export const openaiUsage = (response: Finished): Usage => ({
  input: response.usage?.input_tokens ?? 0,
  output: response.usage?.output_tokens ?? 0,
  cacheRead: response.usage?.input_tokens_details.cached_tokens ?? 0,
  cacheWrite: response.usage?.input_tokens_details.cache_write_tokens ?? 0,
});

function stopOf(response: Finished, parts: Part[], refusal: string): Stop {
  const reason = response.incomplete_details?.reason;
  if (refusal || reason === 'content_filter') return 'refusal';
  if (reason === 'max_output_tokens') return 'length';
  return parts.some((p) => p.type === 'tool_call') ? 'tools' : 'done';
}

export function openaiAnswer(response: Finished): Answer {
  const read = response.output.map(partsOf);
  const parts = read.flatMap((r) => r.parts);
  const refusal = read.map((r) => r.refusal).filter(Boolean).join('\n');
  return { message: { role: 'assistant', parts }, stop: stopOf(response, parts, refusal), refusal, usage: openaiUsage(response) };
}

export function openaiRequest(request: TurnRequest, output: number, shape: ModelShape = UNKNOWN_SHAPE): ResponseCreateAndStreamParams {
  const effort = openaiEffort(request.model, request.effort, shape);
  return {
    model: request.model,
    instructions: request.system,
    input: openaiInput(request.messages),
    max_output_tokens: output,
    store: false,
    include: ['reasoning.encrypted_content'],
    ...(request.sessionId ? { prompt_cache_key: request.sessionId } : {}),
    ...(request.tools.length ? { tools: request.tools.map((t) => ({ type: 'function' as const, name: t.name, description: t.description, parameters: { ...t.inputSchema }, strict: false })) } : {}),
    ...(effort ? { reasoning: { effort } } : {}),
  };
}

export interface OpenaiStreams {
  responses: { stream(body: ResponseCreateAndStreamParams, options: { signal: AbortSignal }): AsyncIterable<ResponseStreamEvent> & { finalResponse(): Promise<Finished> } };
}

export async function* openaiTurn(client: OpenaiStreams, request: TurnRequest, output: number, quiet: Quiet = unguarded, shape: ModelShape = UNKNOWN_SHAPE): AsyncGenerator<TurnEvent> {
  const stream = client.responses.stream(openaiRequest(request, output, shape), { signal: request.signal });
  for await (const ev of quiet(stream)) {
    if (ev.type === 'response.output_item.added' && ev.item.type === 'reasoning') yield { kind: 'thinking', on: true };
    else if (ev.type === 'response.output_item.done' && ev.item.type === 'reasoning') yield { kind: 'thinking', on: false };
    else if (ev.type === 'response.output_text.delta') yield { kind: 'text', text: ev.delta, thinking: false };
    else if (ev.type === 'response.reasoning_summary_text.delta') yield { kind: 'text', text: ev.delta, thinking: true };
  }
  const answer = openaiAnswer(await stream.finalResponse());
  yield { kind: 'output', tokens: answer.usage.output };
  yield { kind: 'answer', answer };
}
