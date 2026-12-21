import Anthropic from '@anthropic-ai/sdk';
import { NO_KEY, open } from './connections.js';
import { SERVICE_ANSWER_TOKENS, sdkApi, type Reached } from './sdkApi.js';
import { anthropicTurn, imageParam } from './anthropicTurn.js';
import { chosenProperties, type ModelPlace } from './modelLimits.js';
import { modelPort } from './modelPort.js';
import { providerAt } from './modelCatalog.js';
import { captureFor } from './requestCapture.js';
import { anthropicSearch } from './webSearch.js';


function clientOf(connection: Reached): Anthropic | null {
  const secret = connection.secret ? open(connection.secret) : '';
  if (connection.auth === 'endpoint') return new Anthropic({ baseURL: connection.base_url, authToken: secret || NO_KEY, apiKey: null });
  if (connection.auth === 'api_key' && secret) return new Anthropic({ apiKey: secret });
  return null;
}

export const ANTHROPIC_PICTURE_EDGE = 1568;
export const anthropicApi = sdkApi<Anthropic>({
  clientOf,
  pictureEdge: ANTHROPIC_PICTURE_EDGE,
  listed: async (client) => {
    const models: { id: string; name: string; created: number }[] = [];
    for await (const model of client.models.list()) models.push({ id: model.id, name: model.display_name || model.id, created: Date.parse(model.created_at) || 0 });
    return models.sort((a, b) => b.created - a.created).map(({ id, name }) => ({ id, name }));
  },
  ask: async (client, { system, prompt, images = [] }, model) => {
    const content = images.length ? [...images.flatMap((p) => imageParam(p.type, p.data)), { type: 'text' as const, text: prompt }] : prompt;
    const response = await client.messages.create({ model, max_tokens: SERVICE_ANSWER_TOKENS, system, messages: [{ role: 'user', content }] });
    if (response.stop_reason === 'refusal') throw new Error(response.stop_details?.explanation ?? 'refusal');
    const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('').trim();
    const usage = response.usage;
    const read = usage.cache_read_input_tokens ?? 0;
    const written = usage.cache_creation_input_tokens ?? 0;
    return { text, spent: { tokens_in: usage.input_tokens + read + written, tokens_out: usage.output_tokens, cache_read: read, cache_write: written, cache_write_hour: usage.cache_creation?.ephemeral_1h_input_tokens ?? 0 } };
  },
  port: (client, connection) => {
    const chosen = chosenProperties(connection.properties);
    const own = client.withOptions({ maxRetries: 0, streamIdleTimeout: null });
    const asked = async (model: string) => own.models.retrieve(model).then((info) => ({ window: info.max_input_tokens ?? null, output: info.max_tokens ?? null }));
    const place: ModelPlace = providerAt(own.baseURL) === 'anthropic' ? { baseUrl: own.baseURL, own: asked, chosen } : { baseUrl: own.baseURL, chosen };
    const sent = (sessionId: string | null | undefined) => { const fetch = captureFor(sessionId); return fetch ? own.withOptions({ fetch }) : own; };
    return modelPort(place, (request, output, quiet, shape) => anthropicTurn(sent(request.sessionId), request, output, quiet, shape));
  },
  searches: (connection) => connection.auth === 'api_key' || providerAt(connection.base_url) === 'anthropic',
  search: (client, query, model, signal) => anthropicSearch(client.withOptions({ maxRetries: 0 }), query, model, signal),
});
