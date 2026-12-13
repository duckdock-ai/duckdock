import { expect, test } from 'bun:test';
import { checkedValues } from '../src/platform/fieldCheck.js';
import { fieldsOf, fileIdsOf, isShown, schemaOf, startingValues } from '../src/platform/fields.shared.js';

const schema = {
  type: 'object',
  required: ['prompt', 'style'],
  properties: {
    prompt: { type: 'string', title: 'Prompt', 'x-duckdock-widget': 'long', 'x-duckdock-words': { ru: { title: 'Описание' } } },
    style: { type: 'string', enum: ['low poly', 'realistic'], default: 'low poly' },
    count: { type: 'integer', minimum: 1, maximum: 8 },
    textured: { type: 'boolean', default: true },
    material: { type: 'string', 'x-duckdock-show-when': { field: 'textured', equals: true } },
    references: { type: 'array', items: { type: 'string', format: 'file', 'x-duckdock-accept': 'image/*' } },
    tags: { type: 'array', items: { type: 'string', enum: ['game', 'print'] } },
    due: { type: 'string', format: 'date' },
  },
};

test('a JSON Schema becomes form fields with kinds, words and rules', () => {
  const fields = fieldsOf(schema, 'ru');
  expect(fields.map((f) => [f.id, f.kind])).toEqual([['prompt', 'long'], ['style', 'choice'], ['count', 'integer'], ['textured', 'boolean'], ['material', 'text'], ['references', 'files'], ['tags', 'choices'], ['due', 'date']]);
  expect(fields[0]?.title).toBe('Описание');
  expect(fieldsOf(schema, 'en')[0]?.title).toBe('Prompt');
  expect(fields.find((f) => f.id === 'references')?.accept).toBe('image/*');
  expect(fields.find((f) => f.id === 'tags')?.choices.map((c) => c.value)).toEqual(['game', 'print']);
  expect(startingValues(fields)).toEqual({ style: 'low poly', textured: true });
  const material = fields.find((f) => f.id === 'material');
  expect(material && isShown(material, { textured: false })).toBe(false);
  expect(fileIdsOf(fields, { references: ['a', 'b'] })).toEqual(['a', 'b']);
});

test('values are checked against the schema, hidden fields are dropped', () => {
  expect(checkedValues(schema, { prompt: 'a chair', style: 'realistic', count: 2, textured: false, material: 'oak' })).toEqual({ prompt: 'a chair', style: 'realistic', count: 2, textured: false });
  expect(() => checkedValues(schema, { style: 'realistic' })).toThrow(/Prompt/);
  expect(() => checkedValues(schema, { prompt: 'x', style: 'cartoon' })).toThrow();
  expect(() => checkedValues(schema, { prompt: 'x', style: 'realistic', count: 20 })).toThrow();
  expect(checkedValues(undefined, { anything: 1 })).toEqual({});
});

test('fields made in the editor turn back into the same schema', () => {
  const fields = fieldsOf(schema, 'en');
  const again = fieldsOf(schemaOf(fields), 'en');
  expect(again).toEqual(fields);
  expect(schemaOf([])).toBeNull();
});
