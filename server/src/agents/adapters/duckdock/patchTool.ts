import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { declared, fileText } from './fileTools.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import { parsePatch, PATCH_TOOL, patched, PatchInvalid, type Hunk } from './patchText.js';
import { changedAt, reach, shown, type Scope } from './scope.js';

interface Planned { path: string; content: string | null; said: string }

function planned(scope: Scope, hunk: Hunk): Planned[] {
  const path = reach(scope, hunk.path, true);
  const name = shown(scope, path);
  if (hunk.type === 'add') {
    if (existsSync(path)) throw new PatchInvalid(`${name} exists already; change it with "*** Update File:".`);
    return [{ path, content: hunk.contents, said: `A ${name}` }];
  }
  if (!existsSync(path)) throw new PatchInvalid(`${name} does not exist.`);
  if (hunk.type === 'delete') return [{ path, content: null, said: `D ${name}` }];
  const file = fileText(readFileSync(path, 'utf8'));
  const content = file.stored(patched(file.body, hunk.chunks, name));
  if (!hunk.moveTo) return [{ path, content, said: `M ${name}` }];
  const target = reach(scope, hunk.moveTo, true);
  return [{ path: target, content, said: `M ${shown(scope, target)} (moved from ${name})` }, { path, content: null, said: '' }];
}

function applied(scope: Scope, plan: Planned[]): ToolAnswer {
  for (const step of plan) {
    if (step.content === null) { rmSync(step.path, { force: true }); scope.reads.delete(step.path); continue; }
    mkdirSync(dirname(step.path), { recursive: true });
    writeFileSync(step.path, step.content);
    scope.reads.set(step.path, changedAt(step.path));
  }
  return { text: `Done. The patch changed:\n${plan.map((step) => step.said).filter(Boolean).join('\n')}` };
}

const patchInput = z.object({
  input: z.string().describe('The whole patch, from "*** Begin Patch" to "*** End Patch"'),
});

export function patchTool(scope: Scope): LoopTool {
  return {
    name: PATCH_TOOL, parallel: false, input: patchInput, inputSchema: declared(patchInput),
    description: [
      'Change files with a patch: add, delete, update or move files in one call. Either every file of the patch changes or none does.',
      'The patch is an envelope of file sections:',
      '*** Begin Patch',
      '*** Add File: <path>  then every line of the new file, each starting with +',
      '*** Delete File: <path>  with nothing after it',
      '*** Update File: <path>  optionally followed by *** Move to: <new path>, then the changes',
      '*** End Patch',
      'A change starts with "@@" or "@@ <a line near it, such as the function it is in>", then about three unchanged lines before and after, each starting with a space; removed lines start with -, added lines with +. Add "*** End of File" after a change that ends the file. Paths are relative to the working copy.',
    ].join('\n'),
    run: (raw) => {
      const input = patchInput.parse(raw);
      try {
        return applied(scope, parsePatch(input.input).flatMap((hunk) => planned(scope, hunk)));
      } catch (error) {
        if (error instanceof PatchInvalid) return { text: `The patch was not applied: ${error.message}`, isError: true };
        throw error;
      }
    },
  };
}
