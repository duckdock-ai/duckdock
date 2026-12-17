import { expect, test } from 'bun:test';
import { listConnections, listProjects, listServiceConnections, listTasks } from '../src/db.js';

test('a test file starts with only what the preload made, never what another test file left', () => {
  expect({
    projects: listProjects().map((project) => project.name),
    tasks: listTasks().map((task) => task.title),
    connections: listConnections().map((connection) => connection.name),
    services: listServiceConnections().map((connection) => connection.name),
  }).toEqual({ projects: [], tasks: [], connections: ['Claude Code'], services: [] });
});
