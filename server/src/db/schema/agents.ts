import { type AnySQLiteColumn, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { places } from './places.js';
import type { Way } from '../../shapes/ways.shared.js';
import type { BudgetPeriod } from '../../shapes/budget.shared.js';
import { checkState } from './columns.js';
import { tasks } from './tasks.js';

export const MAX_TURNS = 80;

export const agents = sqliteTable('agents', {
    id: text().primaryKey(),
    name: text().notNull(),
    role: text().notNull().default('coder'),
    runtime: text().notNull().default('claude-code'),
    model: text().notNull().default(''),
    prompt: text().notNull().default(''),
    max_turns: integer().notNull().default(MAX_TURNS),
    created: integer().notNull(),
    connection_id: text().references((): AnySQLiteColumn => connections.id, { onDelete: 'set null' }),
    place_id: text().references((): AnySQLiteColumn => places.id, { onDelete: 'set null' }),
    browser: integer().notNull().default(0),
    skills: text().notNull().default('[]'),
    look: text().notNull().default(''),
    about: text().notNull().default(''),
    read_only: integer().notNull().default(0),
    internet: text().notNull().default('open'),
    effort: text().notNull().default(''),
    subagents: integer().notNull().default(0),
    seed: text().notNull().default(''),
    seed_hash: text().notNull().default(''),
});

export const connections = sqliteTable('connections', {
    id: text().primaryKey(),
    name: text().notNull(),
    runtime: text().notNull(),
    auth: text().$type<Way>().notNull().default('local'),
    secret: text().notNull().default(''),
    ...checkState,
    version: text().notNull().default(''),
    created: integer().notNull(),
    limited_until: integer(),
    provider: text().notNull().default(''),
    base_url: text().notNull().default(''),
    models: text().notNull().default(''),
    reason: text().notNull().default(''),
    config_dir: text().notNull().default(''),
    account: text().notNull().default(''),
    budget: integer().notNull().default(0),
    budget_period: text().$type<BudgetPeriod>().notNull().default('none'),
    budget_since: integer(),
    admin_secret: text().notNull().default(''),
    properties: text().notNull().default('{}'),
    runs_here: integer().notNull().default(0),
});

export const toolServers = sqliteTable('tool_servers', {
    id: text().primaryKey(),
    name: text().notNull(),
    slug: text().notNull(),
    kind: text().$type<'http' | 'stdio'>().notNull().default('http'),
    target: text().notNull().default(''),
    secrets: text().notNull().default(''),
    enabled: integer().notNull().default(1),
    ...checkState,
    created: integer().notNull(),
});

export const serviceConnections = sqliteTable('service_connections', {
    id: text().primaryKey(),
    service: text().notNull(),
    name: text().notNull(),
    fields: text().notNull().default(''),
    ...checkState,
    reason: text().notNull().default(''),
    created: integer().notNull(),
    account: text().notNull().default(''),
    person_id: text().notNull().default(''),
});

export const agentSessions = sqliteTable('agent_sessions', {
    id: text().primaryKey(),
    task_id: text().references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    system: text().notNull(),
    created: integer().notNull(),
});

export const agentSessionEntries = sqliteTable('agent_session_entries', {
    session_id: text().notNull().references((): AnySQLiteColumn => agentSessions.id, { onDelete: 'cascade' }),
    seq: integer().notNull(),
    kind: text().$type<'message' | 'compaction' | 'shell' | 'tools' | 'binding'>().notNull(),
    body: text().notNull(),
    created: integer().notNull(),
}, (table) => [primaryKey({ columns: [table.session_id, table.seq] })]);

export type Agent = typeof agents.$inferSelect;
export type AgentSession = typeof agentSessions.$inferSelect;
export type AgentSessionEntry = typeof agentSessionEntries.$inferSelect;
export type ServiceConnection = typeof serviceConnections.$inferSelect;
export type Connection = typeof connections.$inferSelect;
export type ToolServer = typeof toolServers.$inferSelect;
