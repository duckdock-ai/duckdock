# Agents, routes, the lead agent, connections to models and runtimes, environments

## Agents and routes

DuckDock starts with agents, not with pipelines. Each task goes to one agent, and the task says why. A
pipeline is something you add later, when one agent is not enough.

### The three starting agents

On first start DuckDock creates three worker agents. They belong to the whole DuckDock, not to one project,
and you can change or remove them like any agent you make yourself.

| Agent | What it does | Changes files | Turn limit |
|---|---|---|---|
| **Coder** | Writes and edits the project files in the task's own copy, and can open the app in a browser. For any task that must change files. | yes | 80 |
| **Reviewer** | Checks a change or the code against the project's rules (`REVIEW.md` when the repository has one) and gives a verdict. | no | 40 |
| **Researcher** | Answers a question about the project or the world: reads the code and the web and writes what it found to the project knowledge. | no | 40 |

An agent's *when to use* line (`about`) is what the lead agent reads to pick it. Reviewer and Researcher are
marked **read only**: the write tools are taken from them, and their shell cannot write.


How to make your own agents, give them a model and limit what they reach is in
Agents and connections.

### Ready agents with their own rights

*New agent* also offers agents that DuckDock ships with their working rules and their own permission rules
(scope agent, under *Settings → Permissions*). The lead agent makes them with `agent.from_template`.

- **Integrator** brings a pull request to a mergeable state. It keeps the branch fresh with the base, fixes
  failed checks and conflicts, and answers remarks. It never pushes: DuckDock pushes through the project's
  connection, such as a GitHub App. It never force-pushes, merges or approves, and it cannot read the person's
  keys, the keychain or `gh auth`.
- **Release** bumps the version, writes the notes from the merged pull requests, opens the version pull
  request on a `chore/release-X.Y.Z` branch and claims the release. A push of the claim asks you first.
  Publishing the release and approving the deployment are refused to it: they stay yours.

Both copies are ordinary agents: change their rules and permission rules as you like.

### No pipeline by default

A new project has no pipeline. A task without a pipeline goes to one agent and walks a short route that
DuckDock puts together for it:

A task for an agent that changes files:
- Coder (`work`), by agent
- Project check (`check`), by DuckDock
- Your decision (`human`), by you
- Merge (`merge`), by DuckDock

A task for a read-only agent:
- Researcher (`work`), by agent
- Your decision (`human`), by you

The project check runs the project's check command; with no command set, it passes with a note that no check
is set. A failed check, or a return by a person, sends the work back to the agent. After two such rounds
(`agent_max_loops`) the task waits for you to decide. What must be true to accept such a task
is set under *Decision criteria* in the project's *Code and checks*: without evidence
a criterion counts as unmet, and the criteria can keep the task from being accepted until they are met, unless
a person gives a reason. See Rules and evidence.

Add a
pipeline when a task needs more: a second agent's review, CI, a pull request, a release.

### How a route is chosen

A task's **route** is either a pipeline or one agent. When a task is created, DuckDock takes, in this order:

1. the pipeline named for the task;
2. otherwise the agent named for the task;
3. otherwise the pipeline bound to the task's *Type* (see Task properties);
4. otherwise the project's default pipeline, if it has one;
5. otherwise the first agent in the list.

A task that names both a pipeline and an agent has that agent work the pipeline's steps set to
*The task's agent*. A pipeline whose work steps all name their own agents refuses a different one:
"this pipeline sets who works its steps". See Who works a step.

A task agent cannot pick the route of a task it creates: its subtasks follow the type and the project
default.

The lead agent picks the route itself before it creates a task. By default it names one agent: work without
code changes (a question, research, a check) goes to an agent that changes no files, a code change to one that
does. It takes a pipeline only when the project has one whose purpose fits the task, or when the task's type
carries one, and it does not create pipelines unless you ask.

#### The reason on the task

Whoever chose the route leaves a line in the task's feed: *Route "Coder" chosen by …: why*. A route chosen
without a reason says so. When a task's type usually goes through another pipeline, the feed warns that the
route may be wrong. Routes you choose yourself carry no such line.

To change the route, open the task and pick it under *Route*: *Pipelines* or
*One agent, no pipeline*. The same is `task.update` with `pipeline_id` or `agent_id`. A route
cannot change while an agent is running on the task. Routes that people change after the lead agent chose them
are counted as a signal for improvements.

### Tasks that change code and tasks that only read

**An agent that changes files** works in the task's own git worktree, on its own branch. DuckDock makes the
copy before the first agent, copies the project's carried files into it and runs the prepare command (see
Projects). Your own checkout is never touched.

If such an agent finishes without changing anything, DuckDock removes its copy and branch, and the task
waits for you with *No changes to the code. Read the result and accept it.*

**A read-only agent** given a task of its own works in the project folder itself, read only, with no
worktree and no branch. The task feed says *in the project folder, read only*. It reads the folder as it is,
including uncommitted changes and whatever branch is checked out. In a pipeline, a read-only agent on a work step
reads the task's copy when the task already has one, and a review step always reads the task's copy.

### Accept result or apply changes

The button that accepts a task says what will happen:

| Button | When |
|---|---|
| *Apply changes* | A merge step follows your acceptance. |
| *Accept result* | There is nothing to merge: a research answer, a review, a worker that changed nothing. |
| *Accept* | The task has a branch, but its route has no merge next (for example a pull request follows, or nothing does). |

A person step can give the button its own name; see `human`. The full flow of a
decision is in Review and acceptance.

When the lead agent proposes a decision in the chat, the same split holds: it may offer *apply the changes*
only when the route delivers the changes (a merge or a pull request), and *accept the result* only when it
does not. DuckDock refuses the wrong one.

### Sub-agents are off

Claude Code can start sub-agents of its own (its `Agent` tool). Each one repeats the whole context, so the
cost multiplies. In DuckDock they are off unless allowed: an agent's `subagents` setting (0 to 6, 0 by
default), or a pipeline step's `subagents` limit, which takes precedence. Over the limit, the call is refused
with the reason.

### When an agent is refused again and again

Every tool call of a task agent passes DuckDock's guard: the sandbox, the read-only rule, the hosts of the
project, the permission rules, plugin rules. When an agent's calls are refused three times in a row, or twenty times in one run,
DuckDock stops the run and the task waits for you with the last refused calls. You choose:

- *Continue*: the agent goes on in its session, and the count starts again;
- *Return with a note*: the agent gets your note and goes on;
- *Stop*: the task stops, with its working copy kept.

The command behind the choice is `ask.answer`. Only a person answers it; the lead agent cannot.

A request to reach an internet host the project does not list is different: it is not counted as a refusal
but asked as a question. See Sandbox and isolation.

## Agents and connections

A **task agent** is a named worker that does the work of a task: a Coder that changes files, a Reviewer that
gives a verdict, a Researcher that reads and reports, or any agent you make. The
lead agent in the chat hands tasks to them. Every agent runs on a **connection**: a
signed-in account, a key or your own model server.

How a task picks its agent, and what happens with one agent and no pipeline, is in
Agents and routes.

### What an agent is made of

Agents are listed in *Agents*. Each one has:

| Field | What it is |
|---|---|
| *When to call* (`about`) | One or two sentences on what work to give it. The lead agent picks an agent by this, not by name. |
| *Agent instructions* (`prompt`) | The rules it works by, added to the runtime's system prompt. |
| *Read only* (`read_only`) | The agent reads the project and runs commands, but never changes the project files, on any step. |
| *Runtime*, *Model*, effort | What it thinks with. See Runtimes. |
| *Internet* (`internet`) | Whether it may reach the web. In an isolated project, only the hosts the project allows. |
| Browser (`browser`) | Whether it may open the app in a browser. |
| *Sub-agents* (`subagents`) | How many sub-agents one run may start, 0 to 6. Off (0) by default. |
| Skills (`skills`) | Skills it gets in every task. |
| Connection (`connection_id`) | An account of its own. With no connection and no model of its own, the agent runs on the lead agent's connection and model while that connection works, and otherwise on the first working connection of its runtime, in the order the connections were added. The agent's screen and the models screen say which: “Same as the lead” with the model. |
| *Turn limit per run* (`max_turns`) | How many turns one run may take. |
| *Role* (`role`) | Your own word for lists. It changes neither the work nor rights. |

DuckDock starts with three agents. You can change or delete them.

| Agent | Turns | What it does |
|---|---|---|
| Coder | 80 | Changes code in the task's own copy. Has a browser. |
| Reviewer | 40 | Read only. Checks a change or the code against the project's rules (`REVIEW.md` when the repository has one) and gives a verdict. |
| Researcher | 40 | Read only. Answers a question about the project or the world and writes what it found to the project knowledge. |

To make another, press *+ New agent* and start from a preset, or *Build with the lead agent*.
When the lead agent makes or changes an agent, it shows you a draft first.

An agent's page groups all of this into rows: **Who it is** (name and look, when to call, working rules),
**How it works** (model, effort, runtime, how many at once, spend), **What it can do** (may change files,
internet, browser, skills, connected services, MCP servers) and **Where it works** (its running tasks and the
pipeline steps that name it). Each row shows its current value, and a row with an arrow opens its own page.
**Give a task** starts a task that this agent performs alone. When the lead agent proposes an agent, its pointer
opens each row it fills in, types the values on that row's page and comes back, and nothing is saved until you
press **Create agent** or **Save**.

#### How to fill an agent in

An agent is read twice: by the lead agent, which chooses it from *When to call*, and by the agent itself, which works by its rules. Fill in only what one of them needs.

**When to call.** Say what work the agent takes, in one or two sentences with a concrete kind of work. The lead agent routes a task by this text and never by the name, so a vague line sends tasks to the wrong place.

| | Example |
|---|---|
| Good | "Changes the web interface: components, styles and their tests. Opens the app in a browser to check it. Not for the server or for database changes." |
| Bad | "Helps with the code." |

A good line names the work, the place it is done in and, when two agents are close, what is not for this one. When tasks keep going to the wrong agent, the line is usually the cause.

**The model, by the kind of work.** Reading, searching and gathering facts needs a small, fast model. Writing and changing code takes the model you trust with it. A review or a hard judgement (weighing sources, finding what is wrong in a change) takes a stronger one. Leave the model empty to use the main one, and pick a smaller one only when a bad result is cheap to see. A large model on a task a small one does well is the most common waste.

**The permission preset.** An agent follows the project's preset unless you give it its own. Give an agent its own only when its work differs: a reader on **Read only**, a worker that must not ask on **Auto**. Do not use a wide preset to make a question go away; fix the rule that asks instead.

**Working rules, and what belongs in `AGENTS.md`.** The repository's `AGENTS.md` (or `CLAUDE.md`) reaches every agent that works in it. Put there what is true for everyone: how to build and test, the style, the places not to touch. Put in the agent only what differs for this agent: its role, the kind of answer it hands back, the checks it alone makes. A rule written in both places drifts apart, and the agent then follows the older one. Keep the agent's rules short and replace a wrong sentence instead of adding a note after it.

**When a skill is better.** A procedure that several agents use, or that only some tasks need (how to cut a release, how to review a migration), is a skill: it is loaded when the task asks for it and is kept in one place. Put in the agent's rules what every task of this agent needs.

**The task brief.** Whatever agent gets a task, it receives the brief: `objective`, `deliver`, `scope` and `check`. Of the four, **check** is the one that decides whether the work can be accepted: a command to run, a behaviour to see, or the question the answer must settle. A task without a way to check it comes back with an opinion instead of a result. An agent's rules should say where to look for the brief and what to do when `check` is missing: ask, not guess.

**Common mistakes.**

- The same rules in the agent and in `AGENTS.md`.
- A *When to call* that fits every task ("general work") or names no kind of work.
- A big model, a wide preset or many turns where a small model, **Read only** and the default turn limit are enough.
- Two agents whose lines overlap, so the choice between them is a guess.
- Rules that retell the pipeline: the steps, the review and the merge are the pipeline's, not the agent's.

#### Sub-agents are off

A sub-agent (the `Agent` tool of Claude Code) reads the whole context again, so it multiplies the cost of a
run. Every agent has sub-agents off unless its *Sub-agents* field allows some. A pipeline step can
set its own number in its limits, which wins over the agent's. When they are allowed, the agent is told to
start them only when the task, the person or the project's rules ask for it, and a run that has used its
number is told to finish the work itself.

A plugin turned on for the project can bring agents of its own. They run through the same `Agent` tool, and
turning the plugin on is the ask: the agent keeps the tool for them, is told their names, and may start up to
6 of them in a run even with its own sub-agents off. Other sub-agents stay as its field says. A step whose
limits set sub-agents to 0 keeps the plugin agents out too, and the plugin's row in **Settings › Plugins**
names those steps.

#### The turn limit is a budget

The turn limit is the budget of a step, not a failure. When it is used up, the step goes on hold with a clear
text, the tries of the step policy are not spent, the session is kept, and a repeated start continues from the
same place. Near the end of the budget the agent gets one note: record what is done and continue.

An agent also sees its real limits from the start. Its first message ends with one line: when the step
started, its turns, the step timeout when the step has one, and how much of the task's token budget is left
when the project sets one. About every ten minutes a note after a tool result says how much time has passed.
DuckDock enforces the limits itself; the line only shows them.

#### The tools a step gives its agent

Every tool an agent has costs room in each of its turns, and the start of every request is kept in the prompt
cache only while it stays the same. So every step of a project, work or review, gets the same tool list:
DuckDock loads one working set at once and offers the rest by name only. The agent loads one of those with a
single tool search when the work calls for it.

Loaded at once for every step: `report_result`, `submit_review`, `ask_operator`, `report_problem`, `block_task`, `leave_note`,
`propose_task`, `memory_search`, `memory_read`.

- A tool of the other role is listed but refused when it is called: a review step that calls a writer, or
  `report_result`, is told it may not, and a work step that calls `submit_review` the same. A step may call
  the tools its type names, so the knowledge step writes knowledge although it only reads code.
- What a step asks for does not change the list. The knowledge step's knowledge writers, `ask_doubter` for a
  step with the doubter turned on, `attach_file` for a step that must return data and `skill_read` for attached
  skills are named in the brief, and the agent loads them with one tool search.
- The DuckDock runtime defers the same tools, and every tool of a connected tool server or a plugin's
  server: the agent sees their names in `ToolSearch`, loads the definitions it needs and calls them through
  `ToolCall`. The tool list stays the same for the whole run, so the prompt cache keeps working.

#### Reporting a broken task or environment

An agent that runs without a person can say that something around it is broken without stopping the work.
`report_problem` takes what is broken, how the agent saw it, and whether it is about the task or the
environment (keys, services, tools, the machine). It always answers the same way and never stops the run. The
reports reach **For me** as *Problems agents reported*: one group per task and one for the environment of the
project, with the same report counted in one line. The first report of a group also raises a notice.
**Dealt with** closes the group.

#### Agents do not talk to each other

Agents exchange work through tasks and project knowledge, never directly.

### Connections

A connection points to a model provider and a way to sign in.

| Way | What it is |
|---|---|
| `local` | The sign-in the provider's own program keeps on this machine, including a subscription. |
| `token` | A token. |
| `api_key` | An API key. |
| `endpoint` | Your own address, with a list of models and an optional key. |

Connections are made in the introduction or under
*Settings › Models*. Keys are never taken in the chat: the lead agent reads the connections and
opens the models screen for you. Which providers there are, and how to connect OpenAI-compatible servers and
local models, is in Providers and local models.

#### Runtimes

A connection runs on one of three runtimes:

| Runtime | What it is | Used for |
|---|---|---|
| Claude Code | The Claude Code program through the Agent SDK. It ships with DuckDock. | A Claude sign-in or subscription, Claude keys and tokens, and Anthropic-compatible addresses (OpenRouter, DeepSeek, Z.ai, Moonshot, Ollama, LM Studio). |
| Codex | The Codex program on this machine. | A ChatGPT sign-in or an OpenAI key. |
| DuckDock | DuckDock's own agent loop, talking to the provider's API directly. | An Anthropic or OpenAI key, your own Anthropic-compatible address, and OpenAI-compatible servers: vLLM, Groq, Mistral, Gemini, Azure OpenAI, and Ollama or LM Studio over their OpenAI API. A Claude subscription does not work here. |

Every connection lists the runtimes it can serve, and an agent picks among them. All three get the same
DuckDock tools, the same guard on every tool call and the same sandbox for the shell.

#### A connection counts only after a real answer

A found sign-in or an answering local server is only offered. A connection counts as working only after the
model gives a real answer to a short request. When the check fails, the reason is reduced to one word (sign-in,
rejected, billing, rate limit, unreachable, timeout, model, unknown) that the screen uses to say what is wrong
and what to do.

#### A second account

A connection flagged as having its own account gets its own settings folder under `accounts/` in the data
folder. Sign-in, state and runs go with it, and the sign-in on the machine is not touched. When the connection
is removed, the account signs out and the folder is removed.

#### Usage and limits

For a subscription, DuckDock reads the plan usage through a runtime session: the *5 hours* and
*Week* windows with the share used and the reset time. A failed read is shown as "could not find
out", not as a connection error.

For a connection billed per use (an API key, or a model server with an address), the row shows what DuckDock
itself spent through it: today, this month and in total, in
dollars at the list prices of the model catalog. The provider does not report the remaining credit of an
ordinary API key, so the row says so: the figures are DuckDock's own runs, and spend made outside DuckDock is
not in them. A model the catalog has no price for is named under the figures, since it is counted at the
price of the reference model.

A connection can have a budget: an amount, how often it renews (never, every day or every month) and,
optionally, the day it starts to count. On a connection billed per use the amount is in dollars, so credits
given once, such as $200, are a budget that never renews from the day they came. On a subscription it is in
weighted tokens. The row then shows a bar, "$X of $Y left", and when the budget renews; a monthly budget
renews on the day of its start date. Once it is used up, new runs through the connection wait until it
renews or is raised. The refusal says what it is,
`Budget for <connection> is used up: $X of $Y. Raise it in Settings › Models.`, in the chat, on the task and
in a folder session; it is not shown as a broken connection.
The command `connection.spend` gives the same figures.

An OpenAI connection with an API key can also take an **Admin key**, in the connection's settings. DuckDock
uses it only to read the organization's costs report for this month and shows it next to its own count, so
spend made outside DuckDock is visible too; it never uses the Admin key for model calls. The figure is for the
whole organization. An Admin key is created in the organization settings of the OpenAI platform (the link
*Create an Admin key in the OpenAI organization settings* opens that page); it is stored encrypted like other keys and can be removed at any time. The command
`connection.costs` gives the same figure.

An agent without its own connection moves to the next working one if the first did not pass the check or ran
out of budget. A run that uses up the budget while it works stops at its next tool call, and the task goes to
Stopped with the same "Budget for … is used up" reason. What happens when a provider stops accepting requests is in
What happens at a provider limit.

### An outside agent

An agent that runs outside DuckDock, such as Claude Code in a terminal, connects to it over MCP at
`/mcp/operator` on the server. *Settings › Accounts*, under *External connection (MCP)*,
issues a key and shows the command with it once; DuckDock keeps only a hash of the key, so a lost command means
issuing a new key, which ends the earlier one. It gets tools for projects, tasks, agents, pipelines, knowledge and the code map,
each limited by what its key allows. The code map tools are `map_status`, `map_search`, `map_area`, `map_explain`,
`map_path`, `map_impact`, `map_diff`, `map_tour`, `map_overlap` (what a task's change reaches and the tasks that
touch the same code) and `map_build`: they name the project by its name or id, never a folder, answer within a
budget, and say which commit of the base branch they describe and how far the branch has moved since. Accepting a task and merging it into the base branch is not possible over
this connection.

## The lead agent

The lead agent is the agent you talk to in the chat beside every screen of a project. It reads the project,
creates tasks, gives each one to an agent or a pipeline and tells you how things stand. Everything you can do in
the interface it can do through the same commands, so you can run your work from the chat; see
Working through the main chat. It never writes code. Work that changes
files, or that takes a lot of reading, becomes a task for a task agent.

A task the lead agent creates goes to the backlog and waits there, whatever the mode. It starts when you ask the
lead agent to start it, say go, or move it yourself.

### Your conversations and a task's thread

Each person has their own conversations with the lead agent in each project. Others see one only when its owner
shares it (*Share with everyone in the project* in the list of conversations), and the lead agent acts
with the rights of the person it answers, never more. Two people can talk to it at the same time.

Besides the main chat, each person has one thread with the lead agent per task: the task's
*Chat and events* tab. There the lead agent answers about that task with the task in view, what waits
for you on the task is answered in place, and the line of your decision lands. The main chat keeps a link to the
task. See The task's thread.

A task, pull request, commit or knowledge page named in a reply becomes a live chip. A task chip is followed by
what the task made: a chip for each knowledge page or diagram it wrote and for each file its agents wrote, which
opens the page or the file beside the chat. The same chips stand under *Made in this task* on the
task's *Overview* and *Report*, and beside each row of *Finished recently* on
*For me*. They come from one record, the one the context panel lists as a conversation's outputs
(`task.outputs`).

When the lead agent changes several things of one kind in one answer, they share one card in the chat:
"Created 4 tasks", the titles, and *Open*. In a shared conversation the card names the person it
acted for.

### Several projects from one chat

A conversation belongs to the project you started it in, its home project, but the lead agent works across
every project of DuckDock from it. Ask "change the schedules API in server, then show it in web" and it creates a
task in each project, the web one waiting for the server one, without you switching projects.

- Everything it creates or changes goes to the home project unless it names another one. Every tool and command
  that works in a project takes the project by name.
- A name it does not know is refused with the list of projects; when two projects could fit, it asks you which.
- Every card, proposal and draft about another project carries that project's name, so you see where a change
  lands before and after it is made.
- In *Discuss* a task in another project always comes as a proposal card, even when you asked for
  it: you press *Do it* once you see the project is right.

### What it can do

The lead agent works through the same named commands as the interface. Each command has one rule for it:

| Rule | What it means |
|---|---|
| free | It runs the command. |
| ask | It runs the command only after you agree. Commands that remove something are *ask* by default. |
| draft | It never saves the change itself. It shows you a draft, and the change is saved only when you say yes. |
| never | The command is closed to it: commands that carry or return secrets, and the chat itself. |

Agents, pipelines, statuses, skills, project settings, scheduled starts and environments belong to you, so
their commands are *draft* for the lead agent. Decisions that are yours (accepting work, people and roles, the
settings of DuckDock itself) go through a question in the chat and run on your behalf once you agree. When
nobody is at the screen, such commands do not run.

#### How much it does on its own

Every conversation has a mode, a switch above the message field (*How much the agent does on its own*).
A new conversation starts in *Discuss*.

| Mode | What happens to a command that changes something |
|---|---|
| *Discuss* | It is not run. It goes on a proposal card in the chat; all the changes of one answer share one card, and *Do it* runs them once, on your behalf. |
| *Plan* | It is not run. The agent proposes it as a draft: you see the filled form and save it or say what to change. |
| *Do* | The agent works on its own and asks only before removing something and before your decisions. |

Only a person changes the mode.

#### A goal with a deadline or a budget

You can hand the lead agent work to carry on by itself: "finish the epic by 18:00, at most $20". It sets a goal for this conversation. The goal is your go for the backlog tasks it covers, so the lead starts them without asking again; it still asks before what belongs to you, and it works with your rights. DuckDock wakes it when a task is done, gets stuck, fails a check or a person answers, and every 15 minutes. The goal shows under the chat header and on top of the State screen, with **Stop**. At the deadline, at the budget, when the epic is done or when you press **Stop**, the lead stops and one report appears in the conversation: what is done, what is left, what was spent and which decisions wait for you. The budget counts everything the project spends from the moment the goal is set, and for an epic with tasks in other projects, what those projects spend too; tasks already running finish on their own.

### Where it runs

The lead agent runs on any working connection, like a task agent. Its model, its connection and its runtime
(`chat_runtime`: Claude Code, Codex or DuckDock's own) are set in
*Settings › Models*, under *Model for each kind of work*. When the connection cannot serve that
runtime, or its program is not installed, the lead agent moves to DuckDock's own runtime, then to the runtime
of the connection. So with only an OpenAI key, or your own OpenAI-compatible server, the chat works on
DuckDock's own runtime. On Codex it answers without streaming and takes your next message as a new turn.

A task agent with no connection and no model of its own runs on the lead agent's connection and model, so
choosing a model for the chat (or *Use it* on a model) moves those agents too. When the lead's connection does
not work, they take the first working connection in the order the connections were added.

### What it reads

The lead agent reads the folders of DuckDock's projects: its home project's and every other project's. Its file
tools (`Read`, `Grep`, `Glob`) are refused for any path outside them; it is told to propose a task instead, and a
Researcher reads that place for you. With more than one project, the start of a conversation names every project
with its folder.
It has no shell, no file writes, no web access and no sub-agents.

To know DuckDock itself, it reads the built-in skill `duckdock` with `skill_read`: a map of references about
tasks, pipelines and step types, forks and joins, rules, permissions, evidence, pull requests, knowledge,
agents, settings and troubleshooting. The references are made from these pages and from the step types
themselves, so they say what this version of DuckDock does. Turn the skill off under skills, and the lead
agent's prompt stops pointing to it.

Its own turns are kept short on purpose. Every step it takes sends the whole conversation to the model again,
so long reading goes into a task: more than a few files, anything outside the projects, a study of a
repository that is not a project here, or writing several files or skills. A Researcher reads and reports, a Coder changes files, and the
lead agent brings back what they found.

When a repository is not trusted (the project setting `repo_settings` is off, the default), the lead agent
starts without the repository's Claude Code settings: no hooks, permission rules or tool servers from
`.claude/settings.json`. DuckDock gives it the repository's `AGENTS.md` and `CLAUDE.md` itself. Only a person
can turn `repo_settings` on; the lead agent cannot, even from a draft you saved.

### It stays quiet until you write

Task events never start the lead agent. A finished task, an agent's question or a stopped step does not cost
a single token of the lead agent.

- **A line in the chat.** When a task starts waiting for you, the chat gets a short line,
  "A task waits for you:", with links that open each task on its thread. Lines that arrive within a few seconds
  are gathered into one. Above the chat, *Waiting for you: 1* counts everything that waits for you
  and opens *For me*.
- **A mailbox for your next message.** When you write next, the lead agent gets a short note from DuckDock
  before your words: which tasks changed state since its last answer, and what you decided about them in the
  meantime (accepted, returned, archived). It is told the person already sees them, and it reads a task in
  full only when your message needs it.
- **Which events it hears about** is a setting of the project: *Settings › Project settings › Notifications*,
  *What the lead agent hears about*. By default it hears about decisions, questions and stops, and
  not about finished tasks. How you yourself are told is your own
  notification settings.

There is one exception. When you ask the lead agent to go on by itself once a task is accepted (for example,
"when the research is accepted, propose the agents it suggests"), it notes what it means to do. When you accept
that task in the same conversation, DuckDock brings the plan back to it once. It then says in a sentence or two
what it proposes next and waits for your go.

### Cost

A few things keep its turns cheap:

- **A longer cache after a pause.** When you write after more than five minutes of quiet, the turn keeps the
  prompt cache for an hour instead of five minutes (on Anthropic models), so the next reply after another
  pause reads the conversation from the cache. An hour-long cache write costs more, and DuckDock counts it that
  way: see Tokens and spending.
- **A small starting tool set.** Only the tools it uses all the time are loaded with every turn. The rest it
  finds by name with a tool search when it needs one.
- **No sub-agents.** The `Agent` tool is closed to it.
- **The limits hold it.** When the project's daily or weekly token limit is used up, the lead agent does not
  answer until the limit frees up or is raised. See Tokens and spending.

### Remembering a conversation

The lead agent remembers two kinds of facts between conversations. Facts about the project go to
Knowledge. Facts about you go to your notes, which you see and edit in
*Settings › General*, *What the lead agent remembers about you*.

It writes them when you say something worth keeping. It can also reread a conversation in the background:
*Review of a conversation* in the same place sets how many of your messages pass between two
reviews. It is off by default (`chat_memory_interval` is `0`), because it is model work you
did not ask for. When it is on, it runs in every mode, *Discuss* and *Plan* too, in one short
call on the small model of the knowledge search terms. It saves with the rights of the person whose conversation
it is, so it never writes what that person could not. What it keeps shows as a line in the conversation, and what
it writes to Knowledge waits for your confirmation. The command `conversation.remember` runs it by hand.

### Talking while it works

While the lead agent is answering, you can keep writing.

- **Enter queues** a message. It shows above the input as *Queued — the agent reads it at its next step*.
- ***Send now*** on a queued message (or Cmd+Enter on macOS, Ctrl+Enter elsewhere) moves it to
  the front and interrupts the current turn. The agent keeps the work it has done so far and reads your message
  at once. If the agent was waiting on a question it asked you, your message replaces the answer.
- ***Cancel*** takes a queued message off the queue and puts its text back into the input.
- **Esc or *Stop*** stops the answer. What the agent wrote so far stays in the chat, marked as
  stopped, and its next turn is told how much of it you saw. Nothing starts by itself after a stop: every
  queued message of yours goes back into your input field with its pictures.

The same from a script or the command line: `chat.send_now`, `chat.unqueue` and `chat.stop`.

#### Side questions

Start a message with `/btw` to ask a side question. The agent answers beside the chat, without stopping its
work and without adding to the conversation.

### Commands

| Command | What it does |
|---|---|
| `chat.send` | Send a message to the lead agent of a project. |
| `chat.send_now` | Deliver a queued message now, interrupting the current turn. |
| `chat.unqueue` | Take a message off the queue. |
| `chat.stop` | Stop the answer; queued messages go back to their authors. |
| `chat.compact` | Compact the conversation now. |
| `chat.clear` | Start a new conversation. |
| `conversation.update` | Rename, archive, or set the mode of a conversation. |
| `conversation.remember` | Review a conversation for facts to keep, now. |

## Environments

An environment is a place where the project is running so that it can be looked at, for example a local stack.
The rule: everything that can be checked is done by DuckDock itself, not by an agent.

### What an environment is made of

An environment is described in the project settings, under *Access and environments*, or with the
`environment.save` command. Only a person who manages DuckDock may: the commands run on this machine. The lead
agent proposes an environment as a draft; nothing is saved until you press *Save*.

| Field | Required | What it is |
|---|---|---|
| `project_id` | yes | The project the environment belongs to. |
| `name` | yes | Its name. |
| `refresh_command` | yes | What DuckDock runs to bring the environment up to date. |
| `status_command` | no | What DuckDock runs to ask whether it is alive. |
| `stop_command` | no | What DuckDock runs to stop it. |
| `url` | no | Its address. Two environments on one address are not saved. |
| `dir` | no | A folder on this machine the environment belongs to. It must exist. |
| `serves` | no | Related projects that run in the same environment: an API and its interface in one stack. |

### How DuckDock runs it

- DuckDock runs the commands of an environment in its folder (`dir`), or in the project's repository folder when
  it has none.
- Refreshes go one at a time per environment. After the refresh command DuckDock runs the status command until
  the environment answers, and records the commit of every project that runs in it. An environment that does
  not answer counts as a failed refresh.
- Once a minute it asks whether the environment is alive.
- A task agent only reads an environment: the address, the state and the commit are in its instructions. An
  agent cannot refresh or stop one.

### Commands

| Command | What it does |
|---|---|
| `environment.save` | Describe an environment, or change one by id. |
| `environment.refresh` | Bring an environment up to what the main checkouts of its projects hold now. Answers at once; the state of the environment shows how it went. |
| `environment.stop` | Stop an environment with its stop command. |
| `environment.remove` | Forget an environment. What it runs is not stopped. |

### In a pipeline

A step of the type `environment` refreshes the environments of the project. It
goes after the merge. On a failure it returns the task to the author with the output of the command. In a
project without environments it is passed by.

A pipeline that delivers to a local stack can end this way:

A pipeline that refreshes the environment:
- Build (`work`), by agent
- Project check (`check`), by DuckDock
- Architecture and quality (`review`), by agent
- Knowledge update (`knowledge`), by agent
- Acceptance (`human`), by you
- Merge (`merge`), by DuckDock
- Environment refresh (`environment`), by DuckDock

### What is not built

An environment per task does not exist: an environment follows the base branch of its projects.

## Providers and local models

DuckDock doesn't include a model. Agents work through a model you connect: a program already signed in on
this machine, an API key, a hosted provider or a model server you run yourself. This page says which of them
work with which runtime, and what a local model needs to be useful.

### Runtimes

A runtime is the program that runs an agent's loop: it sends the conversation to the model, runs the tools
the model asks for and gives the results back. Every agent has one, under *Runtime* in its
settings.

| Runtime | What it is | Signs in with |
|---|---|---|
| Claude Code | The Claude Code program, driven through the Claude Agent SDK. | A Claude subscription (the sign-in on this machine or a subscription token), an Anthropic API key, or an address with an Anthropic-compatible API. |
| Codex | The Codex CLI. | A ChatGPT sign-in on this machine or an OpenAI API key. |
| DuckDock | DuckDock's own agent loop. | An API key (Anthropic or OpenAI), an address with an Anthropic-compatible API, or any server with an OpenAI-compatible API. |

#### A Claude subscription works only through Claude Code

A Claude subscription (a sign-in on this machine or a subscription token) is used only by the Claude Code
runtime. The DuckDock runtime reaches models only through the providers' official APIs, so it needs an API key
or an address. If an agent on the DuckDock runtime is given a subscription connection, the run is refused with
that reason. The same holds for a ChatGPT sign-in: it works through Codex.

#### Which connections each runtime can use

A connection lists the runtimes it serves. It always serves its own runtime. It also serves the DuckDock
runtime when the official SDK can reach it:

- an Anthropic API key, or an address with an Anthropic-compatible API (Ollama, LM Studio, OpenRouter,
  DeepSeek, Z.ai, Moonshot or your own server);
- an OpenAI API key;
- any address added under one of the OpenAI-compatible providers below.

An agent with no connection and no model of its own runs on the lead agent's
connection and model (“Same as the lead” with the model). When the lead's connection does not work, or cannot serve
the agent's runtime, the agent takes the first working connection that serves its runtime, in the order the
connections were added. An agent's own connection or model, and the model chosen for a kind of work, still come first.

The lead agent follows the same rules. When its connection cannot
serve the runtime it is set to, it moves to the DuckDock runtime, so the chat works with only an OpenAI key or
an OpenAI-compatible server too.

Whatever the runtime, every tool call passes DuckDock's guard, the turn limit and the repeat limits, and the
tokens count toward the project's limits. In an isolated or read-only run, Codex works inside DuckDock's
sandbox with the project's hosts. A step whose runtime cannot hold a limit the step needs is refused with the
reason before the work starts.

### Connect a provider

Open *Settings › Models* and pick a provider. A connection counts as working only after the
model replied to one short request: press *Connect and test*. If the check fails, the
connection shows the reason and what to do (see Troubleshooting).

For a server with an address, *Ask the server* fills *Models* with the models it
serves. The first model in the list is the default.

| Provider | Runtime | How it connects |
|---|---|---|
| Claude | Claude Code | The Claude Code sign-in on this machine, a subscription token, or an API key. |
| ChatGPT · OpenAI | Codex | The Codex sign-in on this machine, or an API key. |
| OpenRouter | Claude Code | Address and key (Anthropic-compatible API). |
| DeepSeek, Z.ai · GLM, Moonshot · Kimi | Claude Code | Address and key (Anthropic-compatible API). |
| *Own address* | Found from the address | Any server: DuckDock asks it what it is (Ollama, LM Studio, vLLM, llama.cpp, an OpenAI- or Anthropic-compatible API) and picks the runtime. Embedding models it lists are left out: they do not chat. |
| Groq, Mistral, Gemini · Google | DuckDock | The provider's OpenAI-compatible address and your key. |
| Azure OpenAI | DuckDock | The OpenAI-compatible address of your Azure resource and its key. |

Keys are stored encrypted on the machine DuckDock runs on. The lead agent never takes a key in the chat; it
opens this screen instead.

### OpenAI-compatible servers

The OpenAI-compatible providers serve only the DuckDock runtime. DuckDock speaks the Chat Completions API
to them. Servers that call themselves compatible still differ in small ways, and DuckDock adjusts to each by
its address: the name of the output limit field, the role of the system prompt, usage in the stream, the
tool name on a tool result. The prompt cache key is sent only to OpenAI itself. An effort level is sent only
to models that list one.

A server that refuses tools for a model is asked again with the tools described in the prompt, and
DuckDock remembers that for the model.

#### Small models and tool calls

Small and local models make mistakes when they call tools. DuckDock repairs what is unambiguous and tells the
model the rest:

- a tool name written differently (case, dashes, `CamelCase`, a `_tool` ending) is mapped to the one tool it
  names;
- a text value is turned into the number, yes/no, object or list the tool expects;
- arguments that are not valid JSON go back to the model as they were, so it can see the mistake;
- an unknown tool name gets a "did you mean" with the closest tool;
- an answer made only of tool calls written as text (`<tool_call>` blocks, `<function=…>` blocks, a fenced
  JSON block, `[name]{…}`) becomes real calls when every name is a tool.

### Local models

#### On this computer

*Settings › Models* sizes every model of the catalog that ships with DuckDock for this computer and
recommends one. *Set up* installs the engine (llama.cpp, a pinned build), downloads the model,
checks its sha256, starts it and makes it the model for new chats. The download can be paused and resumed;
what is downloaded stays. The model is reached as the connection *This computer*.

While a model loads into memory, the row shows how far it got. A model with no work for 15 minutes leaves
memory and loads again on the next request. *Settings* on the row picks the context window it
starts with; the window also grows by itself while it still fits in memory.

#### A server you run

Run the model with [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai),
[vLLM](https://docs.vllm.ai) or llama.cpp. Ollama and LM Studio are found on their usual ports on this machine
and offered under *On this computer*. For any other server use *Own address*:
*Find models* asks the server what it is and which models it serves.

#### Model properties

*Settings* on a connection shows, for each model, its context window, whether it calls tools and
whether it reads images, and where each value comes from: the server, the model catalog, you, or an
assumption. Set a value when the server says nothing or says it wrongly. A model with tool calls off gets
them written as text; a model that does not read images gets a note in their place.

#### The context window

The DuckDock runtime needs to know how much text the model can hold, to decide when to compact a long
conversation and how large a tool result may be. It finds the window in this order:

1. The provider's own model list, where it has one (Anthropic).
2. For an address no catalog knows, the local server itself:
   - **Ollama:** the context the loaded model runs with, then `num_ctx` from its Modelfile, then the length
     the model was trained for.
   - **LM Studio:** the context of the loaded model, then the model's maximum.
3. A catalog of models that comes with DuckDock. It is read from disk; nothing is fetched while agents run.
4. Otherwise, 32,768 tokens, shown as assumed until you set it under the model's properties.

A window you set under the model's properties wins over all of these.

Ollama gives a model the context it was started with and cuts a longer prompt without saying so. That is why
the running context wins over the trained length. A model that isn't loaded yet is measured again on the next
run.

The output limit of a run is the model's own, at most 32,000 tokens and at most a quarter of the window, so a
small model keeps room for its input.

#### The minimum window

On the DuckDock runtime, a model whose window is under **32,768 tokens** is refused before the run starts.
The prompt and the tool descriptions take several thousand tokens on their own; in a smaller window the
history would be compacted at every step. The task's feed says how to raise the window.

- **Ollama** starts models with a small context by default. Raise `num_ctx` for the model, or start the
  server with `OLLAMA_CONTEXT_LENGTH=32768 ollama serve`, then load the model again.
- **LM Studio:** raise *Context Length* in the model's settings and reload the model.
- Or choose a model with a larger window.

#### Compaction

When the input of a turn reaches the smaller of the window minus 16,384 tokens and 85% of the window, the
DuckDock runtime compacts the conversation. First it clears old tool results, with no model call. If that is
not enough, a model writes a summary of the middle of the conversation: the run's own model, or the one
chosen for compaction (`service_compaction_model`). The task and the recent turns
stay word for word. A provider's "prompt too long" compacts at once. Each compaction is a line in the task's
feed.

### When a model call fails

On the DuckDock runtime one model call is retried from scratch when the failure may pass: the model is
overloaded, the provider failed on its side (408, 409, 5xx, 529), the connection dropped, a short rate limit,
or the stream sent nothing for five minutes. It is tried up to five more times, with growing pauses of up to 30
seconds, and never sooner than the provider's *Retry-After*. A retry never repeats a tool call: tools run only
after a whole answer came.

A failure a new try can't change is not retried. The run ends, and the task's feed names the kind and keeps
the provider's own words:

| Kind | What it means |
|---|---|
| Key or sign-in | The provider did not accept the key or the sign-in. Check the connection. |
| Billing | The provider reports a balance or billing limit. |
| Rate limit | The provider limited the rate of requests. A limit that resets later than in a minute moves the connection aside until then; see Provider limits. |
| Overloaded, server, network, timeout | Retries did not help. Try again later. |
| Context overflow | The conversation does not fit the window, even after compaction. |
| Too large | The request is too large, usually a picture or a file. |
| Model not found | The provider doesn't know this model. Fix the agent's model or the connection's list. |
| Rejected request | The provider refused the request as it was. |

The Claude Code and Codex runtimes retry by their own rules.

### Effort

An agent's *Effort* is sent in the form the model takes, and left out where the model would
refuse it. Claude models from 4.6 on get an effort level; Claude 3.7 to 4.5 get a thinking budget; OpenAI
models that reason get a reasoning effort. A level the model doesn't have becomes the nearest stronger one.

### Plan usage and limits

A subscription has usage windows and limits. What DuckDock does when a provider stops taking requests is on
Provider limits. How tokens are counted is on
Tokens and spend.
