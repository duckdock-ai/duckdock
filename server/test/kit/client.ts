import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { LOCAL_HEADER } from '../../src/platform/request.shared.js';

export type Fetcher = (path: string, init?: RequestInit) => Promise<Response>;

export interface DockClient {
  home: string;
  call: <T>(command: string, input: Record<string, unknown>, shape: z.ZodType<T>) => Promise<T>;
  get: <T>(path: string, shape: z.ZodType<T>) => Promise<T>;
  raw: (path: string, init?: RequestInit) => Promise<Response>;
  upload: (projectId: string, name: string, bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
}

async function read<T>(response: Response, shape: z.ZodType<T>): Promise<T> {
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  return shape.parse(JSON.parse(text));
}

export const localKey = (home: string): string => readFileSync(join(home, 'local.key'), 'utf8').trim();

export function dockClient(home: string, fetcher: Fetcher): DockClient {
  const key = localKey(home);
  const headers = { [LOCAL_HEADER]: key, 'content-type': 'application/json' };
  const raw = (path: string, init: RequestInit = {}) => fetcher(path, { ...init, headers: { [LOCAL_HEADER]: key, ...(init.headers ?? {}) } });
  return {
    home,
    call: async <T>(command: string, input: Record<string, unknown>, shape: z.ZodType<T>) => (await read(await fetcher(`/api/commands/${command}`, { method: 'POST', headers, body: JSON.stringify(input) }), z.object({ output: shape }))).output,
    get: async <T>(path: string, shape: z.ZodType<T>) => read(await fetcher(path, { headers }), shape),
    raw,
    upload: async (projectId: string, name: string, bytes: Uint8Array<ArrayBuffer>) => {
      const form = new FormData();
      form.set('file', new File([bytes], name));
      return (await read(await raw(`/api/projects/${projectId}/files`, { method: 'POST', body: form }), z.object({ id: z.string() }))).id;
    },
  };
}
