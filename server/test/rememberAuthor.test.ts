import { expect, test } from 'bun:test';
import { createProject, currentConversation, spokenSince } from '../src/db.js';
import { shown } from '../src/chat/chat.js';
import { transcriptOf } from '../src/chat/remember.js';

const project = createProject({ name: 'Turn authors', repo_path: '/nowhere', base_branch: 'main', slots: 1 });

test('a turn the engine gives the lead never enters the memory review as the words of a person', () => {
  const engine = 'Task "Fix the build" is done. Tell the person.';
  const person = 'Please answer in one line from now on.';
  shown(project.id, { text: engine, images: [] });
  shown(project.id, { text: person, images: [], asked: true });
  const review = transcriptOf(spokenSince(currentConversation(project.id)));
  expect(review).toBe(`Person: ${person}`);
  expect(review).not.toContain(engine);
});
