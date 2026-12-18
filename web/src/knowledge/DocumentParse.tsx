import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { dollarsText } from '../../../server/src/shapes/budget.shared';
import type { LeftOut, PictureRead, Where } from '../../../server/src/knowledge/documentShapes.shared';

const SHOWN = 8;
export interface DocumentReport {
  parts: number;
  recognized: { where: Where; read: PictureRead; chars: number }[];
  skipped: { where: Where; why: LeftOut }[];
  waiting: { pictures: number; tokens: number; dollars: number } | null;
  allowed: string;
  error: string;
  model: string;
}
type Words = Dict['memory']['index']['documents']['parse'];

const placeOf = (words: Words, where: Where): string => {
  switch (where.at) {
    case 'page': return words.places.page(where.n);
    case 'slide': return words.places.slide(where.n);
    case 'sheet': return words.places.sheet(where.name);
    case 'file': return words.places.file(where.name);
    case 'document': return words.places.document();
    default: { const never: never = where.at; return never; }
  }
};

interface Line { where: string; what: string }

function Lines({ title, lines, words }: { title: string; lines: Line[]; words: Words }) {
  const [all, setAll] = useState(false);
  if (!lines.length) return null;
  const shown = all ? lines : lines.slice(0, SHOWN);
  return (
    <div className="document-parse-group">
      <Text type="supporting" weight="medium">{title}</Text>
      <ul>{shown.map((line, i) => <li key={`${i}:${line.where}:${line.what}`}><span className="doc-where">{line.where}</span><span>{line.what}</span></li>)}</ul>
      {lines.length > shown.length && <Button size="sm" variant="ghost" label={words.more(lines.length - shown.length)} onClick={() => setAll(true)} />}
    </div>
  );
}

export function DocumentParse({ projectId, path, report, notify }: { projectId: string; path: string; report: DocumentReport; notify: (m: string) => void }) {
  const words = useT().memory.index.documents.parse;
  const [reading, setReading] = useState(false);
  const recognized = report.recognized.map((one) => ({ where: placeOf(words, one.where), what: words.reads[one.read](one.chars) }));
  const skipped = report.skipped.filter((one) => one.why !== 'waiting').map((one) => ({ where: placeOf(words, one.where), what: words.why[one.why] }));
  const off = report.skipped.some((one) => one.why === 'off');
  const read = () => { setReading(true); api(`/projects/${projectId}/knowledge/documents/read`, 'POST', { path }).catch((e: Error) => { notify(e.message); setReading(false); }); };
  return (
    <div className="document-parse">
      {report.waiting && (
        <div className="memory-note">
          <Text>{words.waiting(report.waiting.pictures, dollarsText(report.waiting.dollars))}</Text>
          <div className="row end"><Button size="sm" variant="primary" label={reading ? words.reading : words.read} isDisabled={reading} onClick={read} /></div>
        </div>
      )}
      {off && <div className="memory-note"><Text>{words.off}</Text></div>}
      {report.error && <div className="memory-note warn"><Text>{words.error(report.error)}</Text></div>}
      <Lines title={words.recognized} lines={recognized} words={words} />
      <Lines title={words.skipped} lines={skipped} words={words} />
      {!recognized.length && !skipped.length && !report.waiting && <Text type="supporting" color="secondary">{words.plain}</Text>}
      <Link type="supporting" isExternalLink href={`/api/projects/${projectId}/knowledge/documents/original?path=${encodeURIComponent(path)}`}>{words.original}</Link>
    </div>
  );
}
