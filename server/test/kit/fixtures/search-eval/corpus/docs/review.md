# Review rules

For a changed file, every `REVIEW.md` from the repository root down to the folder of that file applies.
The nearest one wins. A `REVIEW.md` holds only what a reviewer needs: what to flag and what to leave alone.

## How to review

- Read the task and its acceptance criteria first. A finding says what breaks, where
  (`file:line`), and on which input or state. No finding without a failure you can describe.
- Most serious first. Correctness and lost data come before style.
- Check the claim, not the summary: if the worker says a check passed, look for it in the changes.
- Say nothing about code the task did not touch, unless the change breaks it.

## Flag

- A change to data made outside a command (`server/src/platform/command.ts`), or a rule placed in an HTTP route,
  a tool or the interface. `docs/engineering.md` §1.
- A person-visible string outside the dictionaries, or present in one language only. §5.
- `any`; an `as` that does not directly follow the check proving it (§8: the reason is that check, not
  a comment, since code carries none); `JSON.parse`, an HTTP body, a tool input or an environment
  variable used without a schema. §6, §8.
- A limit, timeout, port or path written as a literal instead of a named constant or a setting. §5.
- A comparison against the name of one step type, status or role where the registry should answer.
- State written by two modules, or an old path left beside the new one. §10.
- A check weakened to pass: a disabled rule, a deleted assertion, a list of allowed findings.
- Anything that runs on ports 4400 or 4401, or reads or writes `~/.duckdock`.
- A secret, a real name or an address in code, fixtures, logs or events; an error swallowed by a bare
  `catch` with no named reason; a path or an address from an agent used without the check at the
  action. §13.
- A fix with no test that fails without it; a changed system prompt or tool list without its updated
  snapshot. §12, §14.
- A raw colour or a one-off style where an Astryx component or token exists; styles outside
  `web/src/styles/<area>.css`.
- An interface change with no sign it was looked at: long text, every state, two window sizes.

## Leave alone

- Formatting, naming taste and the dense one-line style of this code.
- Work that belongs to another task: propose it as a task instead of asking for it here.
- A guard against a failure nobody has seen: asking for one needs the concrete way it would fail.
