import type Anthropic from '@anthropic-ai/sdk';
import type { ContentBlock, ContentBlockParam, Message as SdkMessage, MessageCreateParamsNonStreaming, MessageParam, MessageStreamEvent, Tool, Usage as SdkUsage } from '@anthropic-ai/sdk/resources/messages';
import type { Answer, Message, ModelLimits, Part, Stop, ToolDecl, TurnEvent, TurnRequest, Usage } from './adapters/duckdock/transcript.js';

export const DEFAULT_OUTPUT_TOKENS = 16_000;
export const OUTPUT_TOKENS_CAP = 32_000;
const CACHE = { type: 'ephemeral' } as const;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type ImageType = (typeof IMAGE_TYPES)[number];
const imageType = (type: string): ImageType | undefined => IMAGE_TYPES.find((t) => t === type);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function imageParam(type: string, data: string): ContentBlockParam[] {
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

function cached(block: ContentBlockParam): ContentBlockParam {
  if (block.type === 'text' || block.type === 'image' || block.type === 'tool_use' || block.type === 'tool_result') return { ...block, cache_control: CACHE };
  return block;
}

export function anthropicMessages(messages: Message[]): MessageParam[] {
  const shaped = messages.map((m) => ({ role: m.role, content: m.parts.flatMap(partParams) })).filter((m) => m.content.length > 0);
  const last = shaped.at(-1);
  if (last) {
    const at = last.content.findLastIndex((b) => b.type !== 'thinking');
    const block = last.content[at];
    if (block) last.content[at] = cached(block);
  }
  return shaped;
}

function anthropicTools(tools: ToolDecl[]): Tool[] {
  return tools.map((t, i) => ({ name: t.name, description: t.description, input_schema: { ...t.inputSchema }, ...(i === tools.length - 1 ? { cache_control: CACHE } : {}) }));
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
  return { input: usage.input_tokens + cacheRead + cacheWrite, output: usage.output_tokens, cacheRead, cacheWrite };
};

const LENGTH_STOPS = new Set(['max_tokens', 'model_context_window_exceeded']);
function stopOf(reason: string | null, parts: Part[]): Stop {
  if (reason === 'refusal') return 'refusal';
  if (parts.some((p) => p.type === 'tool_call') && !LENGTH_STOPS.has(reason ?? '')) return 'tools';
  return LENGTH_STOPS.has(reason ?? '') ? 'length' : 'done';
}

export function anthropicRequest(request: TurnRequest, output: number): MessageCreateParamsNonStreaming {
  return {
    model: request.model,
    max_tokens: output,
    system: [{ type: 'text', text: request.system, cache_control: CACHE }],
    messages: anthropicMessages(request.messages),
    ...(request.tools.length ? { tools: anthropicTools(request.tools) } : {}),
    ...(request.effort ? { thinking: { type: 'adaptive' }, output_config: { effort: request.effort } } : {}),
  };
}

export interface AnthropicStreams {
  messages: { stream(body: MessageCreateParamsNonStreaming, options: { signal: AbortSignal }): AsyncIterable<MessageStreamEvent> & { finalMessage(): Promise<SdkMessage> } };
}

export async function* anthropicTurn(client: AnthropicStreams, request: TurnRequest, output: number): AsyncGenerator<TurnEvent> {
  const stream = client.messages.stream(anthropicRequest(request, output), { signal: request.signal });
  for await (const ev of stream) {
    if (ev.type === 'message_delta') yield { kind: 'output', tokens: ev.usage.output_tokens };
    else if (ev.type === 'content_block_start' && ev.content_block.type === 'thinking') yield { kind: 'thinking', on: true };
    else if (ev.type === 'content_block_stop') yield { kind: 'thinking', on: false };
  }
  const final = await stream.finalMessage();
  const parts = final.content.flatMap(partOf);
  const answer: Answer = { message: { role: 'assistant', parts }, stop: stopOf(final.stop_reason, parts), refusal: final.stop_details?.explanation ?? '', usage: anthropicUsage(final.usage) };
  yield { kind: 'answer', answer };
}

export async function anthropicLimits(client: Anthropic, model: string): Promise<ModelLimits> {
  const info = await client.models.retrieve(model).catch(() => null);
  return { window: info?.max_input_tokens ?? null, output: Math.min(info?.max_tokens ?? DEFAULT_OUTPUT_TOKENS, OUTPUT_TOKENS_CAP) };
}
