const BAD_GATEWAY = 502;
const SERVICE_UNAVAILABLE = 503;
const GATEWAY_TIMEOUT = 504;
const GATEWAY_STATUSES: readonly number[] = [BAD_GATEWAY, SERVICE_UNAVAILABLE, GATEWAY_TIMEOUT];

export class ServerUnreachable extends Error {
  constructor() {
    super('unreachable');
    this.name = 'ServerUnreachable';
  }
}

const cancelled = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

export async function reachServer(send: () => Promise<Response>): Promise<Response> {
  const res = await send().catch((error: unknown) => {
    if (cancelled(error)) throw error;
    throw new ServerUnreachable();
  });
  if (GATEWAY_STATUSES.includes(res.status)) throw new ServerUnreachable();
  return res;
}
