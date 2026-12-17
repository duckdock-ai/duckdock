import { type AnySQLiteColumn, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';

export type ChatRole = 'user' | 'agent' | 'thinking' | 'tool' | 'plan' | 'system' | 'decision' | 'shell' | 'failure' | 'summary' | 'waiting' | 'knowledge' | 'follow_up' | 'interrupted' | 'action' | 'proposal';

export const chat = sqliteTable('chat', {
    id: integer().primaryKey({ autoIncrement: true }),
    project_id: projectId(),
    ts: integer().notNull(),
    role: text().$type<ChatRole>().notNull(),
    text: text().notNull(),
    images: text().notNull().default('[]'),
    conversation_id: text().references((): AnySQLiteColumn => conversations.id, { onDelete: 'cascade' }),
    uuid: text(),
    outcome: text().notNull().default(''),
}, (table) => [
  index('chat_project').on(table.project_id, table.id),
  index('chat_conversation').on(table.conversation_id, table.id),
]);

export const conversations = sqliteTable('conversations', {
    id: text().primaryKey(),
    project_id: projectId(),
    person_id: text().notNull().default(''),
    shared: integer().notNull().default(0),
    title: text().notNull().default(''),
    session_id: text(),
    session_runtime: text().notNull().default(''),
    session_connection: text().notNull().default(''),
    created: integer().notNull(),
    updated: integer().notNull(),
    archived: integer().notNull().default(0),
    mode: text().notNull().default('read'),
    remembered: integer().notNull().default(0),
    rewound: integer().notNull().default(0),
    resume_at: text(),
    context: text().notNull().default(''),
    ran_on: text().notNull().default(''),
    task_id: text(),
}, (table) => [
  index('conversations_task').on(table.task_id, table.person_id),
]);

export type ChatInputStatus = 'queued' | 'started' | 'done' | 'unknown' | 'dropped';

export const chatInputs = sqliteTable('chat_inputs', {
    id: text().primaryKey(),
    project_id: projectId(),
    conversation_id: text().notNull().references((): AnySQLiteColumn => conversations.id, { onDelete: 'cascade' }),
    request_id: text().notNull(),
    sender: text().notNull().default(''),
    digest: text().notNull(),
    payload: text().notNull(),
    status: text().$type<ChatInputStatus>().notNull(),
    seq: integer().notNull(),
    card: integer(),
    created: integer().notNull(),
    updated: integer().notNull(),
}, (table) => [
  uniqueIndex('chat_inputs_request').on(table.conversation_id, table.sender, table.request_id),
  index('chat_inputs_queue').on(table.project_id, table.status, table.seq),
]);

export const GOAL_STATUSES = ['active', 'reached', 'stopped', 'spent', 'late'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const leadGoals = sqliteTable('lead_goals', {
    id: text().primaryKey(),
    project_id: projectId(),
    conversation_id: text().notNull().references((): AnySQLiteColumn => conversations.id, { onDelete: 'cascade' }),
    person_id: text().notNull().default(''),
    text: text().notNull(),
    epic_id: text(),
    until: integer(),
    budget: real().notNull().default(0),
    status: text().$type<GoalStatus>().notNull(),
    started: integer().notNull(),
    ended: integer(),
    ended_by: text().notNull().default(''),
    woke: integer(),
}, (table) => [
  index('lead_goals_project').on(table.project_id, table.status),
]);

export const personNotes = sqliteTable('person_notes', {
    person: text().notNull(),
    note: text().notNull(),
    created: integer().notNull(),
}, (table) => [
  primaryKey({ columns: [table.person, table.note] }),
]);

export const notices = sqliteTable('notices', {
    id: integer().primaryKey({ autoIncrement: true }),
    project_id: text().notNull(),
    task_id: text(),
    subject: text().notNull().default(''),
    kind: text().notNull(),
    title: text().notNull(),
    text: text().notNull().default(''),
    created: integer().notNull(),
    read: integer(),
    closed: integer(),
    people: text().notNull().default('[]'),
});
export const DELIVERY_STATES = ['pending', 'sending', 'sent', 'failed'] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];
export const deliveries = sqliteTable('deliveries', {
    id: integer().primaryKey({ autoIncrement: true }),
    notice_id: integer().references((): AnySQLiteColumn => notices.id, { onDelete: 'set null' }),
    person: text().notNull(),
    kind: text().notNull(),
    connection: text().notNull(),
    channel: text().notNull(),
    text: text().notNull(),
    status: text().$type<DeliveryState>().notNull(),
    attempts: integer().notNull().default(0),
    next_at: integer(),
    external_id: text(),
    thread_id: text(),
    seen: text(),
    last_error: text(),
    maybe_repeat: integer().notNull().default(0),
    created: integer().notNull(),
    updated: integer().notNull(),
}, (table) => [
  index('deliveries_due').on(table.status, table.next_at),
  index('deliveries_notice').on(table.notice_id),
  uniqueIndex('deliveries_once').on(table.notice_id, table.person, table.connection, table.channel),
]);
export type Delivery = typeof deliveries.$inferSelect;
export type NoticeRow = typeof notices.$inferSelect;
export type PersonNote = typeof personNotes.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type LeadGoal = typeof leadGoals.$inferSelect;
export type ChatRow = typeof chat.$inferSelect;
export type ChatInputRow = typeof chatInputs.$inferSelect;
