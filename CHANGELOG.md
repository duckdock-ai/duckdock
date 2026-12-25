# Changelog

What changed for the people who use DuckDock, newest first. Each version has a tag `vX.Y.Z`; how a
version is cut is in `RELEASING.md`.

## Unreleased

### New

- **Pictures show where the work is.** A picture an agent makes or looks at is shown large in the task's chat and in
  its live events, a step that looked at pictures carries small thumbnails beside its row (in the lead chat, in the
  live events and on the run's steps), and Made in this task shows previews of the pictures instead of file rows.
  The lead agent can show a task's picture in its answer, and its own looks at pictures keep their thumbnails.
- **One viewer for every picture.** A click on any picture opens a full-screen viewer that pages through every
  picture of the open task, of an epic with its tasks, or of the conversation: arrows and keys, "3 of 12", the file
  name, Esc to close. Pictures are read from the task's working copy, or from the delivered commit once the copy is
  gone, and never from outside it.
- **An epic's checklist in the chat.** While an epic the conversation asked for is under way, the chat shows its tasks
  with their state (done, running, waiting for you, queued), updated as they move.
- **A tool server's own view shows with its result.** A tool that ships a view (an MCP App, a `ui://` resource) shows
  it under the call in the task's chat and live events, in a sandboxed frame that reaches only the domains the view
  declares. This works for tools used through DuckDock's own runtime.
- **Plugins can show a file type.** A plugin registers a viewer for a file extension (`view:glb`), and DuckDock shows
  those files of a task beside its pictures and in the viewer; the built-in pictures use the same slot.
- **Review against the project's decisions.** A new step, Project decisions, checks a task's change against what the
  project has decided: confirmed Knowledge pages, AGENTS.md and CLAUDE.md, and the decision records in `docs/adr`, read
  as they are on the base branch. Each finding names the decision, the file and lines, why the change breaks it and how
  badly. The decision bar says "Breaks: <decision>", and from each finding you send the task back with it or accept
  with a reason. The report lists the decisions that were checked. A project with no decisions passes with "none
  recorded" and spends no model run. Three reviewers and Work with PRs run the step before your decision and hold the
  decision while a decision is broken, and any pipeline can gate on `{{evidence.decisions.open}}`.

### Fixed

- **Link labels stay off the boxes.** On a dense diagram, such as the areas page of a large project, the labels a
  selected box shows on its links were put at the middle of each line and often covered another box's name. A label
  now moves along its own line to the nearest place clear of every box and group title, and stays at the middle when
  nothing is in the way.
- **Install for the model checker is where you wait.** A task whose model check lacks the checker TLC shows Install TLC
  on its decision bar and its stopped bar too, not only when it asks or is held, and under a statechart that could not
  be checked.
- **A commands draft shows rows.** The lead agent's draft of the project commands showed its Commands field as JSON;
  it now shows a row per command with its name and its command line.
- **A command row keeps Start and Stop while you edit it.** Editing the name or the line of a saved command no longer
  hides its button; it still starts and stops the saved command.
- **The command line hint follows the project.** The empty command row suggested `bun run dev` in every project; it
  now suggests the project's own (`npm run dev` in an npm project), or a plain hint when DuckDock knows none.
- **Draft playback stays in view.** A draft taller than the panel could not be scrolled, so in the stacked layout the
  pointer drew its ring over the chat for fields below the fold; the draft now scrolls inside its own card and the
  pointer brings each field into view. At 1024 px the draft's buttons wrap instead of cutting off "Do not save".
- **Toasts keep clear of action bars.** A toast such as the mode change Undo now rises above a draft's Save bar
  instead of covering it.
- **A model-check worker reports the Java DuckDock found.** When only the checker TLC was missing, a worker ran
  `java -version` in its own shell, which cannot see the Java DuckDock uses, and reported "needs Java 11" on a machine
  with Java 21. The answer of `model_check` now says which Java DuckDock found and runs the checker with, and tells the
  worker not to check it again on its own.
- **The model check points to an Install that is there.** "What to do" and the waiting message said "press Install on
  the task", where there was no such button; they now point to Settings › Models › Model check.
- **Statechart states read as words.** A state named by its variables showed TLA+ values such as
  `done: (a :> FALSE @@ b :> FALS…`; functions and records now read as their keys and values ("done: a no, b no"), or
  as a count when they are long ("3 of 5 yes").
- **A step of an epic is checked by its own criteria.** The criteria of the epic were listed under the step's own,
  so a scaffold step was sent back for features later steps build. A task of an epic now reads the epic's criteria
  apart, as the goal the tasks meet together, and the lead agent gives each task only the criteria its own work can
  meet and puts what only the whole can show on the epic.
- **The lead's dev command starts the app and nothing else.** The lead agent saved `npm ci && npm run dev`, which
  reinstalled the dependencies on every start; it now proposes installing as a separate named command.

- **Pictures an agent makes stay in its work.** On a run with a browser, DuckDock moved every new PNG or JPEG out
  of the working copy into the task's screenshots, so renders and other pictures the agent made on purpose were never
  merged. Now only the screenshots the browser itself saved are moved; every other picture stays where the agent put it.
- **On Windows, programs DuckDock started end when it is killed.** A server ended with `taskkill /F`, or by force
  through the desktop app, left the programs it had started running, such as `docker` from the start-up check or a
  dev server, and they kept the data folder busy. They now end with the server however it ends, and the start-up
  check of containers no longer runs inside the data folder.
- **A task cannot rewrite the rules it is checked against.** Agents read AGENTS.md, CLAUDE.md, the agent guides
  under `docs/agents`, the glossary and the ADRs from the task's own working copy, so a change that loosened
  AGENTS.md also loosened the rules its coder followed and its reviewer checked against. Every task agent now reads
  them as they are where the task branched from the base branch. It still sees its own edits to them as changes.
  When a task changes AGENTS.md or CLAUDE.md, Claude Code and Codex no longer read those files themselves for that
  task: DuckDock gives them the base version, and the task feed says so.
- **Permission checks stay fast as rules pile up.** Every call an agent made read every permission rule of every
  project and task, so checks got slower the longer DuckDock was used: with ten thousand rules elsewhere a check took
  about 24 ms instead of under half a millisecond. A check now reads only the rules of its own task, step, agent,
  project, person and the workspace, and takes the same time however many other rules there are.

## 0.1.8 — 2026-12-22

### New

- **Run a model on this computer.** Settings, Models has an "On this computer" block. It reads the machine's graphics
  card and memory, marks each catalog model as fitting, partly in memory (slower) or too big, lists the ones that fit
  first, and recommends the strongest one that stays fast, with the reason. One Set up installs a checked engine,
  downloads the model with pause, resume and cancel, and connects it as "This computer"; the first run offers the same.
- **A local model behaves like a model you can see.** "This computer" shows the model's load into memory, its window
  and an Unload button, and a model with no work for 15 minutes leaves memory by itself. Every connection on DuckDock's
  own runtime shows its window, tool calls and pictures with where each value came from, and you can set or reset
  each; a model nobody describes counts as 32K until you set it. "Own address" finds what answers at an address before
  you connect it.
- **Local models cost $0.** Runs on "This computer", on a local model server at an address on this machine, or on a
  connection you mark with the new "Runs on this computer" switch count nothing. Any other address on this machine
  keeps the reference price as an estimate until you mark it, so a paid service behind a local gateway still meets
  its budget.
- **Task agents follow the lead's model.** An agent with no account or model of its own runs on the lead agent's
  account and model while that works, so "Use it" on a model moves the whole team. The Agents and Models screens say
  "Same as the lead: <model>".
- **A model for each kind of work.** Settings, Models has one table: the lead agent, then search terms, doubt checks,
  writing help, daily digest, improvement review, memory review, lesson review, commit messages, pictures, research,
  compaction and code map lessons. Research starts on a small model and moves to the agent's own model once, with the
  reason in the task, when it reads the web, runs out of turns or ends without a report.
- **Pictures from the chat reach the task.** Screenshots you drop in the chat and point at go with the task the lead
  agent makes, in its description, and the task agent sees them on every runtime, made smaller to a useful size with
  the full-size file at hand. The task says "1 picture attached" and opens a picture large with zoom.
- **Plugins work the same on every runtime.** Plugin agents run as sub-agents, plugin hooks run with the plugin's
  folders in their environment, and `/plugin:skill args` fills in `$ARGUMENTS`, numbered and named arguments and the
  plugin root on DuckDock's own runtime as on the others. More manifest layouts are read, and skills in
  `.agents/skills` too; the plugin card says where each part works and offers "Install and build…" for a plugin that
  ships unbuilt.
- **A project map.** DuckDock keeps a map of the code on the base branch and updates it as work lands. Agents ask it
  by words, by area, about one declaration, for the path between two places, for what a change would reach and for
  what changed since a point; clients that connect from outside over MCP get the same map tools.
- **The map on Project review.** The code map says which commit it shows and has Rebuild, a search, focus on a group,
  a card for each area, file and declaration, and keys. "Changed" shows what moved since your last visit, "What
  depends on this" and "Path from here…" light up the answer, and a Tour walks the code area by area with the files to
  read first. A file can get a written lesson on request, with its cost shown before anything runs.
- **Diagrams from the map.** "Draw the areas", "Draw as a diagram" on an area and "Draw what it calls" on a
  declaration make knowledge diagram pages. They are built without a model and redrawn after every map update, and
  boxes you moved stay where you put them.
- **Tasks that touch the same code know of each other.** DuckDock records the files and declarations each task
  changes. When two tasks meet in the same files, the same declarations, or code where one uses the other, the lead
  agent and both tasks are told.
- **Queued work starts apart and says what it waits for.** With the new project setting `queue_overlaps` at `apart`,
  the default, tasks on the same files run one after another while the others take the free places; priority is
  never held back. A queued task says why it waits: a full project, a busy machine, memory, a step that runs alone, a
  task it needs, or a running task on the same files.
- **What landed reaches waiting work before you do.** The new "Bring in the base" step merges the target branch into
  the task and runs the check again before the person step, and a conflict goes back to the agent with the files and
  the tasks that changed them. The `keep_fresh` rule, on by default, brings a waiting task up to date when work lands
  on its files unless you have it open; only when the agents cannot reconcile does For me show "Couldn't reconcile".
- **Accept alike green tasks together.** When several tasks wait only for a plain acceptance (finished, checks that
  ran and passed, no risky paths), For me shows them as one row with Accept all and one Undo. Anything that needs a
  look keeps its own card.
- **Large queues re-plan calmly.** In a big epic only the tasks whose result may change the plan wake the lead agent,
  and it then changes only tasks that have not started and says what changed, or that the plan stands.
- **One heavy check at a time on this machine.** Check, command, bring-in-the-base and merge steps take a place on the
  whole machine, and "Checks at once on this machine" (`machine_checks`, 1 by default) limits them, so several tasks'
  test suites no longer stall the computer. A task that waits says "Waiting for a free place on this machine".
- **Finished task copies are cleaned up.** The working copy of a finished task is removed after `copy_days` days (one
  by default; 0 removes it at once), unless it holds uncommitted work. Settings, Project, Data shows how much disk the
  copies take, with Clean up.
- **A brief for every task.** A task carries four fields beside its description: why, what to hand back, where it may
  change things and how to check it. Agents read it first, pipeline steps can use it, and an empty brief asks for it
  in one quiet line.
- **The lead splits requests better.** Its answers come first and short, research becomes a task in the same turn,
  and work whose parts build on each other becomes an epic with a task per step. A change whose places are not known
  yet becomes a study and the change waiting for it, and a request that fits several projects gets one question
  naming them before anything is made.
- **Find anything from Ctrl/Cmd+K.** The palette works on every screen and finds tasks of every project, knowledge
  pages, screens, settings, pipelines, agents and conversations, with the closest match selected first.
- **A labelled sidebar.** It holds New, Search, For me, the screens and your conversations of every project, grouped
  by project, and folds into the rail with Ctrl/Cmd+\. G and a letter opens a screen.
- **Create a project from what you want to work on.** One form, in the New project dialog and in the first run: a
  name, what you want to work on, and optional context (a folder, a GitHub repository, files or a project file).
  Everything else takes its default.
- **Install in one line and start at login.** One command installs DuckDock on macOS, Linux and Windows from a checked
  download, and `duckdock update` updates the same way. Starting at login works on Windows too, and Settings, General
  has "Start DuckDock when I log in".
- **See what a task made.** Knowledge pages, diagrams and files a task made show as chips in the task, in For me and
  in the lead's reply, and open beside the chat. A new task the lead makes while you look opens beside the chat and
  fills in field by field.
- **The settings and the process file are one source.** Once `.duckdock/process.yaml` is in the project, every kept
  change of the process is written into it. A file changed outside DuckDock is never overwritten: the project settings
  say which side changed, with Take the file and Write the settings into it.
- **Pick the changes on a proposal card.** Each change has a checkbox, and "Do N of them" runs only the ones kept.
- **Open a task's working copy.** The task shows its copy by the branch name, with Open folder and a button that
  copies the path.

- **Turn your own skills off as a whole.** The skills of `~/.claude/skills`, `~/.agents/skills` and of plugins have a
  switch beside their group on the Skills page; while it is off none of them reaches an agent, also one added later.

### Changed

- **DuckDock needs Bun 1.5.0 or newer.** The installer, `duckdock doctor` and the build use Bun 1.5.0, and the
  installer upgrades an older Bun. Building from source needs it too. Bun 1.3 could neither send nor see a connection
  reset, which the sandbox proxy now needs.
- **Permission presets are Read only, Ask, Auto and Full access.** Each is a card that says in one line what agents
  may do without asking, with its rules under Customize. Auto is the new default: research opens public pages without
  a question while the private network stays closed, and every new project starts on it, a plain folder too. An agent
  can carry its own preset for every project.
- **A calmer task view.** The head has one menu, each property shows once, tabs say what they hold and past runs fold
  to one line. A task that waits for you reads as one sentence, such as "Ready to apply to main · 2 files · +9 −1",
  with Send back and Apply to main, and Overview starts with the result.
- **The agent form opens with what matters:** the name, When to call, the model and What it may do. The rest folds
  under Advanced on the same page.
- **Agents say what they do in plain words**, such as "Reading README.md" or "Running npm test", instead of tool ids.
- **Agents read the skill references when they need them.** The lead agent and task agents are pointed at the right
  reference of the built-in skills before they change the board, settings or limits, install packages or hand in
  work. The improvement review proposes a better "When to call" for an agent that keeps getting the wrong tasks.
- **The first screen loads at once.** Every list is asked once and shared by every screen, and the machine checks no
  longer run on each load.
- **Search-term and doubt-check model choices start over.** These settings moved into Settings, Models, Model for each
  kind of work, and a model or account chosen for search terms or doubt checks in 0.1.7 is not carried over: both
  start from their defaults. Choose them again there if you had set them (`service_terms_*` and `service_doubt_*`
  replace `knowledge_terms_model`, `knowledge_terms_connection`, `doubt_model` and `doubt_connection`).
- **The lead agent asks before it creates a project.** Making a project can link a folder of this machine, clone a
  repository or commit files, so the lead agent now asks you each time, as it does for importing one.
- **Auto doesn't stop work to ask about addresses.** Under Auto the shell reaches the public internet without a
  question (installing packages, downloading files), and each address is listed under Ran without asking. The private
  network stays closed: this machine, private ranges, link-local and cloud metadata addresses and the like are refused,
  by the address a name resolves to. Uploading files, copying to another machine, raw sockets and tokens or the
  environment going out now ask even inside the sandbox. Read only and Ask still ask about every address.

### Fixed

- **Packages install in the sandbox.** DuckDock's own commands (the preparation, the project check and command steps)
  now follow the project's permission mode like its agents, so under Auto `bun install` reaches the registry instead of
  retrying for ten minutes; under Ask and Read only the task waits on a question naming the address. Project files a
  tool looks up in the folders above a working copy, such as a stray `~/package.json`, are readable there, while
  `.npmrc`, `.netrc` and the other files with tokens stay closed. Each repository gets package caches that sandboxed
  runs may write, your own caches stay read-only, and a write the sandbox refused is named as such.
- **The sandbox proxy is reliable.** It tries every address a name resolves to, so `localhost` reaches a server that
  listens on IPv4 only, and every private address of the name is checked first. A download the server cuts off now
  fails for the program instead of looking whole, so a package manager retries rather than reporting a broken file.
- **Agents and the lead run the app.** A dev server an agent starts through DuckDock now runs and opens in its browser,
  the lead runs the project's commands itself instead of handing you `npm run dev`, and offers a dev-server command
  from the project's scripts when there is none. A start answers with the port the process really listens on, or with
  the exit code and last output of a command that ended, and every process DuckDock started stops with it.
- **Project commands in Settings follow what is saved.** Each saved command has Start or Stop with its address, and the
  form takes a change saved elsewhere at once; with unsaved edits it keeps them and offers "Take the new version" and
  "Save mine over it". The same holds for Files outside git. The prepare and check commands the lead offers follow the
  repository's package manager.
- **Questions settle faster and stay settled.** A task agent that asks now waits up to 90 seconds for the answer in the
  same turn instead of ending and restarting. "Allow always here" keeps a rule that matches the command asked, such as
  `npm -v *`, and `sed -n` that only prints lines counts as a read under Ask.
- **Discuss and Plan wait for you.** A described wish ("something like … would be nice") no longer makes a task: the
  words the lead quotes as your request go to a short check on a small model (the new Request check row in Settings,
  Models), and only words that ask for the change now let it through. Otherwise Discuss proposes and Plan drafts.
- **Starting an epic starts all of it.** Every step still in the backlog is queued, each waiting for the one before,
  and the lead says only what the answer shows.
- **Reports are read fairly.** A worker that ended with a message instead of a report is asked for the report once
  before the task says "Ended without a report", a run that stops to wait for you writes no report, and a summary no
  longer shows tool markup. Checks that ran as a started dev server, in the browser or before a wait now count.
- **Drafts of the lead agent read like a form for people.** Fields have names and values a person uses, with agents and
  tasks by their names, and a plan whose tasks wait for each other is one draft. A draft fills in field by field as it
  plays, fits a narrow panel, comes back after a reload, and the replay plays only for the answer you wait for.
- **The chat speaks in words.** Settings show their labels, tasks their titles, models their names (Haiku 5.5), and the
  running line reads "Preparing a draft" or "Reading a file". A confirmation names the action and the task, Allow is
  chosen first, and the chat follows the newest message.
- **The chat stays steady.** Deleting a conversation or a project while the lead answers no longer stops DuckDock, and
  the title DuckDock gives a new conversation no longer offers Undo. For me counts an open draft and lists tasks that
  wait for others under "Starts after other tasks".
- **Model checks find their checker.** The lead knows DuckDock checks models, gives a model-checking task the
  `model-check` skill, and tasks never search the disk for the checker. A task waiting for it shows Install, Settings,
  Models, Model check has it, and a model's badge says what stops its check, such as "Java is missing".
- **Statecharts read at a glance.** A chart opens fitted and readable, steps between the same two states are one arrow
  with their letters, a step sentence used on many arrows is written once under the chart, and a state shows only what
  differs from the start. The Run timeline says "answered" and "passed" instead of "next".
- **Adding a project later leads to a usable app.** After "Add a project later" a page says there is no project yet,
  with Add a project, Connect a model, Agents and Settings, which all work without a project.
- **Smaller interface fixes.** The decision bar explains what is missing under Details, the list view gives its room
  to the titles, the sidebar's screen hints stay inside the window, and a process that crashed on its own signal is no
  longer said to be killed from outside.
- **Docs: the built interface is served on `DUCKDOCK_PORT`**, and `bun run build` at the root builds it into `web/dist`.
- **Unfinished work is no longer shown as done.** A task whose agent reported unfinished work, or ended without a
  report, waits as "Not finished, your decision" or "Ended without a report", with the agent's reason and Send back
  first. A check the agent only claims never gets a tick: it reads "the agent says passed", and "not run" when nothing
  ran it. Names in the report DuckDock could not find are listed, and "Made in this task" lists only files that really
  changed.
- **One number of what waits for you.** For me, the header, the sidebar, State and the chat's waiting line count the
  same things, and empty sections and tiles are hidden.
- **A long check is no longer stopped as a repeat.** The repeat guard counts a call only when the same call gets the
  same result, so an agent waiting on a long check with many polls keeps going.
- **The lead agent can draw a pipeline graph.** It is told that every task begins at `$start`, and an edge to a step
  that does not exist is refused with the step ids instead of being dropped without a word.
- **Local models read cleanly.** Reasoning tags no longer appear in reports and answers, a model already on disk says
  "downloaded", and a step no longer waits for memory that grows with the size of the machine.
- **No stray `.claude/.cc-writes` in your project.** The empty file a sandboxed run left in the project folder is
  removed when the last such run ends, and the Code view no longer lists folders that hold no project files.
- **First run and For me are calmer.** Connecting a model in the introduction no longer raises an Undo notice over the
  form, the bell clears when you accept a task, titles in Finished recently and State get two lines, and Harness
  improvements hides a count of 0.
- **The command line says what went wrong.** It says whether DuckDock did not answer in time or nothing listens at the
  address. A bare `duckdock` before setup no longer sends a model request, and `duckdock setup` no longer says to start
  DuckDock when it already runs.
- **Lists stay fresh.** New proposals and problems show in For me without a reload, every list is asked again after a
  reconnect, a cancelled download leaves no row behind, and the chat follows the project on screen.
- **Undo names what you did.** Notices read "Moved to Shop API" or 'Created project "Shop"' instead of counting rows,
  Undo after a move brings the messages back too, and changes that only affect the screen make no undo step.
- **The chosen model reaches the run.** With the default runtime and account, the model chosen for an agent or the
  lead was dropped for the connection's first model. Agent names must be unique, and settings that cannot run are
  refused with a reason.
- **Pages are fetched at the address that was checked.** On DuckDock's own runtime a page name that answered public at
  the check and private at the fetch could reach this machine; the fetch now goes to the address checked.
- **Plugin manifests read as written.** Descriptions written as YAML blocks show their text, a skill is listed once,
  and Try opens the plugin's main skill.
- **The map and the chat behave.** Escape and `/` act on the code map only when it has focus, a failed diff no longer
  marks the map as seen, the lead names board columns as the board does, a stopped task says Continue everywhere, and
  the context meter always shows its percent.
- **Read-only commands that run a program now ask.** `sort --compress-program=sh`, `sort -o/tmp/x`, `git -p log`,
  `git -ccore.pager=sh log`, `git cat-file --filters`, `rg -z`, and a read with a setting such as
  `GIT_EXTERNAL_DIFF=sh git diff` passed as reads in a step without a sandbox and under the Ask and Read only presets.
  They now ask; plain settings such as `LANG=C` and wrappers such as `timeout 5 rg foo` still pass. `less` and `more`
  are no longer on the read-only list, since they can start a shell.
- **Auto closes the private network in every IPv6 spelling.** An IPv6 address that carries a private IPv4 address
  in the IPv4-compatible, NAT64 or 6to4 form, or one in the old site-local range, counted as public. These are now
  refused like the IPv4 address inside them.
- **Research that moved to the agent's model stays there after a restart.** DuckDock kept that choice only in memory, so
  after a restart the task went back to the small model. It now reads the choice from the task's history. When the
  small model cannot be checked, the task's history says why the research ran on the agent's own model.
- **A conversation moved during an answer can be undone.** A move asked while the lead agent was answering ran after
  the answer outside the person's changes, so Undo did not know it, and its note said "Moved" before it happened. It now
  runs as the person's own change when the answer ends, and if it can no longer run, the conversation says why.
- **A conflict found while bringing in the base names its files.** When the merge itself failed after the preview saw
  no conflict, the task was told of a conflict in no file and blamed every task that had landed since it started. It
  now names the files and only the tasks that changed them.
- **A plugin or marketplace name can no longer reach outside its folder.** A marketplace named `..` removed every
  installed plugin, a plugin with the version `..` removed the others of its marketplace, and a skill name could write
  outside the run's folder. Such a name is now refused before anything is touched.
- **Proposals of one kind no longer replace each other.** In Discuss, two changes of the same command with no title of
  their own, such as making task A and then task B autonomous, kept only the last one on the proposal card. Each
  change now stays; the same change proposed again still replaces itself.
- **Stopping a local engine that died at start no longer hangs.** An engine killed the moment it was launched left
  DuckDock waiting for it to exit, so stopping or starting the engine again hung. It now ends as Failed at once, and a
  crash in that moment goes to the restart like any other.
- **A plugin skill with an unusual argument name no longer breaks the run.** On DuckDock's own runtime, an argument
  named with a character such as `(` stopped the task with an error and left its tool servers running. When a plugin
  hook stops the prompt, the session's end hook now runs too.
- **Pages cannot reach the private network through a public-looking name.** Under Auto, a page whose name resolves
  into the private network or to this machine (`10.0.0.5.nip.io`, `admin.localhost`) was opened, including by
  Claude Code's own WebFetch. The address a page name resolves to is now judged like a host: Auto refuses it, Ask
  asks about the address.
- **A read-only step without a system sandbox asks before reading outside the project.** A command that reached
  outside through `$HOME`, a brace list, a variable or a bare `cd` ran without a question. Such a command now asks,
  and the permission rules and the dangerous-command list apply to every read-only command, inside the project too.
- **Tasks run on Windows.** On a machine without a system sandbox, a task that changes files was blocked with "it needs
  DuckDock to keep the step in the system sandbox". Agents there now work by the rules of their mode with no question
  first, and the project's Isolation setting says it is not available on this system.
- **Small local models read files again.** DuckDock's own Read refused `offset: 0`, which small models send for "from
  the start"; a Researcher on `qwen3:1.7b` then concluded the file did not exist. 0 now means the first line, as in
  Claude Code.
- **A local model no longer stalls DuckDock on background work.** Search terms and the other background roles
  asked through Claude Code had no limit on the answer, so a small Ollama model could write for half an hour and hold
  Ollama while your tasks waited. The answer is now capped as it is for a direct request.
- **Default runs on the model it names.** With no model chosen for a Claude sign-in, the lead agent and the task agents
  run on the model the menu shows under Default. Before, Claude Code could start on another one, such as Fable 5.2,
  while the menu said Opus 5.5.
- **What you type is saved when you act at once.** A task description typed and sent straight away with Start or
  To backlog was saved empty, and the same could happen to an agent's rules and to edits in a task or a knowledge page.
  The text is now saved the moment you press a button or leave the editor.
- **A finished task's copy is never removed by mistake.** The daily clean-up of finished copies could remove the copy of
  a task reopened while it ran, and took a copy whose state git could not read for one without changes. It now
  checks the task again just before removing, and keeps a copy git cannot read.
- **Local models download whole, and one job at a time.** A model or engine file that took longer than 20 seconds to
  arrive failed or kept restarting. A download, a one-go setup and an engine install of the same files no longer run
  together; the second says which job holds them. A crashed engine no longer comes back as a second copy after you
  restart it, and one killed while starting is reported at once.
- **Files DuckDock places in a repository stay where they belong.** The files of a new project and the files carried
  into a task's copy are checked more strictly, and DuckDock's own commits of them run nothing the repository sets.

## 0.1.7 — 2026-12-18

### New

- **Several repositories from one chat.** The lead agent works in any project by name: it reads every project's
  repository, creates tasks where they belong and shows which project each action touched. In Discuss, a change in
  another project always comes as a proposal. An epic can hold tasks of several projects and shows whole on the
  State screen, with its goal and catch-up covering all of them. For me and State have an "All projects" view, and a
  task of another project opens beside you without switching the window.
- **Undo, redo and a trash.** Ctrl/Cmd+Z outside a text field undoes your last change and Shift+Ctrl/Cmd+Z redoes it;
  a notice after each change has Undo. If someone changed the same field since, nothing is overwritten and the notice
  says who and when. Deleted things go to Settings → Trash for 30 days. The lead agent can undo too, within your rights.
- **Knowledge reads more formats:** Excel and CSV sheets as tables, PowerPoint slides with notes, HTML pages,
  screenshots and pictures, scanned PDFs, and pictures inside PDF, Word and slides. Pictures are read once by the model
  you choose for it, with the price shown first above a cap. Each document shows how it was read.
- **A new first run:** a welcome with examples of what DuckDock does, then a model and a project found on this machine
  in one click each, then a first task picked from your repository.

### Changed

- Knowledge: documents are a list on the Knowledge screen with a side panel for each; search settings moved to
  Settings → Knowledge. Search terms are written in English plus the section's own language.
- A calmer chat column: one row for what waits and the goal, full-width answers, one "Activity" item under the input.
- Narrow windows: the board list gives titles the room, For me cards start folded with actions on their own line,
  pipeline templates take one line each, and the active tab's title is never cut.

### Fixed

- A test run from the repository root can no longer write into the live data folder.
- A program started while the server is stopping is stopped too before the server exits.

## 0.1.6 — 2026-12-17

### New

- **The lead agent works toward a goal.** "Finish the release epic by 23:30, at most $5": the lead starts the tasks
  the goal covers, wakes when one is done, stuck or waits for you, and posts one report at the end. The goal shows
  under the chat header and on the State screen, with Stop.
- **Catch up on a task** from its header, `/catchup` or one sentence. The lead checks whether the work is still
  needed against the fresh base, open pull requests and other tasks. If not, it closes the pull request with a
  reason and archives the task; if so, it refreshes the branch and puts four lines on top of the Overview: what it
  is, where it is, what's left and one next step.
- **Snooze** For me items and notices for two hours, until tomorrow or until a time; they come back by themselves.
- **A context panel** beside the main chat and each task: environment, instructions, memory, connections, and
  everything the conversation or task produced.
- **Live references in chat:** `#123`, commits and task ids show as chips with their state and checks. The work
  between two replies folds into "Worked 49s ›".
- **38 slash commands** in four groups, and a palette on Ctrl/Cmd+K over every command and skill. The terminal chat
  uses the same list. Shift+Tab switches Discuss, Plan and Do; `?` lists the keys.
- **Evals: check whether a change made the work better.** Save a finished task as an example that checks itself;
  run before and after on any connection with the price shown first and a budget cap; the verdict comes in words
  with its interval ("Not clear yet" on a handful of examples). Path checks count what the agents did, and a stored
  run can be re-graded for free. "Check" on an improvement proposal does all of this in one click.
- **Process layers.** A repository holds a base process for everyone; maintainers keep their own layer on top
  (merge, refresh, release). Export writes only the base. Contributors without write access open pull requests
  from their fork.
- **Gated pull requests:** a Refresh step brings the branch up to the base and waits for CI, and a gate merges only
  when CI is green on a head that contains the current base. Integrator and Release agents with narrow rights,
  and "Work with PRs" and "Release" pipeline templates.
- **Web search** in isolated projects asks you instead of being refused, and DuckDock's own runtime can search
  through the provider. Questions that need the web go to a research task with sources.
- **The first run is two screens** — a model DuckDock finds on this machine, then a recent repository — and ends
  in the chat with first suggestions. Short hints appear once, where they help.
- Attach any text file, PDF or Word document in the chat. "Relied on" under a lead answer links the knowledge pages
  it read. "Fix" on a failed check sends it back to the task agent. Finished tasks say where their result is.
- The terminal chat shows live tasks, the mode and running agents around the prompt, the lead's cards, task
  threads, and works with the mouse.

### Changed

- DuckDock is in English only. The lead agent still answers in the language you write in.
- In Discuss and Plan, what you ask for in so many words is done at once; only the lead's own ideas come as cards.
- The permission card has three buttons and keys.
- For me shows only what waits for you, and points at work waiting in other projects.

### Fixed

- Stopping a task closes everything its run owns, including a waiting pull request watch and called tasks.
- Autonomy waits for the rules, so a risk hold keeps an autonomous task.
- Commands refuse fields they don't have instead of dropping them silently.
- A task agent's browser can open the app it starts, and its screenshots show in the task.
- Re-importing an unchanged process plans nothing.
- When the server isn't running, the page says so instead of showing a sign-in error.

## 0.1.5 — 2026-12-17

### New

- The chat has three modes: Discuss, Plan and Do. A new conversation starts in Discuss, where the lead agent
  only proposes: each change comes as a card with a Do it button that runs it once.
- Each person has their own conversations with the lead agent; a conversation can be shared with the project.
  The lead agent acts with the rights of the person it talks to.
- Tasks the lead agent creates wait in the backlog until someone asks to start them or moves them.
- Several changes the lead agent makes in one answer show as one card, such as "Created 4 tasks", with the list.
- "Waiting for you: N" under the chat header opens For me, and the header shows
  "running N · waiting for you M · stuck K" across all projects.
- Each project has a State view: what exists (plan, areas, decisions, diagrams), epics with their progress,
  what each agent is doing now, what waits for a person and what changed in the last 7 days.
- A task opens on its Overview: what is happening now, its route as a small diagram with the current step,
  the exact brief the lead agent sent, and where to look (report, changes, diagrams, screenshots, run).
- A task's Chat tab is one thread: your messages, the lead agent's replies, each step's brief and what its agents
  ask or report. Whatever waits for you on the task can be answered there.
- Pick several tasks on the board or the table and move, stop, start or archive them at once; a task row has
  the same moves in its menu. "Stop and discuss" stops work without losing it and opens the task's thread.
- An epic moves with its tasks and shows how many are done.
- A person step can name who decides it: anyone, a role or one person. Route lines name them.
- A task or an epic can run autonomously: the pipeline passes person steps on its own and calls a person only when
  a check fails, an agent asks or there is no way forward. Board cards mark such tasks.
- Diagrams open full screen with zoom and pan. Agents are told when to draw a diagram and to update an existing
  one; a task's change to a project diagram comes as a proposal to accept.
- Task agents get the built-in duckdock-worker skill and a task_context tool with the task's brief, route, epic,
  work already done, diagrams and who decides. The lead agent suggests fitting skills when it drafts an agent.
- The first run shows each step beside a live preview, can import the process file from the repository, walks
  through the project's pipeline with a short tour, and ends with checks and one button to open the project.
  The pipeline editor's menu has the same tour.

- Lines saying a task was accepted, applied or returned go into the task's thread, so the main chat stays calm.

### Changed

- Moving a running task, or restarting it at another step, needs the same right as stopping it.
- Memory review of a conversation runs in every chat mode, with the rights of the conversation's owner.

- Moving many tasks at once is about 30 times cheaper, the list of conversations opens in milliseconds, and the
  State screen asks only for what it shows.

### Fixed

- "Do it" on a proposal works only for people who can see its conversation, and what was decided reaches the
  conversation it belongs to.
- A draft saved in a shared conversation uses the rights of the person who saves it.
- Turning on autonomy for a task that already waits for a person moves it on at once.
- The For me badge, the line across projects and the State screen count waiting and stuck tasks the same way.
- Stopping a run always says the run is over; voice reads only the open conversation.

- A plugin no longer loses its commands for a moment while it reloads.
- Row ids are long enough to stay unique.

## 0.1.4 — 2026-12-16

### New

- The app looks for a new version every hour while it runs. When one is out, the sidebar and Settings show
  "DuckDock X.Y.Z is available": on macOS with Download (and the `xattr` line while builds are unsigned), on
  Windows and Linux with Restart to update. A check that fails says "Couldn't check for updates".
- Each change the lead agent makes shows in the chat as a short card, such as "Created a task "…"", with
  an Open button.
- Pull requests of a project with no GitHub remote show what is missing, step by step: the remote to add (with
  the command), and the access DuckDock needs, through the DuckDock GitHub app or a signed-in `gh`.

### Fixed

- Until someone picks a language, DuckDock follows the browser's language, on the sign-in screen and in the app.
- When the data folder was written by a newer DuckDock, the app says so in one sentence, with a button that opens
  the releases page. The server's log is under "Show details" instead of a long stack in the message.
- A connection's budget stops a task run that uses it up while it works, at the run's next tool call, with the
  same "Budget for … is used up" reason as a run refused at its start.
- A check that a worker's report lists but no tool call ran is shown on the report and in the feed, and a review
  step after it is told to check those points itself. The worker is not stopped.
- On Windows every stop ends the whole process tree, so no program a task started is left running.
- The lead agent's pointer ring lands on its target while a dialog scrolls, the missed-changes note no longer
  covers the chat, and an action card shows its whole title.

### Security

- Registry tokens in `.bunfig.toml` and in Yarn 1's `.yarnrc` are hidden from sandboxed runs, like the other
  package manager credentials.

## 0.1.3 — 2026-12-15

### Fixed

- A conversation with the lead agent keeps working after the model account changes. When the lead now runs on
  another connection, or Claude Code no longer finds the conversation's session, the lead agent continues in a
  new session with a summary of the chat so far and its latest turns, and says so in one line. Before, every
  message failed and Retry failed the same way.
- A failed answer of the lead agent says what went wrong in plain words with Claude Code's own message under
  it, instead of the words of a connection test and a bare `error_during_execution`.

## 0.1.2 — 2026-12-15

### New

- When you follow the lead agent, a task it creates is shown being filled into the new-task form, and a
  change or a message it writes into a task is typed into the task panel, then saved. Everything is already
  saved; "Skip the replay" ends the show.
- A knowledge page the lead agent writes opens beside the chat with its title and text typed in. A page an
  agent wrote now offers Accept and "Return with a remark", on the page and in For me; the remark goes to the
  lead agent in the chat.
- What the lead agent does while you are busy in the panel, or with following off, is no longer lost. A notice
  says what it did, and "Watch" replays the changes in order whenever you like.

### Fixed

- Filter and display changes on a saved view no longer overwrite it. They show as "Changed", with Save to
  keep them and Reset to bring back the saved view. "All tasks" keeps your changes as before.
- The Display menu is in list view as well as on the board, groups the list the same way, and marks the
  current choice.
- Clicking a view tab no longer leaves a focus ring on it. The ring shows only when you move by keyboard.
- A done task card no longer shows "acceptance 0/5" when nobody marked the criteria. It shows what the
  agent reported, or nothing.
- On Windows the desktop app opens its window again. In 0.1.1 the server crashed on the window's
  sign-in (a Bun bug in `node:net` `BlockList` on Windows), and the app stayed running with no window.
- A desktop start that fails for any reason shows *DuckDock did not start* with the reason and the
  server's last lines, instead of leaving the app running without a window. What the server writes to
  its error output, a crash report included, goes to `logs/desktop.log`.
- When Windows reserves the port the desktop app kept (Hyper-V and WinNAT port ranges), the server takes a
  free port, as it already did for a port another program holds.
- The tray icon on Windows and Linux is the coloured DuckDock icon instead of a black shape. macOS keeps
  its menu bar template image.

## 0.1.1 — 2026-12-15

The second version. Tasks now go to agents first, and pipelines come in when a task needs more steps.
DuckDock can be reached from more places: editors, scripts, webhooks and the terminal. It also shows what
work costs and how it ended. Every runtime is sandboxed more tightly.

### Before you update

Most of these changes come from security fixes. Each one asks something of you once:

- **Sign in again once.** DuckDock now keeps every credential only as a hash. Signed-in browsers,
  sessions, invite links and access keys made by an earlier version stop working after the update.
  Open DuckDock with the new **Open DuckDock** button, the desktop app or `duckdock dashboard`, and send
  new invites. Each browser now gets a credential of its own and never holds the key of this machine.
- **Claude Code agents can no longer reach local ports.** Claude Code's sandbox can't open a single port
  of this machine without opening all of them, DuckDock's own included. So a Claude Code run gets no local
  ports, whatever the project's host list says. If agents need a local service, such as a database on
  `localhost:5432`, run them on DuckDock's own runtime or on Codex. Both open this machine port by port.
- **Unix sockets are closed unless you list them.** A sandboxed run can no longer connect to sockets
  such as Docker's, ssh-agent's or gpg-agent's. To give one to agents, list its path in *Settings →
  General → Execution places* (the `sandbox_sockets` setting).
- **The old daily token caps of connections are not carried over.** A connection now has one budget, in
  dollars for an API key and in tokens for a subscription, by day, by month or once. Set it again in
  *Settings → Models*.
- **Claude Code 2.1.327 or newer is required.** DuckDock now passes Claude Code its settings and
  sandbox privately instead of on the command line. The desktop app and a fresh install already ship a
  new enough Claude Code. A server run from a checkout needs `duckdock update` or `bun install`. With an
  older Claude Code, runs are refused with the version they need.

### New

**Agents and tasks**

- **Agents first.** A new project starts with three agents: Coder changes code, Reviewer checks a
  change, Researcher answers a question. A task goes to one of them, and the task says why. A pipeline
  is used only when you choose one, and the route always fits the result a task must produce.
- **Ducks that run side by side.** A pipeline can fork into branches that run at the same time and meet
  at a join. It ships with templates: three reviewers, a council of models that answer blind and vote,
  code → pull request → watch, a decision and a spike.
- **Run a task's agents in a Docker container.** Add a container under *Settings → General → Execution
  places* with its image, network, CPUs and memory, and choose it for a project, an agent or a step.
  The task's working copy is mounted inside, and diffs, checks and merges work as before.
- **Evidence and decisions.** Every check of a task (the review, the project check, the criteria, a
  person) is recorded against the exact code it looked at. A decision can wait on that evidence, and
  every accept, return and undo goes into a decision log.
- **Rules on any task event.** A rule can act when a task is created, moves, finishes a step, gets
  evidence or a decision, or when a pull request changes. Shipped rule sets are starting points you can
  copy and change.
- **Review findings stay settled.** A finding is open, fixed or declined. The next review round sees
  how the last one ended, so a settled finding does not come back.
- **A score for every finished task.** DuckDock reads how each task ended from what it already
  recorded: accepted the first time, after returns, returned, failed or undone. The Week view and each
  agent's page add these up by agent, pipeline and model. Rules can read the score too.
- **Tasks that fail the same way are one problem.** When a key expires or a proxy goes down, the tasks
  wait without spending their tries, and *For me* shows one card. A task that stops the same way again
  is marked **Same again**.
- **A limit for the whole machine.** DuckDock starts no more agents than the machine can hold, and
  waits when memory runs low. Projects share the places by task importance and waiting time.

**Where you reach DuckDock**

- **Chat with the lead agent in a terminal.** `duckdock` with no command opens the project's
  conversation in the terminal, with steps, questions, drafts and the queue. It works against a remote
  DuckDock too.
- **One agent in your own folder.** `duckdock here` works with one agent in the current folder, turn by
  turn, with approvals and diffs. `/undo` lists what the agent's last turn changed and, after you say yes,
  puts those files back as they were and removes the files it added. Your own edits from before the turn
  stay, and the agent is told which files were put back.
- **Editors over ACP.** `duckdock acp` speaks the Agent Client Protocol, so an editor such as Zed can
  use a DuckDock agent in a folder. Answers and tool calls stream in, and each approval is asked in the
  editor.
- **An OpenAI-compatible API.** `POST /v1/chat/completions` and `GET /v1/models` let an editor or a
  script talk to a project's lead agent or start an agent as a task, with the rights of the person whose
  API token it uses. Tokens are made and revoked in *Settings › Accounts › API tokens*.
- **Signed inbound webhooks.** A project can start tasks from events its services push, such as a
  GitHub issue. Each webhook has its own address and secret, accepts GitHub's signature or DuckDock's
  timed one, and refuses replays. *Settings › Automation › Webhooks* manages them and shows recent
  deliveries.
- **A project's process as files.** `duckdock process export`, or *Project settings › Data*, writes the
  project's settings, pipelines, rules, permissions and agents to `.duckdock/` in its repository, so they
  can be reviewed in a pull request. Importing them back always shows the plan first, and nothing is
  applied by itself. `duckdock process check` checks the files in CI. The format is an open
  specification under `spec/process/`.
- **Open DuckDock in one click.** The sign-in screen of a local DuckDock has one button that opens it in
  your default browser. *Settings › People* lists the browsers signed in on this machine and signs any
  of them out.

**Spend**

- **Spend and a budget on each connection.** A connection with an API key shows what was spent through
  DuckDock today, this month and in total, with a budget bar when it has a budget. With an optional OpenAI Admin
  key, it also shows what the whole organization spent this month, including spend made outside
  DuckDock. The Admin key is stored sealed, never leaves the server and is never used for model calls.
  Background work (the connection check, writing help, search terms) counts as well.
- **Spending limits hold during a run.** A run that crosses the task, daily or new weekly limit stops at
  its next tool call and waits for you with the reason. Sub-agents count, and each run is weighed by
  the price of the model it ran on, so a cheap model counts for less.
- **What a run did, in numbers.** The task feed shows how long each tool call took. A task's spending
  lists every run with its model, tokens, tool failures and sub-agents.

**The lead agent and the chat**

- **The lead agent works with any model connection.** It runs on Claude Code, on DuckDock's own runtime
  or on Codex, so the chat works with only an OpenAI key or a local server.
- **Drafts you can follow.** When the lead agent wants to change an agent, a skill, a pipeline or a
  setting, it fills in the real form in front of you, and nothing is saved until you say yes.
- **Each turn, step by step.** The chat shows each tool step with ✓ or ✗, its time and its output, in
  the order the agent worked.
- **Messages survive a restart.** A turn cut by a restart is shown with **Run again** and
  **Don't run**, and nothing repeats by itself.
- **The lead agent knows DuckDock itself.** It reads a built-in guide made from this documentation
  before it proposes a pipeline, a rule or a permission.
- **Faster conversation search.** Titles match as you type, and messages are searched right after.

**Knowledge**

- **Agents search the whole project.** Knowledge search covers the project's pages, the documents of
  the repository (PDF and Word included), past tasks and earlier conversations. Every finding says
  whether it is a confirmed rule, a note or history.
- **Knowledge comes when it is needed.** A task starts with pointers to the related sections, and an
  agent that opens a file gets the notes that name it.
- **Search by meaning through any OpenAI-compatible connection**, such as Ollama, LM Studio or a cloud
  service. A cloud connection is marked, because the text goes there.

**Desktop app**

- **The app updates itself.** It checks the newest release after start and once a day. *Settings →
  General → Updates* has **Check for updates**, **Check automatically** and **Get preview versions** for
  daily builds of `main`.

### Changed

- **Permissions are rules you can see.** What agents do without asking, what they ask about and what
  they never do are rules with a scope: a task, a project, you or everyone. Every question says **why
  DuckDock asked** and links to the rule. An answer can become a rule for the task, the project or you.
- **The lead agent asks before widening access**: changing DuckDock's settings, sending to a chat
  service, importing a project, or turning on plugins and tool servers. It is asked every time, in every
  mode.
- **One word for each state**: Backlog, Queued, In progress, Needs you, Stopped, Done. Every move is in
  the task history, with who made it and why.
- **A work step names its agent or takes the task's agent.** The pipeline says who works each step.
- **The agent form starts from the connection.** Pick a connection and DuckDock picks the runtime that
  serves it. An OpenAI key runs on DuckDock's own runtime unless you choose Codex.
- **Agents run on the model you connected.** DuckDock no longer adds a Claude Code connection by
  itself. The built-in Coder, Reviewer and Researcher, new agents and the lead agent follow their
  connection: with none chosen they use the first working one, which on a new install is the model
  you connected in the first run. A signed-in Claude Code is offered first there, and is used only if
  you connect it.
- **Review comments on removed lines point to `git diff`.** A line comment on a line the change removed
  now tells the agent that `git diff` shows it, so the agent can find it.
- **The CI step waits only for required checks**, on the exact commit of the task. A flaky optional
  check no longer fails the task.
- **Pull requests are followed.** DuckDock reads each GitHub pull request's reviews, comments and
  checks once a minute, and a pipeline can watch one until it is merged.
- **Chat notifications are delivered at least once** and logged, so a question is not lost when the
  chat service is briefly down.
- **Settings** open as a home of sections, and the pages of agents, skills and connections follow the
  same calm layout. Background work can use its own service models.
- **The board.** Empty columns fold, tasks waiting for you come first, a card shows its pull request's
  size, and a task shows the agent's latest summary at the top. Empty Pipelines and Board pages open
  on how to start.
- **A stored setting that fails its check is kept and reported** in Settings, and DuckDock uses the
  default until you fix it.
- **DuckDock's own runtime grows up.** It works with any server with the chat completions API, knows
  each model's window, retries dropped calls, and stops a looping run. Near a full window it first sets
  aside old tool outputs in files, and summarises only when that is not enough. Rarely used tools are
  loaded only when needed.
- **Fewer tokens per run.** Runs of a project share one prompt prefix, every role has one tool list, and
  the prompt cache is kept longer only while a person is awaited.
- **Agents see their real limits** (time, turns and budget), report a broken task or environment
  without stopping, and hand work to a sub-agent only when it pays off.
- **Agent commands never stop at a pager**: `PAGER`, `GIT_PAGER` and the others are turned off for
  agents.
- **The server picks a free port** when asked, and says which one it got.

### Fixed

- A task that waits for a person before any agent ran opens with no error.
- The first click on a step in the pipeline editor opens its panel.
- A `duckdock here` session can commit in your own folder.
- A used-up budget is shown as a used-up budget, with a link to raise it, not as a broken connection.
- A run stopped by a spend limit shows only the reason, not a second tool error.
- Tool lines in the task feed show paths inside the copy correctly on macOS.
- The setup screens show every working model and the steps truly left.
- The address hint of a model server says which API format it expects and whether `/v1` belongs.
- Token numbers agree: a task, its summary, its runs, the board and Today count new input and output
  with cache reads apart, and the figure weighted by price, used by limits, budgets and spending, is
  labelled "weighted".
- The Linux sandbox starts however many folders the home folder holds, and the sandbox starts much
  faster on macOS and Linux.
- Working copies of one repository are made in turn, so parallel branches no longer break each other.
- A task waiting for a free slot no longer keeps the dispatcher busy, and a changed slot limit takes
  effect at once.
- A database upgrade that rebuilds a table keeps the rows that point to it.
- A session keeps its tools across runs, so the model's earlier thinking stays valid, also through
  compaction.
- A work folder inside a hidden place stays writable.
- The desktop window has a title strip on every system, and the composer buttons share one shape.
- A folded board column no longer opens under the pointer and shifts the columns around it. Click it, or
  press Enter, to open it; a dragged card highlights it in place, and width changes animate.

### Security

- **Browsers get their own credential.** Signing in gives a browser a credential of its own, kept on the
  server only as a hash and ended by signing out. The cookie is Secure behind https. Only loopback
  addresses and listed names count as this machine, and the one-time sign-in link never appears on a
  command line.
- **Claude Code runs get no local ports**, and **sandboxed runs reach no unix socket** unless listed
  (see *Before you update*).
- **Claude Code's settings and sandbox stay off the command line**, where other users of the machine
  could read them.
- **Files DuckDock serves back are sandboxed.** A page or a drawing an agent attached can no longer run
  as DuckDock, and no other site can show DuckDock in a frame.
- **Safety checks fail closed.** A broken plugin check or guard hook refuses the call. A step that may
  only read is write-protected by the sandbox even with isolation off.
- **A harder command guard.** It reads commands as the shell would, so `sudo`, wiping the home folder,
  or running downloaded code is refused however it is spelled. It also refuses disk erase, power off,
  keychain reads and writes into DuckDock's data folder.
- **Secrets stay out of agents.** The server's keys are kept out of every agent's environment, and the
  home folder is closed to sandboxed agents except what a run needs.
- **The lead agent cannot start processes** in a task's working copy. It hands that work to task
  agents, whose runs are checked.
- **Codex runs under DuckDock's guard**, limits and sandbox like the other runtimes.
- **Each run has its own temporary folder**, and the shared temporary folder of this machine is closed to
  sandboxed runs. One project's agent can no longer read what another run left there. Cargo's credentials
  file is closed too.
- **The data folder is kept to its owner.** DuckDock makes its data folder readable only by you, and the
  database, its backups and the other files in it too. A folder an earlier version left open is closed at
  the next start.
- **Package registry tokens in Node version managers are closed.** npm, pnpm and yarn credentials that a
  kept tool folder would show (`etc/npmrc` and npm's own `npmrc` in each Node of nvm, fnm, Volta, asdf and
  mise and in the Homebrew prefixes, and `.npmrc`, `npmrc`, `.yarnrc.yml` and `auth.json` at the top of every
  tool folder) are hidden from sandboxed runs, like the cargo token. The rest of those folders stays readable.
- **The desktop app opens only web links outside its window.** A link of any other kind, such as a file or
  a program's own address, is not handed to the system.

### Known limits

- **Claude Code shares one temporary folder between runs.** Claude Code's own Bash sandbox keeps its
  temporary files in `/tmp/claude-<uid>`, one folder for all its runs. This is a limit of Claude Code's
  sandbox. DuckDock's own runtime and Codex give each run its own temporary folder.
- **Claude Code runs get no local ports.** This is the trade-off described under *Before you update*: a
  project whose agents need a local service should run them on DuckDock's own runtime or on Codex.
- **On macOS, make temporary files with `mktemp -p "$TMPDIR"` inside the sandbox.** macOS `mktemp` with
  no template, and with `-t`, ignores `$TMPDIR` and writes to the user's shared temporary folder, which a
  run cannot write to, as in Claude Code's sandbox. `mktemp -p "$TMPDIR"`, `mktemp -d -p "$TMPDIR"` and
  `mktemp "$TMPDIR/name.XXXXXX"` work. Sandboxed agents are told this when they start.

## 0.1.0 — 2026-12-13

DuckDock is an experimental harness for AI coding agents, built on a different approach. Instead of
sitting in a chat session with an agent, you hand it a task. Each task gets its own copy of your code
and goes through a route of steps you set up: the agent writes the code, your project's checks run,
another agent reviews, and you decide. Nothing reaches your code until you accept it.

This is the first public version. Expect rough edges and changes between versions.

### What's in it

- **A task board.** Every task runs in its own git worktree and branch. For each task you see what the
  agent did, the diff, the checks, the cost and a report.
- **Pipelines of ducks.** The steps a task goes through: work, the project check, review by an agent, a
  person's decision, merge, pull request, CI checks and more. Your first project comes with one
  pipeline, "Regular task". You can draw your own on the canvas or ask the lead agent to build one.
- **A lead agent in the chat.** It reads your project, creates tasks, chooses a pipeline and reports
  back. It can't write files or run commands itself.
- **Project knowledge.** Pages that agents read before a task and search while they work. When a task
  teaches something new, it comes back to you as a proposal to accept.
- **Skills** that agents load when they fit, with lessons written back into them after a task. Every
  change is kept in a journal and can be rolled back.
- **Schedules, plugins and connections:** schedules that start tasks on their own, connections to
  GitHub, GitLab, trackers and chats, and tool servers over MCP.
- **Notifications, a daily digest and a weekly review.** Choose what reaches you and where (the bell,
  a desktop notification or a chat), set quiet hours, get a summary of the day, and see how the week
  went: what was done, what got stuck, returns and their reasons, and tokens by role.
- **Your own code host access.** Give DuckDock access to the repositories you choose on GitHub's own
  page (the DuckDock AI app), or connect GitLab with a code. Each person on a team connects their own
  account, and tasks push and open pull requests as their author.
- **A canvas like a workflow editor.** Group steps, pin a step's output, and try a pipeline on a sample
  task before it runs for real.
- **The harness improves itself.** It collects signals from its own runs and proposes changes with
  evidence, which you accept or drop.
- **Safety.** Task agents run their shell in an operating-system sandbox. They write only to their own
  copy and reach only the addresses the project allows. Reviewing steps can't write, and merging is up
  to you.

### Install

Download the file for your system from the assets below. The builds are not signed with a paid
certificate yet, so the system asks for confirmation the first time you open DuckDock.

**macOS (Apple Silicon)**: `DuckDock-macOS-arm64.dmg`

1. Open the `.dmg` and drag DuckDock into Applications.
2. Open DuckDock. macOS says it can't check the app for malicious software. Press **Done**.
3. Open **System Settings → Privacy & Security**, scroll down to the note about DuckDock and press
   **Open Anyway**. Confirm with your password or Touch ID.
4. From then on DuckDock opens normally.

There is no build for Intel Macs in this version.

**Windows**: `DuckDock-Windows-Setup.exe`

1. Run the installer.
2. If SmartScreen says "Windows protected your PC", press **More info**, then **Run anyway**.
3. DuckDock installs for your user and starts.

**Linux**: `DuckDock-Linux.AppImage`

1. Make the file executable: `chmod +x DuckDock-Linux.AppImage`
2. Run it: `./DuckDock-Linux.AppImage`

On Ubuntu 22.04 and later, AppImages need FUSE 2: `sudo apt install libfuse2` (on 24.04 the package is
called `libfuse2t64`).

**Command line (macOS and Linux)**: to run DuckDock as a server instead of the desktop app, use
`install.sh` and then `duckdock setup`. The steps are in the README.

### Connect a model

DuckDock doesn't include a model. Agents use the one you connect. On first start, the introduction
shows what it found on your machine and checks the connection with one short request. You can
connect:

- **Claude Code** or **Codex**, if it's already signed in on this machine
- an **API key** from Anthropic or OpenAI
- **OpenRouter**
- a local model server: **Ollama** or **LM Studio**
- your own server with an Anthropic-compatible API

Next, add a project: a folder on your machine, one of your GitHub repositories, or any git address.

### Known limits

- **Unsigned builds.** Each system asks for confirmation the first time, as described above.
- **No automatic updates yet.** The app reports updates as not configured. To update, download the
  next version from the releases page.
- **macOS:** Apple Silicon only.
- **GitLab** gives access to every project you can reach; to limit it to chosen projects, use a
  project access token.
- **Your data is local.** DuckDock keeps it on your machine. There is no cloud version yet.
