import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { listConnections, listProjects, listServiceConnections, listTasks } from '../src/db.js';

test('a test file starts with only what the preload made, never what another test file left', () => {
  expect({
    projects: listProjects().map((project) => project.name),
    tasks: listTasks().map((task) => task.title),
    connections: listConnections().map((connection) => connection.name),
    services: listServiceConnections().map((connection) => connection.name),
  }).toEqual({ projects: [], tasks: [], connections: ['Claude Code'], services: [] });
});

test('a test file starts with its own empty temporary folder, so a run start never walks what other files left', () => {
  expect(readdirSync(tmpdir())).toEqual([]);
});
