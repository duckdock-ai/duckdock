import { randomUUID } from 'node:crypto';
import type { ChatCompletionContentPart, ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam, ChatCompletionToolMessageParam } from 'openai/resources/chat/completions';
import { z } from 'zod';
import { argumentsOf, repairedInput, toolNameFor, unparsedOf } from './adapters/duckdock/toolCallRepair.js';
import type { Answer, Message, Part, Stop, ToolDecl, TurnEvent, TurnRequest, Usage } from './adapters/duckdock/transcript.js';
import { chatEffort, UNKNOWN_SHAPE, type ModelShape } from './modelEffort.js';
import type { ShapedTurn } from './modelPort.js';
import { unguarded, type Quiet } from './modelRetry.js';
import { dataUrl } from './openaiTurn.js';
import { textCallBlock, textToolCalls, textToolResponse, textToolsPrompt } from './textToolCalls.js';

export interface ChatCompat {
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
  developerRole: boolean;
  usageInStream: boolean;
  toolResultName: boolean;
  store: boolean;
  cacheKey: boolean;
}

const OPENAI_HOSTS = [/^api\.openai\.com$/, /\.openai\.azure\.com$/, /\.cognitiveservices\.azure\.com$/, /\.services\.ai\.azure\.com$/];
const COMPLETION_TOKENS_HOSTS = [/^api\.groq\.com$/];
const MISTRAL_HOSTS = [/^api\.mistral\.ai$/, /^codestral\.mistral\.ai$/];
const NO_TOOLS_SUPPORT = /does not support tools|tools? (?:are |is )?not supported|tool (?:use|calling|calls) (?:is |are )?not supported|does not support (?:function|tool) calling/i;
const THINK_BLOCK = /^\s*<think>[\s\S]*?<\/think>\s*/;
const BAD_REQUEST = 400;

const hostOf = (baseUrl: string): string => URL.parse(baseUrl)?.hostname.toLowerCase() ?? '';
const onHost = (host: string, patterns: RegExp[]) => patterns.some((p) => p.test(host));

export function chatCompat(baseUrl: string): ChatCompat {
  const host = hostOf(baseUrl);
  const openai = onHost(host, OPENAI_HOSTS);
  const mistral = onHost(host, MISTRAL_HOSTS);
  return {
    maxTokensField: openai || onHost(host, COMPLETION_TOKENS_HOSTS) ? 'max_completion_tokens' : 'max_tokens',
    developerRole: openai,
    usageInStream: !mistral,
    toolResultName: mistral,
    store: openai,
    cacheKey: openai,
  };
}

export type ChatBody = ChatCompletionCreateParamsStreaming;
type ToolMessage = ChatCompletionToolMessageParam & { name?: string };
type ToolResult = Extract<Part, { type: 'tool_result' }>;
type ToolCall = Extract<Part, { type: 'tool_call' }>;
interface Shaping { compat: ChatCompat; textual: boolean; images: boolean; names: Map<string, string> }
export const IMAGES_LEFT_OUT = (count: number) => `[${count} image(s) left out: this model does not read images]`;

export const imagePart = (type: string, data: string): ChatCompletionContentPart => ({ type: 'image_url', image_url: { url: dataUrl(type, data) } });
const resultText = (r: ToolResult) => (r.isError ? `Error: ${r.text}` : r.text);

function toolMessage(r: ToolResult, shaping: Shaping): ToolMessage {
  const name = shaping.names.get(r.id);
  const message: ToolMessage = { role: 'tool', tool_call_id: r.id, content: resultText(r) };
  if (shaping.compat.toolResultName && name) message.name = name;
  return message;
}

function userContent(parts: Part[], lead: string[], readsImages: boolean): ChatCompletionMessageParam[] {
  const pictures = parts.flatMap((p) => (p.type === 'image' ? [imagePart(p.picture.type, p.picture.data)] : p.type === 'tool_result' ? p.pictures.map((pic) => imagePart(pic.type, pic.data)) : []));
  const images = readsImages ? pictures : [];
  const texts = [...lead, ...parts.flatMap((p) => (p.type === 'text' && p.text ? [p.text] : [])), ...(pictures.length && !readsImages ? [IMAGES_LEFT_OUT(pictures.length)] : [])];
  if (!texts.length && !images.length) return [];
  if (!images.length) return [{ role: 'user', content: texts.join('\n\n') }];
  return [{ role: 'user', content: [...texts.map((text): ChatCompletionContentPart => ({ type: 'text', text })), ...images] }];
}

function userMessages(parts: Part[], shaping: Shaping): ChatCompletionMessageParam[] {
  const results = parts.flatMap((p) => (p.type === 'tool_result' ? [p] : []));
  if (shaping.textual) return userContent(parts, results.map((r) => textToolResponse(shaping.names.get(r.id) ?? '', r.text, r.isError)), shaping.images);
  return [...results.map((r) => toolMessage(r, shaping)), ...userContent(parts, [], shaping.images)];
}

const callArguments = (call: ToolCall) => unparsedOf(call.input) ?? JSON.stringify(call.input);

function assistantMessages(parts: Part[], shaping: Shaping): ChatCompletionMessageParam[] {
  const text = parts.flatMap((p) => (p.type === 'text' && p.text ? [p.text] : [])).join('\n');
  const calls = parts.flatMap((p) => (p.type === 'tool_call' ? [p] : []));
  for (const call of calls) shaping.names.set(call.id, call.name);
  if (shaping.textual) {
    const content = [text, ...calls.map((c) => textCallBlock(c.name, callArguments(c)))].filter(Boolean).join('\n');
    return content ? [{ role: 'assistant', content }] : [];
  }
  if (!calls.length) return text ? [{ role: 'assistant', content: text }] : [];
  return [{ role: 'assistant', content: text || null, tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: callArguments(c) } })) }];
}

export function chatMessages(request: Pick<TurnRequest, 'system' | 'tools' | 'messages'>, compat: ChatCompat, textual: boolean, images = true): ChatCompletionMessageParam[] {
  const shaping: Shaping = { compat, textual, images, names: new Map() };
  const system = textual && request.tools.length ? `${request.system}\n\n${textToolsPrompt(request.tools)}` : request.system;
  const head: ChatCompletionMessageParam = compat.developerRole ? { role: 'developer', content: system } : { role: 'system', content: system };
  return [head, ...request.messages.flatMap((m: Message) => (m.role === 'user' ? userMessages(m.parts, shaping) : assistantMessages(m.parts, shaping)))];
}

export function chatRequest(request: TurnRequest, output: number, compat: ChatCompat, textual = false, shape: ModelShape = UNKNOWN_SHAPE): ChatBody {
  const effort = chatEffort(request.model, request.effort, shape);
  const native = !textual && request.tools.length > 0;
  const limit = compat.maxTokensField === 'max_completion_tokens' ? { max_completion_tokens: output } : { max_tokens: output };
  return {
    model: request.model,
    messages: chatMessages(request, compat, textual, shape.images !== false),
    stream: true,
    ...(compat.usageInStream ? { stream_options: { include_usage: true } } : {}),
    ...limit,
    ...(native ? { tools: request.tools.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: { ...t.inputSchema } } })) } : {}),
    ...(compat.store ? { store: false } : {}),
    ...(effort ? { reasoning_effort: effort } : {}),
    ...(compat.cacheKey && request.sessionId ? { prompt_cache_key: request.sessionId } : {}),
  };
}

const count = z.number().nullish();
const usageShape = z.object({ prompt_tokens: count, completion_tokens: count, prompt_tokens_details: z.object({ cached_tokens: count, cache_write_tokens: count }).nullish(), prompt_cache_hit_tokens: count, cached_tokens: count }).nullish();
const callDelta = z.object({ index: count, id: z.string().nullish(), function: z.object({ name: z.string().nullish(), arguments: z.string().nullish() }).nullish() });
const deltaShape = z.object({ content: z.string().nullish(), reasoning_content: z.string().nullish(), reasoning: z.string().nullish(), refusal: z.string().nullish(), tool_calls: z.array(callDelta).nullish() }).nullish();
const chunkShape = z.object({ choices: z.array(z.object({ delta: deltaShape, finish_reason: z.string().nullish(), usage: usageShape })).nullish(), usage: usageShape });
type CallDelta = z.infer<typeof callDelta>;

interface Pending { index: number; id: string; name: string; args: string }
interface Assembly { text: string; refusal: string; thinking: boolean; calls: Pending[]; finish: string; usage: Usage | null }

function usageOf(u: z.infer<typeof usageShape>): Usage | null {
  if (!u) return null;
  const cacheRead = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? u.cached_tokens ?? 0;
  return { input: u.prompt_tokens ?? 0, output: u.completion_tokens ?? 0, cacheRead, cacheWrite: u.prompt_tokens_details?.cache_write_tokens ?? 0 };
}

function pendingFor(state: Assembly, d: CallDelta): Pending {
  const byIndex = d.index === null || d.index === undefined ? undefined : state.calls.findLast((c) => c.index === d.index);
  const last = state.calls.at(-1);
  const same = byIndex ?? (d.id ? state.calls.find((c) => c.id === d.id) : last);
  if (same && !(d.id && same.id && d.id !== same.id)) return same;
  const fresh: Pending = { index: d.index ?? state.calls.length, id: '', name: '', args: '' };
  state.calls.push(fresh);
  return fresh;
}

function takeCall(state: Assembly, d: CallDelta) {
  const call = pendingFor(state, d);
  if (d.id && !call.id) call.id = d.id;
  const name = d.function?.name;
  if (name && name !== call.name) call.name = call.name && !name.startsWith(call.name) ? call.name + name : name;
  call.args += d.function?.arguments ?? '';
}

function* thinkingOf(state: Assembly, delta: NonNullable<z.infer<typeof deltaShape>>): Generator<TurnEvent> {
  const reasons = !!(delta.reasoning_content || delta.reasoning);
  const answers = !!(delta.content || delta.tool_calls?.length);
  if (reasons && !state.thinking) { state.thinking = true; yield { kind: 'thinking', on: true }; }
  if (answers && state.thinking) { state.thinking = false; yield { kind: 'thinking', on: false }; }
}

function* take(state: Assembly, raw: unknown): Generator<TurnEvent> {
  const chunk = chunkShape.safeParse(raw);
  if (!chunk.success) return;
  const choice = chunk.data.choices?.[0];
  state.usage = usageOf(chunk.data.usage) ?? usageOf(choice?.usage) ?? state.usage;
  if (choice?.finish_reason) state.finish = choice.finish_reason;
  const delta = choice?.delta;
  if (!delta) return;
  yield* thinkingOf(state, delta);
  const reasoned = delta.reasoning_content || delta.reasoning;
  if (reasoned) yield { kind: 'text', text: reasoned, thinking: true };
  if (delta.content) yield { kind: 'text', text: delta.content, thinking: false };
  state.text += delta.content ?? '';
  state.refusal += delta.refusal ?? '';
  for (const d of delta.tool_calls ?? []) takeCall(state, d);
}

const schemaOf = (tools: ToolDecl[], name: string): Record<string, unknown> => ({ ...tools.find((t) => t.name === name)?.inputSchema });

function nativeCalls(state: Assembly, tools: ToolDecl[]): Part[] {
  const names = tools.map((t) => t.name);
  return state.calls.filter((c) => c.name).map((c): Part => {
    const name = toolNameFor(c.name, names) ?? c.name;
    return { type: 'tool_call', id: c.id || `call_${randomUUID()}`, name, input: argumentsOf(c.args, schemaOf(tools, name)) };
  });
}

export const withoutThinking = (text: string): string => text.replace(THINK_BLOCK, '');

function partsOf(state: Assembly, tools: ToolDecl[]): Part[] {
  const text = withoutThinking(state.text);
  const native = nativeCalls(state, tools);
  if (native.length) return [...(text.trim() ? [{ type: 'text' as const, text }] : []), ...native];
  const written = state.finish === 'length' ? null : textToolCalls(text, tools);
  if (written) return written.map((c): Part => ({ type: 'tool_call', id: `call_${randomUUID()}`, name: c.name, input: repairedInput(c.input, schemaOf(tools, c.name)) }));
  return text.trim() ? [{ type: 'text', text }] : [];
}

function stopOf(state: Assembly, parts: Part[]): Stop {
  if (state.refusal || state.finish === 'content_filter') return 'refusal';
  if (state.finish === 'length') return 'length';
  return parts.some((p) => p.type === 'tool_call') ? 'tools' : 'done';
}

export interface ChatStreams { stream(body: ChatBody, signal: AbortSignal): Promise<AsyncIterable<unknown>> }

export interface ChatWay { compat: ChatCompat; textual?: boolean; quiet?: Quiet; shape?: ModelShape }

export async function* openaiChatTurn(client: ChatStreams, request: TurnRequest, output: number, way: ChatWay): AsyncGenerator<TurnEvent> {
  const state: Assembly = { text: '', refusal: '', thinking: false, calls: [], finish: '', usage: null };
  const quiet = way.quiet ?? unguarded;
  const body = chatRequest(request, output, way.compat, way.textual === true, way.shape);
  for await (const raw of quiet(await client.stream(body, request.signal))) yield* take(state, raw);
  if (state.thinking) yield { kind: 'thinking', on: false };
  const parts = partsOf(state, request.tools);
  const usage = state.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const answer: Answer = { message: { role: 'assistant', parts }, stop: stopOf(state, parts), refusal: state.refusal, usage };
  yield { kind: 'output', tokens: usage.output };
  yield { kind: 'answer', answer };
}

export const refusesTools = (error: unknown): boolean => error instanceof Error && 'status' in error && error.status === BAD_REQUEST && NO_TOOLS_SUPPORT.test(error.message);

export function openaiChatTurns(client: ChatStreams, compat: ChatCompat): ShapedTurn {
  const textual = new Set<string>();
  return async function* (request, output, quiet, shape) {
    const way: ChatWay = { compat, quiet, shape, textual: textual.has(request.model) || shape.tools === false };
    if (way.textual || !request.tools.length) { yield* openaiChatTurn(client, request, output, way); return; }
    try { yield* openaiChatTurn(client, request, output, way); }
    catch (error) {
      if (!refusesTools(error)) throw error;
      textual.add(request.model);
      yield* openaiChatTurn(client, request, output, { ...way, textual: true });
    }
  };
}
