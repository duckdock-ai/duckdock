(function () {
  const sdk = window.__DUCKDOCK_PLUGIN_SDK__;
  const plugins = window.__DUCKDOCK_PLUGINS__;
  if (!sdk || !plugins) return;
  const { React, command, components, notify } = sdk;
  const { useState, useEffect, useCallback, useLanguage } = sdk.hooks;
  const { Button, Text, TextInput } = components;
  const h = React.createElement;
  const words = {
    en: { title: 'Math', lead: 'Work out an expression. Agents use the same calculator through their evaluate tool.', field: 'Expression', go: 'Work out', history: 'History', none: 'Nothing worked out yet.', tab: 'Math', perTurn: 'Tokens per turn', outShare: 'Output share of tokens, %', worked: 'worked out' },
    ru: { title: 'Математика', lead: 'Посчитайте выражение. Агенты пользуются тем же калькулятором через инструмент evaluate.', field: 'Выражение', go: 'Посчитать', history: 'История', none: 'Пока ничего не считали.', tab: 'Математика', perTurn: 'Токенов на ход', outShare: 'Доля исходящих токенов, %', worked: 'посчитано' },
  };
  const useWords = () => words[useLanguage()] ?? words.en;
  const shown = (value) => (Number.isInteger(value) ? String(value) : value.toFixed(4).replace(/0+$/, ''));
  const rows = (list, empty) => (list.length ? h('ul', { className: 'math-list' }, list.map((row, i) => h('li', { key: i }, h('span', null, row.expression), h('b', null, `= ${shown(row.result)}`)))) : h(Text, { color: 'secondary' }, empty));

  function useHistory() {
    const [history, setHistory] = useState([]);
    const load = useCallback(() => { command('math.history').then(setHistory).catch((e) => notify(e.message)); }, []);
    useEffect(load, [load]);
    return [history, load];
  }

  function Page() {
    const t = useWords();
    const [expression, setExpression] = useState('');
    const [history, load] = useHistory();
    const work = () => { command('math.evaluate', { expression }).then(() => { setExpression(''); load(); }).catch((e) => notify(e.message)); };
    return h('div', { className: 'math-page' },
      h('h1', null, t.title),
      h(Text, { color: 'secondary' }, t.lead),
      h('form', { className: 'math-row', onSubmit: (e) => { e.preventDefault(); work(); } },
        h(TextInput, { label: t.field, value: expression, onChange: setExpression, placeholder: '(1200 + 350) * 0.2' }),
        h(Button, { type: 'submit', variant: 'primary', label: t.go, isDisabled: !expression.trim() })),
      h(Text, { weight: 'semibold' }, t.history),
      rows(history, t.none));
  }

  function TaskTab({ task }) {
    const t = useWords();
    const tokens = (task.tokens_in ?? 0) + (task.tokens_out ?? 0);
    const facts = [
      task.turns && tokens ? { expression: `${t.perTurn}: ${tokens} / ${task.turns}`, result: tokens / task.turns } : null,
      tokens ? { expression: `${t.outShare}: ${task.tokens_out ?? 0} / ${tokens} * 100`, result: ((task.tokens_out ?? 0) / tokens) * 100 } : null,
    ].filter(Boolean);
    return h('div', { className: 'math-page' }, rows(facts, t.none));
  }

  function Calc({ code }) {
    const lines = code.split('\n').map((line) => line.trim()).filter(Boolean);
    const [worked, setWorked] = useState([]);
    useEffect(() => {
      let alive = true;
      Promise.all(lines.map((expression) => command('math.evaluate', { expression }).catch((e) => ({ expression: `${expression} (${e.message})`, result: Number.NaN })))).then((done) => { if (alive) setWorked(done); });
      return () => { alive = false; };
    }, [code]);
    return rows(worked.length ? worked : lines.map((expression) => ({ expression, result: Number.NaN })), '');
  }

  function Status() {
    const t = useWords();
    const [history] = useHistory();
    return h('span', { className: 'math-status' }, `∑ ${t.worked}: ${history.length}`);
  }

  plugins.register('math', Page);
  plugins.registerSlot('math', 'task:tab', TaskTab, { label: (words[document.documentElement.lang] ?? words.en).tab });
  plugins.registerSlot('math', 'render:calc', Calc);
  plugins.registerSlot('math', 'status', Status);
})();
