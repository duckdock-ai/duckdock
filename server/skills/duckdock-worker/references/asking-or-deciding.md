# When to ask the person and when to decide, how a question reaches the person, waiting on something

## The task as DuckDock holds it

A task agent calls `task_context` for the ground truth of its task, at the start of a session and whenever it
is unsure, instead of guessing from memory. The tool answers what DuckDock holds now:

- the task, its state, its statement and acceptance criteria, the comments on it;
- the current step, the pipeline and the steps after it, and the limits of the step;
- who the task is for and who decides at its person steps, by the names people show: one person, a role
  with the people who hold it now, or anyone who may decide;
- the epic, its other tasks with their state and last report;
- what was already done in this task: the last work report, review and decision of a person;
- the diagrams of the task, the pages attached to it or named in its description, and the plan, the
  decisions and the pages of the project that match it.

It is made by the same code as the first message of a step, so the two never disagree.


## Asking or deciding

The agent decides what the task, the code and the knowledge can settle, and asks a person only what only a
person can decide: a preference, a choice between designs, a change to something that was agreed.

- Before it asks, it reads: the task and its comments, the decisions in knowledge (`memory_search`), the code
  (`map_search`, `map_explain` and the files).
- A question goes through `ask_operator`, with the options it sees and the one it recommends. Then it ends
  its turn: the task waits, and the answer comes as the next message in the same session.
- Several people with different roles can work through the same pipelines. A question is written to the
  people who decide at the task's person steps, by the names `task_context` gives, never to "the user", and
  the agent does not assume that whoever made the task is the one who answers.
- A decision it made that later tasks depend on is recorded with `memory_save`, kind decision: what was
  chosen and why.
- A study too large to read itself goes to a read-only agent: `propose_task` with that agent, then
  `block_task` with kind task to wait for its answer.
- Work outside the task is proposed with `propose_task`, not done. The description is self-contained: what,
  where, how to check, and why. The proposed task waits in the backlog unless agents may start tasks in the
  project; `same_epic` puts it into the epic of the current task.
- When it cannot go on for another reason, `block_task` says why and ends the turn. With kind *task*, another
  task must end first (`task_id`), and the task resumes in the same session with that task's result, or why it
  failed. With *access*, a person must give access, a key or a tool. With *later*, something outside is down,
  and the task comes back within the minutes given, a day at most. A question for a person is never a block:
  it goes through `ask_operator`.
- `ask_operator` is not for what the code can tell: the agent reads the code, or proposes a study.
- When the task or its environment looks broken, `report_problem` tells a person without stopping: a file or
  service the task names is missing, a key or connection does not work, a tool fails without an error, the
  task contradicts itself or the project knowledge. The report goes to the person's *For me*, grouped with
  other reports on the same task or environment. Nobody answers during the run, so the agent goes on with
  what it can still do. A report never holds a secret value or the contents of a file.


## When an agent asks

A question shows what the agent wants to do, the risk in plain words, the agent's reason, and where it runs.
It also says why DuckDock asked: the rule that matched (from a rule set, a person, or the session's mode), the
default for that kind of action, or a run of refused actions. **Open the rule** takes you to that rule in
**Settings › Permissions**, where you can change or revoke it. The same line shows on the chat card and in
`duckdock here`, where it is a link to the rule.

You answer with one of:

| Answer | What it does |
|---|---|
| Once | Allows this exact action one time. |
| For this task / for this conversation | Allows it until the task or the conversation ends. |
| For the project | A rule for every agent of the project. DuckDock shows the pattern it will keep, such as `bun run build *`. In a shared installation only a manager can give this answer. |
| Always for me | A rule for your own work, in every project. |
| Refuse | The agent does not do it. A note you add goes to the agent. |

- A task that asks waits for you, and the agent spends nothing while it waits. It goes on in the same session
  with your answer.
- When the task stops waiting without your answer (you send it back to work, move it, accept or stop it), its open
  questions close as unanswered: they leave **For me**, and the task history says so. If the agent needs the same
  thing again, it asks anew.
- If the lead agent or an agent in a folder asks while you are away, the question stays open under **For me**
  and as a notice. Your answer reaches the agent when you give it.
- Some actions are never remembered and are asked every time: publishing a package, dropping a database,
  cloud commands, and commands whose effect cannot be read (code inside a string, a script, a program named by a
  variable).
- A rule made by an answer never lifts a rule that denies.

