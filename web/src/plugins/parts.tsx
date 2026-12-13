import { Text } from '@astryxdesign/core/Text';
import { useT } from '../platform/i18n';
import { CodePage } from '../projects/CodePage';
import { register, type PageProps } from './registry';

function CodePart({ project, tasks, file, onFile, copy, onCopy, notify }: PageProps) {
  const t = useT();
  if (!project) return <div className="plugin-page-note"><Text color="secondary">{t.settings.noProject}</Text></div>;
  return <CodePage project={project} tasks={tasks} file={file} onFile={onFile} copy={copy ?? ''} onCopy={(next) => onCopy(next || null)} notify={notify} />;
}

register('duckdock.code', CodePart);
