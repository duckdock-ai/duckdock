import { resolve } from 'node:path';
import { codeGraph } from '../models/codeGraph.js';
import { findingsOf } from '../models/projectGraph.js';
import { FINDING } from '../models/codeGraph.shared.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const graph = await codeGraph(ROOT, undefined, null);
const found = [FINDING.loop, FINDING.ring].flatMap((kind) => findingsOf(graph, kind).findings.map((finding) => ({ kind, finding })));
for (const { kind, finding } of found) console.error(`  ${kind}: ${finding.ids.join(' -> ')}  ${(finding.via ?? []).map((use) => `${use.from} => ${use.to}`).join(' ; ')}`);
if (found.length) {
  console.error(`\nlayers: ${found.length} areas use each other. An area calls only areas below it; a lower area announces an event or offers a registry (docs/engineering.md, "Calls go down, signals go up").`);
  process.exit(1);
}
console.log('layers: ok');
