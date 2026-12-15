import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

export function BoardEmpty({ onAsk, onAdd }: { onAsk?: (text: string) => void; onAdd: () => void }) {
  const t = useT();
  const words = t.board.empty;
  return (
    <section className="home-none board-empty">
      <span className="flow-icon"><NavIcon name="board" /></span>
      <b>{words.title}</b>
      <Text color="secondary">{words.line}</Text>
      <div className="row">
        {onAsk && <Button variant="primary" label={t.firstRun.ask.go} onClick={() => onAsk(t.firstRun.ask.prompt)} />}
        <Button variant={onAsk ? 'secondary' : 'primary'} label={words.add} onClick={onAdd} />
      </div>
    </section>
  );
}
