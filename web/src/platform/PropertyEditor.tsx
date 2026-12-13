import { Pick } from './Pick';
import { useT } from './i18n';
import { OPTION_COLORS, PROPERTY_TYPES, TYPE, type Property, type PropertyType } from './props';

const OPTION_MIN_CH = 4;

export function PropertyEditor({ props, onChange, flows }: { props: Property[]; onChange: (next: Property[]) => void; flows?: { id: string; name: string }[] }) {
  const t = useT();
  const patch = (i: number, f: Partial<Property>) => onChange(props.map((p, j) => (j === i ? { ...p, ...f } : p)));
  const options = (p: Property) => p.options ?? [];
  return (
    <>
      {props.map((p, i) => (
        <div key={i} className="prop-edit">
          <div className="prop-edit-head">
            <input value={p.name} placeholder={t.settings.propName} aria-label={t.settings.propName} onChange={(e) => patch(i, { name: e.target.value })} />
            <Pick label={t.settings.propType} value={p.type} options={PROPERTY_TYPES.map((type: PropertyType) => ({ value: type, label: t.settings.propTypes[type] }))} onChange={(next) => { const type = PROPERTY_TYPES.find((x) => x === next) ?? p.type; patch(i, { type, options: type === 'select' ? options(p) : undefined }); }} />
            <button type="button" onClick={() => onChange(props.filter((_, j) => j !== i))} aria-label={t.common.delete} title={t.common.delete}>×</button>
          </div>
          {p.type === 'select' && (
            <div className="prop-options">
              {options(p).map((o, k) => (
                <span key={k} className={`chip chip-${o.color} option-edit`}>
                  <button type="button" className="option-color" title={t.settings.optionColor} aria-label={t.settings.optionColor} onClick={() => patch(i, { options: options(p).map((x, n) => (n === k ? { ...x, color: OPTION_COLORS[(OPTION_COLORS.indexOf(x.color) + 1) % OPTION_COLORS.length] ?? x.color } : x)) })}>●</button>
                  <input value={o.name} style={{ width: `${Math.max(OPTION_MIN_CH, o.name.length + 2)}ch` }} aria-label={t.settings.optionName} onChange={(e) => patch(i, { options: options(p).map((x, n) => (n === k ? { ...x, name: e.target.value } : x)) })} />
                  <button type="button" onClick={() => patch(i, { options: options(p).filter((_, n) => n !== k) })} aria-label={t.common.delete}>×</button>
                </span>
              ))}
              <button type="button" className="skill-add" onClick={() => patch(i, { options: [...options(p), { id: '', name: t.settings.optionNew, color: OPTION_COLORS[options(p).length % OPTION_COLORS.length] ?? 'gray' }] })}>+ {t.settings.optionAdd}</button>
            </div>
          )}
          {flows && p.id === TYPE && options(p).filter((o) => o.name.trim()).length > 0 && (
            <div className="prop-flows">
              <span className="prop-flows-hint">{t.settings.typeFlowHint}</span>
              {options(p).map((o, k) => o.name.trim() && (
                <label key={k}>
                  <span className={`chip chip-${o.color}`}>{o.name}</span>
                  <Pick label={t.settings.typeFlow(o.name)} value={o.flow ?? ''} options={[{ value: '', label: t.settings.typeFlowProject }, ...flows.map((f) => ({ value: f.id, label: f.name }))]} onChange={(flow) => patch(i, { options: options(p).map((x, n) => (n === k ? { id: x.id, name: x.name, color: x.color, ...(flow ? { flow } : {}) } : x)) })} />
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
      <div><button type="button" className="skill-add" onClick={() => onChange([...props, { id: '', name: '', type: 'select', options: [] }])}>+ {t.settings.propAdd}</button></div>
    </>
  );
}
