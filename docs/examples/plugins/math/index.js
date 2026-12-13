function evaluate(text) {
  const tokens = text.match(/\d+(?:\.\d+)?|[-+*/^()%]/g) ?? [];
  if (tokens.join('') !== text.replace(/\s+/g, '')) throw new Error(`cannot read "${text}"`);
  let at = 0;
  const peek = () => tokens[at];
  const take = () => tokens[at++];
  const primary = () => {
    const token = take();
    if (token === '(') { const inside = sum(); if (take() !== ')') throw new Error('a bracket is not closed'); return inside; }
    if (token === '-') return -primary();
    if (token === undefined || Number.isNaN(Number(token))) throw new Error(`a number is expected, got "${token ?? 'the end'}"`);
    return Number(token);
  };
  const power = () => { const base = primary(); return peek() === '^' ? (take(), base ** power()) : base; };
  const product = () => {
    let value = power();
    while (['*', '/', '%'].includes(peek())) { const sign = take(); const right = power(); value = sign === '*' ? value * right : sign === '/' ? value / right : value % right; }
    return value;
  };
  function sum() {
    let value = product();
    while (['+', '-'].includes(peek())) value = take() === '+' ? value + product() : value - product();
    return value;
  }
  const result = sum();
  if (at < tokens.length) throw new Error(`"${peek()}" is not expected here`);
  return result;
}

export default {
  id: 'math',
  register(api) {
    const { sqliteTable, text, real, integer } = api.sqlite;
    const { desc } = api.drizzle;
    const worked = sqliteTable('worked', { expression: text().notNull(), result: real().notNull(), at: integer().notNull() });
    const db = api.store({ migrations: [
      { id: '0001_worked', up: ['CREATE TABLE worked (expression TEXT NOT NULL, result REAL NOT NULL, at INTEGER NOT NULL)'] },
      { id: '0002_worked_at', up: ['CREATE INDEX worked_at ON worked (at)'] },
    ] });
    const input = api.z.object({ expression: api.z.string().min(1).max(400) });
    const work = ({ expression }) => {
      const result = evaluate(expression);
      db.insert(worked).values({ expression, result, at: Date.now() }).run();
      return { expression, result };
    };
    api.command({ name: 'math.history', effect: 'read', description: 'The last expressions worked out.', input: api.z.object({}), run: () => db.select().from(worked).orderBy(desc(worked.at)).limit(20).all() });
    api.tool({ name: 'evaluate', for: 'both', effect: 'write', description: 'Work out an arithmetic expression with + - * / % ^ and brackets exactly, instead of doing it in your head. The page of the plugin calls it too, as the command math.evaluate.', input, run: work });
  },
};
