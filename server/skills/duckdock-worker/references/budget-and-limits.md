# Turns, minutes and the token budget of the task, and what happens when they run out

## Budget and limits

The first message of a step names its limits: the turns, the minutes, and how much of the task's token
budget is left.

- When the turns run out, the step pauses and the work continues from where it stopped.
- When the minutes run out, the step is stopped.
- When the task's budget is used up, the run stops at its next tool call and the task waits until a person
  raises the limit.

The agent plans the work to fit them. When it will not fit, it reports what is done under *unfinished*
rather than rush the rest. Tokens of sub-agents count toward the same budget.

## Limits

A project has three limits, in *Settings › Project settings › Spending*, all off by default:

| Limit | What happens past it |
|---|---|
| *Weighted token limit for a task* (`task_budget_tokens`) | The task's run stops and the task waits for you. |
| *Weighted token limit for a day* (`daily_budget_tokens`) | Every task's run in the project stops, and the lead agent does not answer until tomorrow or until the limit is raised. |
| *Weighted token limit for a week* (`weekly_budget_tokens`) | The same, over the last seven days. |

`0` means no limit. The limits count weighted tokens, with cache reads included at their small weight, and the
tokens of sub-agents an agent starts count toward them too. DuckDock checks them before a run starts and
before a turn of the lead agent. A run that crosses a limit while it works stops at its next tool call; the
task waits for you with the reason and keeps its session, so after you raise the limit it goes on from where
it stopped.

A connection has its own budget, set on its row in *Settings › Models*: an amount, in dollars
for an API key or a model server and in weighted tokens for a subscription, that never renews or renews every
day or every month, from an optional start day. DuckDock checks it before every run through the connection;
past it, new runs wait. The row shows the bar with what is left, and for a connection billed per use what
DuckDock spent through it today, this month and in total
(see Usage and limits).

When a project passes 80% of its daily or weekly limit, and again when it uses all of it, you get a
*Token budget* notice, once per level a day. Where it reaches you is in your
notification settings.
