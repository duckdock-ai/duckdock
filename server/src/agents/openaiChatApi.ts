import OpenAI from 'openai';
import { NO_KEY, open } from './connections.js';
import { sdkApi, type Reached } from './sdkApi.js';
import { OPENAI_PICTURE_EDGE } from './openaiApi.js';
import { chatCompat, imagePart, openaiChatTurns, withoutThinking, type ChatCompat, type ChatStreams } from './openaiChatTurn.js';
import { modelPort } from './modelPort.js';
import { chosenProperties, llamaServerWindow } from './modelLimits.js';
import { providerAt } from './modelCatalog.js';

interface ChatClient { sdk: OpenAI; compat: ChatCompat }

function clientOf(connection: Reached): ChatClient | null {
  if (connection.auth !== 'endpoint' || !URL.canParse(connection.base_url)) return null;
  const secret = connection.secret ? open(connection.secret) : '';
  return { sdk: new OpenAI({ baseURL: connection.base_url, apiKey: secret || NO_KEY }), compat: chatCompat(connection.base_url) };
}

const streamsOf = (sdk: OpenAI): ChatStreams => ({ stream: (body, signal) => sdk.chat.completions.create(body, { signal }) });

export const openaiChatApi = sdkApi<ChatClient>({
  clientOf,
  pictureEdge: OPENAI_PICTURE_EDGE,
  listed: async ({ sdk }) => {
    const ids: string[] = [];
    for await (const model of sdk.models.list()) ids.push(model.id);
    return ids.sort().map((id) => ({ id, name: id }));
  },
  ask: async ({ sdk, compat }, { system, prompt, images = [] }, model) => {
    const content = images.length ? [{ type: 'text' as const, text: prompt }, ...images.map((p) => imagePart(p.type, p.data))] : prompt;
    const response = await sdk.chat.completions.create({ model, messages: [{ role: compat.developerRole ? 'developer' : 'system', content: system }, { role: 'user', content }] });
    const text = withoutThinking(response.choices[0]?.message.content ?? '').trim();
    return { text, spent: { tokens_in: response.usage?.prompt_tokens ?? 0, tokens_out: response.usage?.completion_tokens ?? 0 } };
  },
  port: ({ sdk, compat }, connection) => {
    const chosen = chosenProperties(connection.properties);
    const own = sdk.withOptions({ maxRetries: 0 });
    const place = providerAt(own.baseURL) ? { baseUrl: own.baseURL, chosen } : { baseUrl: own.baseURL, chosen, own: (model: string) => llamaServerWindow(own.baseURL, own.apiKey ?? '', model) };
    return modelPort(place, openaiChatTurns(streamsOf(own), compat));
  },
});
