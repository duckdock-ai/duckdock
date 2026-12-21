import type { Connection } from '../db.js';
import type { ModelPort, Picture } from './adapters/duckdock/transcript.js';
import type { Billed } from '../shapes/tokens.shared.js';
import type { Searched } from './webSearch.js';

export const SERVICE_ANSWER_TOKENS = 16_000;
export interface Asked { system: string; prompt: string; images?: Picture[]; model?: string | undefined; connectionId?: string | null }
export interface Answered { text: string; spent: Billed }
export interface ListedModel { id: string; name: string }
export type Reached = Pick<Connection, 'auth' | 'secret' | 'base_url'> & Partial<Pick<Connection, 'properties'>>;
export interface DirectApi {
  reaches: (connection: Reached) => boolean;
  listed: (connection: Reached) => Promise<ListedModel[]>;
  ask: (connection: Reached, asked: Asked, model: string) => Promise<Answered>;
  port: (connection: Reached) => ModelPort;
  searches: (connection: Reached) => boolean;
  search: (connection: Reached, query: string, model: string, signal: AbortSignal) => Promise<Searched>;
  pictureEdge: number;
}

interface SdkParts<Client> {
  clientOf: (connection: Reached) => Client | null;
  listed: (client: Client) => Promise<ListedModel[]>;
  ask: (client: Client, asked: Asked, model: string) => Promise<Answered>;
  port: (client: Client, connection: Reached) => ModelPort;
  searches?: (connection: Reached) => boolean;
  search?: (client: Client, query: string, model: string, signal: AbortSignal) => Promise<Searched>;
  pictureEdge: number;
}

export function sdkApi<Client>({ clientOf, listed, ask, port, searches, search, pictureEdge }: SdkParts<Client>): DirectApi {
  const reached = (connection: Reached): Client => {
    const client = clientOf(connection);
    if (!client) throw new Error('this connection has no client for its SDK');
    return client;
  };
  return {
    pictureEdge,
    reaches: (connection) => clientOf(connection) !== null,
    listed: (connection) => listed(reached(connection)),
    ask: (connection, asked, model) => ask(reached(connection), asked, model),
    port: (connection) => port(reached(connection), connection),
    searches: (connection) => !!search && clientOf(connection) !== null && (searches?.(connection) ?? true),
    search: async (connection, query, model, signal) => {
      if (!search) throw new Error('this connection has no web search');
      return search(reached(connection), query, model, signal);
    },
  };
}
