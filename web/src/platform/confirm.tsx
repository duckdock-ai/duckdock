import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { useT } from './i18n';

interface Question { text: string; action: string; answer: (yes: boolean) => void }
let show: ((q: Question | null) => void) | null = null;

export function ask(text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) { resolve(window.confirm(text)); return; }
    show({ text, action, answer: resolve });
  });
}

export function ConfirmHost() {
  const t = useT();
  const [question, setQuestion] = useState<Question | null>(null);
  useEffect(() => { show = setQuestion; return () => { show = null; }; }, []);
  if (!question) return null;
  const done = (yes: boolean) => { question.answer(yes); setQuestion(null); };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && done(false)} purpose="form" width={440} padding={4}>
      <DialogHeader title={question.action} onOpenChange={() => done(false)} />
      <div className="form-body">
        <Text wordBreak="break-word">{question.text}</Text>
        <div className="row end">
          <Button variant="ghost" label={t.common.cancel} onClick={() => done(false)} />
          <Button variant="primary" label={question.action} onClick={() => done(true)} />
        </div>
      </div>
    </Dialog>
  );
}
