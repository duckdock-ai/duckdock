import { z } from 'zod';
import { CommandError } from './command.js';
import { fieldsOf, isShown, type FieldValues } from './fields.shared.js';
import { m } from './i18n.js';

const isNode = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function checkedValues(schema: unknown, values: FieldValues): FieldValues {
  if (!isNode(schema)) return {};
  const fields = fieldsOf(schema, 'en');
  const shown = Object.fromEntries(Object.entries(values).filter(([id]) => fields.some((field) => field.id === id && isShown(field, values))));
  const missing = fields.find((field) => field.required && isShown(field, values) && (shown[field.id] === undefined || shown[field.id] === ''));
  if (missing) throw new CommandError('invalid', m().fieldRequired(missing.title));
  const parsed = z.fromJSONSchema(Object.fromEntries(Object.entries(schema).filter(([key]) => key !== 'required'))).safeParse(shown);
  if (!parsed.success) throw new CommandError('invalid', m().fieldsWrong(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')));
  return shown;
}
