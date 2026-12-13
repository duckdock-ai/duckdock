import { expect, test } from 'bun:test';
import { addGuard, toolAllowed } from '../src/plugins/hooks.js';

const call = { tool: 'memory_save', input: {}, agent: 'Coder', who: 'task' as const, project_id: 'p', task_id: 't' };

test('a tool policy of a plugin can refuse a call with its reason, a thrown policy refuses, and a removed one no longer counts', async () => {
  expect(await toolAllowed(call)).toEqual({ allow: true });
  const stop = addGuard('keeper', 'tool.call', (c) => (c.tool === 'memory_save' ? { allow: false, reason: 'memory is frozen' } : undefined));
  expect(await toolAllowed(call)).toEqual({ allow: false, reason: 'keeper: memory is frozen' });
  expect(await toolAllowed({ ...call, tool: 'memory_read' })).toEqual({ allow: true });
  stop();
  const broken = addGuard('shaky', 'tool.call', () => { throw new Error('policy crashed'); });
  expect(await toolAllowed(call)).toEqual({ allow: false, reason: 'shaky: policy crashed' });
  broken();
  expect(await toolAllowed(call)).toEqual({ allow: true });
});
