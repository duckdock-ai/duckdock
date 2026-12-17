import type { ContentBlock, ContentBlockParam, Message as SdkMessage, MessageCreateParamsNonStreaming, MessageParam, MessageStreamEvent, Tool, Usage as SdkUsage } from '@anthropic-ai/sdk/resources/messages';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Answer, CacheTtl, LostThought, Message, Part, Stop, ToolDecl, TurnEvent, TurnRequest, Usage } from './adapters/duckdock/transcript.js';
import { unguarded, type Quiet } from './modelRetry.js';
import { anthropicThinking, claudeVersion, UNKNOWN_SHAPE, type ModelShape } from './modelEffort.js';

export const THINKING_BINDING_BETA = 'thinking-binding-controls-2026-08-01';
const FIRST_PARTY = 'anthropic';
const THOUGHT_KEY_CHARS = 16;
export const bindsThinking = (model: string, shape: ModelShape): boolean => shape.provider === FIRST_PARTY && claudeVersion(model) !== null;
export const thoughtKey = (signature: string): string => createHash('sha256').update(signature).digest('hex').slice(0, THOUGHT_KEY_CHARS);
const Transformations = z.looseObject({ input_transformations: z.array(z.looseObject({ type: z.string(), path: z.string().optional(), reason: z.string().optional() })).optional() });
const BLOCK_PATH = /^messages\.(\d+)\.content\.(\d+)$/;

const SHORT_CACHE = { type: 'ephemeral' } as const;
const LONG_TTL_PROVIDERS = new Set(['anthropic']);
type CacheMark = { type: 'ephemeral'; ttl?: CacheTtl };
export const cacheMark = (ttl: CacheTtl | undefined, shape: ModelShape): CacheMark => (ttl === '1h' && shape.provider && LONG_TTL_PROVIDERS.has(shape.provider) ? { type: 'ephemeral', ttl } : SHORT_CACHE);
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type ImageType = (typeof IMAGE_TYPES)[number];
const imageType = (type: string): ImageType | undefined => IMAGE_TYPES.find((t) => t === type);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function imageParam(type: string, data: string): ContentBlockParam[] {
  const media = imageType(type);
  return media ? [{ type: 'image', source: { type: 'base64', media_type: media, data } }] : [];
}

function partParams(part: Part): ContentBlockParam[] {
  switch (part.type) {
    case 'text': return part.text ? [{ type: 'text', text: part.text }] : [];
    case 'image': return imageParam(part.picture.type, part.picture.data);
    case 'thinking': return [{ type: 'thinking', thinking: part.text, signature: part.signature }];
    case 'reasoning': return [];
    case 'tool_call': return [{ type: 'tool_use', id: part.id, name: part.name, input: part.input }];
    case 'tool_result': {
      const pictures = part.pictures.flatMap((p) => imageParam(p.type, p.data)).flatMap((b) => (b.type === 'image' ? [b] : []));
      return [{ type: 'tool_result', tool_use_id: part.id, is_error: part.isError, content: [...(part.text ? [{ type: 'text' as const, text: part.text }] : []), ...pictures] }];
    }
    default: { const unknown: never = part; return unknown; }
  }
}

function cached(block: ContentBlockParam, mark: CacheMark): ContentBlockParam {
  if (block.type === 'text' || block.type === 'image' || block.type === 'tool_use' || block.type === 'tool_result') return { ...block, cache_control: mark };
  return block;
}

function markLast(content: ContentBlockParam[] | undefined, mark: CacheMark) {
  const at = content?.findLastIndex((b) => b.type !== 'thinking') ?? -1;
  const block = content?.[at];
  if (content && block) content[at] = cached(block, mark);
}

export function anthropicMessages(messages: Message[], mark: CacheMark = SHORT_CACHE): MessageParam[] {
  const shaped = messages.map((m) => ({ role: m.role, content: m.parts.flatMap(partParams) })).filter((m) => m.content.length > 0);
  markLast(shaped.at(-1)?.content, mark);
  markLast(shaped.slice(0, -1).findLast((m) => m.role === 'user')?.content, mark);
  return shaped;
}

function anthropicTools(tools: ToolDecl[], mark: CacheMark): Tool[] {
  return tools.map((t, i) => ({ name: t.name, description: t.description, input_schema: { ...t.inputSchema }, ...(i === tools.length - 1 ? { cache_control: mark } : {}) }));
}

function partOf(block: ContentBlock): Part[] {
  if (block.type === 'text') return block.text ? [{ type: 'text', text: block.text }] : [];
  if (block.type === 'thinking') return [{ type: 'thinking', text: block.thinking, signature: block.signature }];
  if (block.type === 'tool_use') return [{ type: 'tool_call', id: block.id, name: block.name, input: isRecord(block.input) ? block.input : {} }];
  return [];
}

export const anthropicUsage = (usage: SdkUsage): Usage => {
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheWriteHour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return { input: usage.input_tokens + cacheRead + cacheWrite, output: usage.output_tokens, cacheRead, cacheWrite, ...(cacheWriteHour ? { cacheWriteHour } : {}) };
};

const LENGTH_STOPS = new Set(['max_tokens', 'model_context_window_exceeded']);
function stopOf(reason: string | null, parts: Part[]): Stop {
  if (reason === 'refusal') return 'refusal';
  if (parts.some((p) => p.type === 'tool_call') && !LENGTH_STOPS.has(reason ?? '')) return 'tools';
  return LENGTH_STOPS.has(reason ?? '') ? 'length' : 'done';
}

function thinkingOf(request: TurnRequest, output: number, shape: ModelShape): ReturnType<typeof anthropicThinking> {
  const chosen = anthropicThinking(request.model, request.effort, output, shape);
  if (!request.dropMismatchedThinking || !bindsThinking(request.model, shape)) return chosen;
  if (chosen.thinking && chosen.thinking.type !== 'adaptive') return chosen;
  const thinking = { type: 'adaptive' as const, block_binding: { prefix_mismatch_behavior: 'drop_block' } };
  return { ...chosen, thinking };
}

export function anthropicRequest(request: TurnRequest, output: number, shape: ModelShape = UNKNOWN_SHAPE): MessageCreateParamsNonStreaming {
  const mark = cacheMark(request.cacheTtl, shape);
  return {
    model: request.model,
    max_tokens: output,
    system: [{ type: 'text', text: request.system, cache_control: mark }],
    messages: anthropicMessages(request.messages, mark),
    ...(request.tools.length ? { tools: anthropicTools(request.tools, mark) } : {}),
    ...thinkingOf(request, output, shape),
  };
}

function signatureAt(body: MessageCreateParamsNonStreaming, path: string | undefined): string {
  const at = BLOCK_PATH.exec(path ?? '');
  const content = at ? body.messages[Number(at[1])]?.content : undefined;
  const block = Array.isArray(content) && at ? content[Number(at[2])] : undefined;
  return block?.type === 'thinking' ? block.signature : block?.type === 'redacted_thinking' ? block.data : '';
}

export function lostThoughts(body: MessageCreateParamsNonStreaming, message: unknown): LostThought[] {
  const read = Transformations.safeParse(message);
  const found = read.success ? read.data.input_transformations ?? [] : [];
  return found.map((t) => ({ type: t.type, reason: t.reason ?? '', key: thoughtKey(signatureAt(body, t.path) || (t.path ?? '')) }));
}

export interface AnthropicStreams {
  messages: { stream(body: MessageCreateParamsNonStreaming, options: { signal: AbortSignal; headers?: Record<string, string> }): AsyncIterable<MessageStreamEvent> & { finalMessage(): Promise<SdkMessage> } };
}

export async function* anthropicTurn(client: AnthropicStreams, request: TurnRequest, output: number, quiet: Quiet = unguarded, shape: ModelShape = UNKNOWN_SHAPE): AsyncGenerator<TurnEvent> {
  const body = anthropicRequest(request, output, shape);
  const headers = bindsThinking(request.model, shape) ? { headers: { 'anthropic-beta': THINKING_BINDING_BETA } } : {};
  const stream = client.messages.stream(body, { signal: request.signal, ...headers });
  let lost: LostThought[] = [];
  for await (const ev of quiet(stream)) {
    if (ev.type === 'message_start') lost = lostThoughts(body, ev.message);
    else if (ev.type === 'message_delta') yield { kind: 'output', tokens: ev.usage.output_tokens };
    else if (ev.type === 'content_block_start' && ev.content_block.type === 'thinking') yield { kind: 'thinking', on: true };
    else if (ev.type === 'content_block_stop') yield { kind: 'thinking', on: false };
    else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') yield { kind: 'text', text: ev.delta.text, thinking: false };
    else if (ev.type === 'content_block_delta' && ev.delta.type === 'thinking_delta') yield { kind: 'text', text: ev.delta.thinking, thinking: true };
  }
  const final = await stream.finalMessage();
  const parts = final.content.flatMap(partOf);
  const answer: Answer = { message: { role: 'assistant', parts }, stop: stopOf(final.stop_reason, parts), refusal: final.stop_details?.explanation ?? '', usage: anthropicUsage(final.usage), ...(lost.length ? { lost } : {}) };
  yield { kind: 'answer', answer };
}
