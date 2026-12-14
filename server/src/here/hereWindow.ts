import { directApiOf } from '../agents/directApi.js';
import { catalogModel } from '../agents/modelCatalog.js';
import { getConnection } from '../db.js';

export async function windowOf(connectionId: string, model: string): Promise<number | null> {
  const connection = getConnection(connectionId);
  const api = directApiOf(connection);
  const limits = api && connection ? await api.port(connection).limits(model).catch(() => null) : null;
  return limits?.window ?? catalogModel(null, model)?.context ?? null;
}
