import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { heldAt } from '../platform/heldValue.js';
import { readJson } from '../platform/stored.js';
import { actionRequest } from './actionRequest.js';
import { eventAgreed, eventRows, filledPath, listAgreed, optionsFrom, type ServiceAction, type ServiceEvent, type ServiceList, type Surface } from './services.shared.js';

const told = (value: unknown): string => JSON.stringify(value) ?? 'nothing';
const absent = (answer: unknown, paths: string[]): string | undefined => paths.find((path) => heldAt(answer, path) === undefined);

export function actionExampleProblem(action: ServiceAction): string | null {
  const example = action.example;
  if (!example) return null;
  const lacking = action.fields.find((field) => field.required && !example.values[field.id]?.trim());
  if (lacking) return `the example leaves the required field "${lacking.id}" empty`;
  const built = actionRequest(action, example.values);
  if (built.path !== example.sends.path) return `the example expects the path ${example.sends.path}, the description builds ${built.path}`;
  const body: unknown = built.body === undefined ? undefined : readJson(built.body, z.unknown(), undefined);
  if (!isDeepStrictEqual(body, example.sends.body)) return `the example expects the body ${told(example.sends.body)}, the description builds ${told(body)}`;
  if (example.answer === undefined) return action.outputs?.length ? 'the example has no answer to read the answer fields from' : null;
  if (action.mustBeTrue && !heldAt(example.answer, action.mustBeTrue)) return `the example answer has no true "${action.mustBeTrue}"`;
  const missing = absent(example.answer, (action.outputs ?? []).map((one) => one.path));
  return missing ? `the example answer has no "${missing}", which the description offers as an answer field` : null;
}

export function listExampleProblem(list: ServiceList): string | null {
  const example = list.example;
  if (!example) return null;
  const path = filledPath(list.path, example.values ?? {}, list.whole);
  if (path !== example.asks) return `the example expects the path ${example.asks}, the description builds ${path}`;
  if (!listAgreed(list, example.answer)) return `the example answer has no true "${list.mustBeTrue}"`;
  const options = optionsFrom(list, example.answer);
  return isDeepStrictEqual(options, example.options) ? null : `the example expects the options ${told(example.options)}, the description reads ${told(options)}`;
}

export function eventExampleProblem(event: ServiceEvent): string | null {
  const example = event.example;
  if (!example) return null;
  const path = filledPath(event.path, example.values ?? {}, event.whole);
  if (path !== example.asks) return `the example expects the path ${example.asks}, the description builds ${path}`;
  if (!eventAgreed(event, example.answer)) return `the example answer has no true "${event.mustBeTrue}"`;
  const rows = eventRows(event, example.answer);
  const keys = rows.map((one) => one.key);
  if (!isDeepStrictEqual(keys, example.keys)) return `the example expects the things ${told(example.keys)}, the description reads ${told(keys)}`;
  const missing = rows.map((one) => absent(one.row, (event.outputs ?? []).map((output) => output.path))).find(Boolean);
  return missing ? `a thing of the example answer has no "${missing}", which the description offers as a value` : null;
}

export function unexampled(surface: Surface): string[] {
  const bare = (kind: string, all: { id: string; example?: unknown }[] | undefined) => (all ?? []).filter((one) => !one.example).map((one) => `${kind} "${one.id}"`);
  return [...bare('action', surface.actions), ...bare('list', surface.lists), ...bare('event', surface.events)];
}
