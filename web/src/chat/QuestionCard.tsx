import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { ChatQuestion } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { AskReasonLine } from '../platform/AskCard';

type Asked = ChatQuestion['questions'][number];
interface StepProps { q: Asked; picked: string[]; own: string; onToggle: (label: string) => void; onOwn: (text: string) => void; children: ReactNode }
function QuestionStep({ q, picked, own, onToggle, onOwn, children }: StepProps) {
  const t = useT();
  return (
    <fieldset className="ask-q">
      <legend>{q.question}</legend>
      {q.options.map((o, i) => {
        const on = picked.includes(o.label);
        return (
          <button type="button" key={o.label} className={`ask-option${on ? ' on' : ''}`} role={q.multiSelect ? 'checkbox' : 'radio'} aria-checked={on} onClick={() => onToggle(o.label)}>
            <span className="ask-mark" aria-hidden="true">{i + 1}</span>
            <span><b>{o.label}</b>{o.description ? <small>{o.description}</small> : null}</span>
          </button>
        );
      })}
      <div className="ask-foot">
        <label className="ask-own">
          <NavIcon name="edit" />
          <input value={own} placeholder={t.chat.askOwn} aria-label={t.chat.askOwn} onChange={(e) => onOwn(e.target.value)} />
        </label>
        {children}
      </div>
    </fieldset>
  );
}

const defaultsOf = (all: Asked[]): Record<string, string[]> => Object.fromEntries(all.flatMap((q) => { const first = q.options[0]; return !q.multiSelect && first ? [[q.question, [first.label]]] : []; }));
function useAnswers(all: Asked[]) {
  const [picked, setPicked] = useState<Record<string, string[]>>(() => defaultsOf(all));
  const [own, setOwn] = useState<Record<string, string>>({});
  const answerOf = (x: Asked) => [...(picked[x.question] ?? []), ...[own[x.question]?.trim() ?? ''].filter(Boolean)].join(', ');
  const toggle = (q: Asked, label: string) => {
    const now = picked[q.question] ?? [];
    if (!q.multiSelect) setOwn((o) => ({ ...o, [q.question]: '' }));
    const next = q.multiSelect ? (now.includes(label) ? now.filter((x) => x !== label) : [...now, label]) : (now.includes(label) ? [] : [label]);
    setPicked((p) => ({ ...p, [q.question]: next }));
  };
  const write = (q: Asked, text: string) => { setOwn((o) => ({ ...o, [q.question]: text })); if (!q.multiSelect && text) setPicked((p) => ({ ...p, [q.question]: [] })); };
  return { picked, own, answerOf, toggle, write, given: () => Object.fromEntries(all.map((x) => [x.question, answerOf(x)])) };
}

interface CardProps { question: ChatQuestion; onAnswer: (answers: Record<string, string>) => void; onDismiss: () => void }
export function QuestionCard({ question, onAnswer, onDismiss }: CardProps) {
  const t = useT();
  const all = question.questions;
  const answers = useAnswers(all);
  const [at, setAt] = useState(0);
  const q = all[Math.min(at, all.length - 1)];
  if (!q) return null;
  const last = at >= all.length - 1;
  const anyGiven = all.some((x) => answers.answerOf(x));
  const forward = () => { if (last) onAnswer(answers.given()); else setAt(at + 1); };
  const byDigit = (e: KeyboardEvent) => {
    const option = e.target instanceof HTMLInputElement ? undefined : q.options[Number(e.key) - 1];
    if (option) { e.preventDefault(); answers.toggle(q, option.label); }
  };
  return (
    <form className="ask" onKeyDown={byDigit} onSubmit={(e) => { e.preventDefault(); forward(); }}>
      <div className="ask-head">
        {all.length === 1 ? <span className="ask-title">{q.header || t.chat.askStep(1, 1)}</span> : <div className="ask-tabs" role="tablist" aria-label={t.chat.askStep(at + 1, all.length)}>
          {all.map((x, i) => (
            <button type="button" role="tab" aria-selected={i === at} key={x.question} className={`ask-tab${i === at ? ' on' : ''}${answers.answerOf(x) ? ' done' : ''}`} title={x.question} onClick={() => setAt(i)}>
              {answers.answerOf(x) ? <NavIcon name="check" /> : <i>{i + 1}</i>}
              <span>{x.header || t.chat.askStep(i + 1, all.length)}</span>
            </button>
          ))}
        </div>}
        <button type="button" className="ask-close" title={t.chat.askDismissHint} aria-label={t.chat.askDismiss} onClick={onDismiss}><NavIcon name="close" /></button>
      </div>
      <QuestionStep key={q.question} q={q} picked={answers.picked[q.question] ?? []} own={answers.own[q.question] ?? ''} onToggle={(label) => answers.toggle(q, label)} onOwn={(text) => answers.write(q, text)}>
        {!answers.answerOf(q) && !last && <Button size="sm" variant="ghost" label={t.chat.askSkip} onClick={() => setAt(at + 1)} />}
        <Button type="submit" variant="primary" size="sm" label={last ? t.chat.askSend : t.chat.askNext} isDisabled={last ? !anyGiven : !answers.answerOf(q)} />
      </QuestionStep>
      {question.reason && <div className="ask-facts"><AskReasonLine reason={question.reason} projectId={question.reason.project_id} /></div>}
    </form>
  );
}
