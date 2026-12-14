import type { Connection } from '../db.js';
import type { ModelPort } from './adapters/duckdock/transcript.js';
import type { Billed } from '../shapes/tokens.shared.js';

export interface Asked { system: string; prompt: string; model?: string | undefined; connectionId?: string | null }
export interface Answered { text: string; spent: Billed }
export interface ListedModel { id: string; name: string }
export type Reached = Pick<Connection, 'auth' | 'secret' | 'base_url'>;
export interface DirectApi {
  reaches: (connection: Reached) => boolean;
  listed: (connection: Reached) => Promise<ListedModel[]>;
  ask: (connection: Reached, asked: Asked, model: string) => Promise<Answered>;
  port: (connection: Reached) => ModelPort;
}

interface SdkParts<Client> {
  clientOf: (connection: Reached) => Client | null;
  listed: (client: Client) => Promise<ListedModel[]>;
  ask: (client: Client, asked: Asked, model: string) => Promise<Answered>;
  port: (client: Client) => ModelPort;
}

export function sdkApi<Client>({ clientOf, listed, ask, port }: SdkParts<Client>): DirectApi {
  const reached = (connection: Reached): Client => {
    const client = clientOf(connection);
    if (!client) throw new Error('this connection has no client for its SDK');
    return client;
  };
  return {
    reaches: (connection) => clientOf(connection) !== null,
    listed: (connection) => listed(reached(connection)),
    ask: (connection, asked, model) => ask(reached(connection), asked, model),
    port: (connection) => port(reached(connection)),
  };
}
