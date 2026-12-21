import OpenAI from 'openai';
import { open } from './connections.js';
import { sdkApi, type Reached } from './sdkApi.js';
import { dataUrl, openaiTurn } from './openaiTurn.js';
import { modelPort } from './modelPort.js';
import { chosenProperties } from './modelLimits.js';
import { openaiSearch } from './webSearch.js';

const NOT_CHAT_PREFIXES = ['babbage', 'davinci', 'computer-use', 'dall-e', 'text-embedding', 'tts', 'whisper', 'omni-moderation', 'sora'];
const NOT_CHAT_PARTS = ['-image', '-transcribe', '-diarize', '-tts', '-realtime'];
export const chatModel = (id: string) => !NOT_CHAT_PREFIXES.some((prefix) => id.startsWith(prefix)) && !NOT_CHAT_PARTS.some((part) => id.includes(part)) && !(id.startsWith('gpt-') && id.includes('instruct'));

const clientOf = (connection: Reached): OpenAI | null => (connection.auth === 'api_key' && connection.secret ? new OpenAI({ apiKey: open(connection.secret) }) : null);

export const OPENAI_PICTURE_EDGE = 2048;
export const openaiApi = sdkApi<OpenAI>({
  clientOf,
  pictureEdge: OPENAI_PICTURE_EDGE,
  listed: async (client) => {
    const ids: string[] = [];
    for await (const model of client.models.list()) if (chatModel(model.id)) ids.push(model.id);
    return ids.sort().map((id) => ({ id, name: id }));
  },
  ask: async (client, { system, prompt, images = [] }, model) => {
    const input = images.length ? [{ role: 'user' as const, content: [{ type: 'input_text' as const, text: prompt }, ...images.map((p) => ({ type: 'input_image' as const, image_url: dataUrl(p.type, p.data), detail: 'auto' as const }))] }] : prompt;
    const response = await client.responses.create({ model, instructions: system, input, store: false });
    return { text: response.output_text.trim(), spent: { tokens_in: response.usage?.input_tokens ?? 0, tokens_out: response.usage?.output_tokens ?? 0 } };
  },
  port: (client, connection) => {
    const own = client.withOptions({ maxRetries: 0 });
    return modelPort({ baseUrl: own.baseURL, chosen: chosenProperties(connection.properties) }, (request, output, quiet, shape) => openaiTurn(own, request, output, quiet, shape));
  },
  search: (client, query, model, signal) => openaiSearch(client.withOptions({ maxRetries: 0 }), query, model, signal),
});
