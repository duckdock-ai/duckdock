import { expect, test } from 'bun:test';
import { toolActivity } from '../src/flows/toolActivity.js';

test('a tool call reads as what the agent does, not as a tool id', () => {
  expect(toolActivity('mcp__duckdock__report_result', '')).toBe('Writing the report');
  expect(toolActivity('mcp__duckdock__memory_search', 'README test')).toBe('Looking in the project knowledge');
  expect(toolActivity('Read', 'README.md')).toBe('Reading README.md');
  expect(toolActivity('Bash', 'npm test')).toBe('Running npm test');
  expect(toolActivity('mcp__github__create_pull_request', '')).toBe('Using create pull request');
});
