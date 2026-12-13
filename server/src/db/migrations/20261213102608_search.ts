import type { Migration } from '../migrate.js';

export const migration: Migration = {
  id: '20261213102608_search',
  statements: [
    "CREATE VIRTUAL TABLE memory_fts USING fts5(title, body, content='memory', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2')",
    "CREATE TRIGGER memory_fts_add AFTER INSERT ON memory BEGIN INSERT INTO memory_fts(rowid, title, body) VALUES (new.rowid, new.title, new.body); END",
    "CREATE TRIGGER memory_fts_del AFTER DELETE ON memory BEGIN INSERT INTO memory_fts(memory_fts, rowid, title, body) VALUES ('delete', old.rowid, old.title, old.body); END",
    "CREATE TRIGGER memory_fts_upd AFTER UPDATE OF title, body ON memory BEGIN\n  INSERT INTO memory_fts(memory_fts, rowid, title, body) VALUES ('delete', old.rowid, old.title, old.body);\n  INSERT INTO memory_fts(rowid, title, body) VALUES (new.rowid, new.title, new.body);\nEND",
    "CREATE VIRTUAL TABLE memory_chunks_fts USING fts5(title, heading, text, terms, content='memory_chunks', content_rowid='id', tokenize='unicode61 remove_diacritics 2')",
    "CREATE TRIGGER memory_chunks_fts_add AFTER INSERT ON memory_chunks BEGIN INSERT INTO memory_chunks_fts(rowid, title, heading, text, terms) VALUES (new.id, new.title, new.heading, new.text, new.terms); END",
    "CREATE TRIGGER memory_chunks_fts_terms AFTER UPDATE OF terms ON memory_chunks BEGIN\n  INSERT INTO memory_chunks_fts(memory_chunks_fts, rowid, title, heading, text, terms) VALUES ('delete', old.id, old.title, old.heading, old.text, old.terms);\n  INSERT INTO memory_chunks_fts(rowid, title, heading, text, terms) VALUES (new.id, new.title, new.heading, new.text, new.terms);\nEND",
    "CREATE TRIGGER memory_chunks_fts_del AFTER DELETE ON memory_chunks BEGIN INSERT INTO memory_chunks_fts(memory_chunks_fts, rowid, title, heading, text, terms) VALUES ('delete', old.id, old.title, old.heading, old.text, old.terms); END",
  ],
};
