import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261214220803_knowledge_search',
  statements: [
    'DROP TABLE IF EXISTS memory_chunks_fts',
    'DROP TRIGGER IF EXISTS memory_fts_add',
    'DROP TRIGGER IF EXISTS memory_fts_del',
    'DROP TRIGGER IF EXISTS memory_fts_upd',
    'DROP TABLE IF EXISTS memory_fts',
    "CREATE VIRTUAL TABLE knowledge_chunks_fts USING fts5(title, heading, text, terms, content='knowledge_chunks', content_rowid='id', tokenize='unicode61 remove_diacritics 2')",
    "CREATE TRIGGER knowledge_chunks_fts_add AFTER INSERT ON knowledge_chunks BEGIN INSERT INTO knowledge_chunks_fts(rowid, title, heading, text, terms) VALUES (new.id, new.title, new.heading, new.text, new.terms); END",
    "CREATE TRIGGER knowledge_chunks_fts_terms AFTER UPDATE OF terms ON knowledge_chunks BEGIN\n  INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, title, heading, text, terms) VALUES ('delete', old.id, old.title, old.heading, old.text, old.terms);\n  INSERT INTO knowledge_chunks_fts(rowid, title, heading, text, terms) VALUES (new.id, new.title, new.heading, new.text, new.terms);\nEND",
    "CREATE TRIGGER knowledge_chunks_fts_del AFTER DELETE ON knowledge_chunks BEGIN INSERT INTO knowledge_chunks_fts(knowledge_chunks_fts, rowid, title, heading, text, terms) VALUES ('delete', old.id, old.title, old.heading, old.text, old.terms); END",
    "DELETE FROM settings WHERE key IN ('knowledge_embed_url', 'knowledge_chunker')",
  ],
};
