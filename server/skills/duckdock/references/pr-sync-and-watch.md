# Pull requests, CI checks, watching a pull request, code hosts

## A pipeline through a pull request and CI

This guide builds a pipeline where the task's branch becomes a pull request, the checks of your hosting run
on it, and a person decides after they pass.

A project has no pipeline by default: a task goes to one agent, and a Coder task ends with your decision and a
local merge. Build this pipeline when you want the pull request and CI on the way.

A pipeline through a pull request and CI checks:
- Build (`work`), by agent
- Project check (`check`), by DuckDock
- Pull request (`pull`), by DuckDock
- CI checks (`checks`), by DuckDock
- Acceptance (`human`), by you
- Merge (`merge`), by DuckDock
- Push (`push`), by DuckDock

### Before you start

- The project is a repository with a remote on GitHub.
- The `gh` program is installed on the machine DuckDock runs on. Both hosting steps call it. If it is not
  found, the step holds the task and says so.
- DuckDock can reach the repository. Connect GitHub under *Settings › Connections* (see
  Code hosts and services). The push and the pull request then go
  through the task author's own connection, or a shared one, so the request is opened in the author's name.
  Without a GitHub connection, `gh` and git use the sign-in already on the machine (`gh auth login`).
- The project has a check command.
- You have an agent that changes files. DuckDock starts with one called Coder; the *Agents* screen
  shows the names of all of them. The example uses `Coder`; put in another name if yours differs.
- The same GitHub connection also serves later steps that comment, label or merge through
  service actions.

### Build the pipeline

Draw it on the canvas, ask the lead agent for it, or save it with one command. `pipeline.save` takes the
steps in order: `pass` goes to the next step, and a returning outcome goes back to the nearest step that
changes code.

When you ask the lead agent, it does not save the pipeline itself. It opens a draft in the
pipeline editor, and nothing is saved until you press *Save*.

```sh
duckdock run pipeline.save --input '{
  "name": "Through a pull request",
  "purpose": "Changes that must pass the checks of the hosting before a person looks.",
  "steps": [
    { "name": "Build", "type": "work", "agent": "Coder" },
    { "name": "Project check", "type": "check" },
    { "name": "Pull request", "type": "pull" },
    { "name": "CI checks", "type": "checks", "policy": { "timeout_minutes": 90 } },
    { "name": "Acceptance", "type": "human" },
    { "name": "Merge", "type": "merge" },
    { "name": "Push", "type": "push" }
  ]
}'
```

A pipeline saved this way is published at once. To make it the route of new tasks, pick it as the project's
*Default pipeline* in the project settings, or choose it for a single task when you create it.

### What each hosting step does

#### Pull request

1. Commits what is left in the task's copy, pushes the task branch to the remote and sets its upstream. The
   remote is the step setting *Where to push*; empty means `origin`.
2. Looks for an open pull request of that branch. If there is one, the push has already updated it, and the
   step passes.
3. Otherwise opens one with `gh pr create` against the branch in *Merge into*, or the project's base
   branch when that is empty. *Request title* and *Request description* take
   values such as `{{report}}`; empty, they are the task's title and description.
   With *Draft* on, the request opens as a draft.

When the remote is on GitHub and the task's author may not write to that repository, the step forks it
under the author's account (or finds the fork they already have), pushes the branch there and opens the
request from the fork. Later pushes to the request, such as a refresh, go to the fork as well. The step asks
GitHub with the same connection it pushes with, so whether a fork is needed is decided for that account.

The address of the request goes into the task's feed and report. If the push fails or the request cannot be
opened, the task waits for you with the reason.

#### CI checks

The step reads the checks of the task's pull request.

| What the checks say | What the step does |
|---|---|
| Every check passed or was skipped | `pass`: the task goes on. |
| Any check failed or was cancelled | `fail`: the task returns to the worker with the names and links of the failed checks. |
| Something is still running, or no check has reported yet | The task is parked without a slot and read again half a minute later. |
| The time limit ran out | The task waits for a person, with the list of checks as it stood. |

The time limit is the step's `timeout_minutes`; without one it is an hour.

When the checks fail, the worker fixes the code, the project check runs again, the *Pull request* step pushes
the branch into the same request, and the checks are read anew. Each return is a rework round and counts
towards the pipeline's limit.

### Watch the pull request until it is merged

Instead of waiting for the checks once, a pipeline can keep the request healthy while people review it. The
template *Code → PR → watch* (*Pipelines → New pipeline → From a template*, or `pipeline.from_template` with
the key `code_pr_watch`) is made of four ordinary steps:

Code, pull request and a watch:
- Code (`work`), by agent
- Project check (`check`), by DuckDock
- Pull request (`pull`), by DuckDock
- Watch the pull request (`watch`), by DuckDock

After the request is open the task waits at the watch step. It wakes only
when the request changes: a failed check, a new remark from someone who can write to the repository, a
conflict with the base, a merge or a close. A real failure or a remark goes back to the worker with the log or
the thread; the worker fixes it, answers the thread, the project check runs, and the *Pull request* step
pushes the fix into the same request. The watch then posts the answers and resolves the fixed threads.

What the watch never does: merge, approve, turn on auto-merge or force-push. The worker's shell refuses those
commands while the task watches, and changes to protected files (workflows, `CODEOWNERS`, agent instructions,
hooks, secret-shaped names) are not pushed until you allow that commit on the task. A problem that keeps
coming back after three fixes, and remarks that ask for a redesign, raise a security finding or open a design
debate, are handed to you under *For me* with what was tried.

You can also start a watch from the project's *Pull requests* view: **Finish or watch → Finish and watch**
works on the branch and then watches, **Watch only** waits and acts only when something is wrong. Stop a watch
on the task with **Stop watching**.

### Merging stays local

The merge is done by DuckDock in your repository, not by the hosting: the *Merge* step brings the base branch
into the task's branch, repeats the project check when the base had moved, and merges. The *Push* step then
pushes the base branch. Once the base branch on the remote contains the commits of the request, the hosting
marks the request merged on its own.

If you leave *Merge* and *Push* out, acceptance ends the task and the request stays open for you to merge on the hosting.

### Why this order passes the publishing check

A pipeline cannot be published when a person or a merge can be reached from code changes without proof.
Here both the *Project check* and the *CI checks* prove the work before *Acceptance*. See
The check before publishing.

### Agents cannot push

A task agent's shell refuses `git push`, however the command is spelled. The push in this pipeline is performed
by DuckDock itself, at steps you placed, with the task author's connection.

### Work with PRs: merge only what is green on a fresh base

The template *Work with PRs* (key `work_with_prs`) takes a task all the way to a merged pull request. An agent
does the parts that need judgement, and fixed gates that code checks guard it. You keep the last word.

Work with PRs:
- Work (`work`), by agent
- Project check (`check`), by DuckDock
- Review (`review`), by agent
- Pull request (`pull`), by DuckDock
- Watch until green (`watch`), by DuckDock
- Refresh branch (`refresh`), by DuckDock
- Green on fresh base (`fresh`), by DuckDock
- Project decisions (`decisions`), by agent
- Your decision (`human`), by person
- Merge the PR (`merge`), by DuckDock

- The watch ends once the checks are green (`watch_until: green`).
- Refresh branch merges the current base into the branch, pushes it and waits
  for CI on that head. Checks that went green on an older base do not count.
- Green on fresh base checks it once more by code right before you decide.
  Your decision requires the evidence `fresh` too.
- Project decisions checks the change against the project's documented
  decisions last. Your decision holds while one is broken: send the work back, or accept with a reason.
- Under autonomy the decision passes by itself.
- The merge goes through the service at exactly the head that was checked (`merge_through: pull`).
- Failed checks, conflicts and remarks go to an *Integrate* step. Give it the built-in **Integrator** agent: it
  never pushes, force-pushes, merges or reads your keys.

The template *Release* (key `release`) runs the same gates for a version pull request:

1. It asks for the version in its start form.
2. The **Release** agent bumps the version and writes the notes from the merged pull requests.
3. DuckDock opens the request from `chore/release-<version>`.
4. After the merge the agent claims the release.
5. *Publish* stays your step.

## `watch`

DuckDock watches the task's pull request while it is open. The task waits without a slot and spends no tokens
until something changes on the request.

| What changed | What the step does |
|---|---|
| A check failed | Reads the end of its log. A log that shows one of the flaky causes gets the check re-run; any other failure goes to the worker with the log (`fix`). |
| A person who can write to the repository left a remark | The remark goes to the worker, who fixes it and answers in the thread. The answer is posted after the push, and the thread is resolved only when a fix was pushed. Remarks from others stay for you. |
| The request conflicts with its base | DuckDock merges the base into the branch in the task's working copy. A clean merge is pushed; conflicts go to the worker; conflicts in protected files stay yours. Never a force-push. |
| The request was merged or closed, or the time is up | The step ends (`pass`). |

| Setting | Default | What it is |
|---|---|---|
| `watch_days` | `7` | How long to watch. |
| `watch_pushes` | `3` | Fixes per problem; after that the problem is handed to you with what was tried. |
| `watch_protected` | `.github/**`, `CODEOWNERS`, `AGENTS.md`, `CLAUDE.md`, `.claude/**`, hooks, secret-shaped names | Path patterns, one per line, that change only with your word. |
| `watch_to_person` | redesign, security, design debate | Lines of `reason \| comment or check \| pattern`. A match goes to you, not to the worker. |
| `watch_flaky` | timeouts, connection resets, runner shutdowns and the like | Patterns that make a failed check worth a re-run. |
| `watch_never` | | Commands the worker must not run while watching, one per line: a program, its words, `-flags` and `"text"` inside an argument. They are added to the ones always refused: merge, approve, auto-merge and force-push. |
| `watch_repeats` | `2` | In how many pull requests a remark of one kind must come before the event `review.repeated`. |
| `watch_until` | `merged` | `merged`: watch until the request is merged or closed. `green`: end (`pass`) once the checks are green on the head and nothing waits for a fix or for you, so that `refresh`, `fresh` and `merge` can follow. While it waits it stays at the step without a slot and reads the request every half minute. |

- **Outcomes:** `pass` when the watch ends; `fix` returns the task to the worker with what to fix.
- While the watch runs, the refused commands and the protected files are deny rules of the task under *Settings → Permissions*; they are revoked when the watch ends.
- Every reaction is a line in the task history. The task card shows *Watching #N · checks · threads open*.
- *For me* lists the request when the watch hands you a problem and when it is green and waits for your merge.

Both hosting steps and the watch are shown at work in
A pipeline through a pull request and CI.


## Code hosts and services

A model connection lets agents think (see Agents and connections).
A **service connection** lets DuckDock reach the tools your team already uses: GitHub and GitLab for code,
Slack, Telegram and Discord for messages, Linear, Jira and Notion for tasks and pages, and more. All of them
live in *Settings › Connections*; *Customize* under *More sections* on the side rail opens the same
place. Keys are stored encrypted, and agents never see them.

Sign-ins kept by a program on this machine (Claude Code, Codex, the GitHub CLI) are a separate section,
*Settings › Accounts*.

### Connect GitHub

GitHub access goes through the **DuckDock AI GitHub App**. You install it on the repositories you choose, and
DuckDock sees only those. No password or secret is kept on your machine.

1. Open *Settings › Connections* and pick GitHub, or press *Connect GitHub* in the
   introduction or in the project form.
2. Under *Whose access is this*, choose *For me* or *For everyone* (see
   Yours or shared).
3. Press *Give DuckDock access to repositories*. GitHub opens its own page. Choose the account or
   organisation and tick the repositories. If the app is already installed, press
   *Already installed? Continue*.
4. Back in DuckDock, press *Installed, continue*. GitHub shows a short code: open the page DuckDock
   names, enter the code and confirm. DuckDock waits and checks every few seconds.
5. The dialog says it is connected, with your GitHub name.

The connection then lists every account where the app is installed, with all or the chosen repositories.
*Change repositories* opens that installation on GitHub; *Add an account or organisation*
installs the app on another one.

The access renews by itself. If it expires or is revoked, the connection says *Reconnect required*:
*Reconnect* shows a code again, and the chosen repositories stay as they are.

DuckDock knowing your account does not prove you may push to a repository. That shows only when an agent
pushes.

### Connect GitLab

GitLab has no app to install. You confirm with a short code instead.

1. Pick GitLab (gitlab.com) or *Your own GitLab* (at your server's address).
2. Choose *For me* or *For everyone*.
3. For your own server, enter the *Server address* and the *Application ID on your server*. An
   administrator creates an instance application on the server once (not confidential, with the device flow).
   Without one, use a token (below).
4. GitLab shows a code. Open its page, enter the code and confirm.

A GitLab sign-in reaches every project you can reach. To limit it to chosen projects, paste a project or
group access token instead.

### Other ways to connect a code host

Under *Other ways* in the same dialog:

- **Use the `gh` (or `glab`) sign-in on this machine.** The key of the program you are already signed in to
  is copied into the connection and stored encrypted. Only someone who may manage DuckDock can do this.
- *Paste a token*. For GitHub, a fine-grained token limited to chosen repositories, with read and write on
  Contents, Pull requests, Issues and Workflows. For GitLab, a project, group or personal token.

### Yours or shared

Every service connection is either one person's own or shared:

| Choice | What it means |
|---|---|
| *For me* | Only your tasks use it: they push code and open pull requests in your name. Nobody else sees this connection. |
| *For everyone* | Everyone's tasks use it when the task's author has none of their own. Only someone whose role may manage DuckDock can make one. |

In the list, rows say *Yours* or *Shared*. You change, check and delete your own connections; shared ones
are managed by managers.

When a task needs GitHub or GitLab (to clone, push, open a pull request or read CI checks), DuckDock uses the
**task author's own connection** for that host, or else a working shared one. Without either, git and `gh` fall
back to the sign-in already on the machine. The key never shows in a log, a task feed or an error.

A pipeline step names a shared connection, or "the task author's" connection of a service, such as
`@author:github`: the author's own, or the shared one when they have none. See
`service`.

### Cloning a private repository

When you add a project by address or pick *From GitHub*, DuckDock reads where the code lives and clones
through the matching connection. Git on this machine needs no sign-in for it. If the DuckDock app cannot reach
that GitHub repository, the form says *DuckDock cannot reach this repository* and
*Add it on GitHub* opens the installation page.

### Other services

Pick a service in *Settings › Connections*, paste its key or token, and DuckDock sends one request to check
that the service accepts it. Some services (such as Linear and Microsoft 365) also offer *Sign in with OAuth*:
create an app in the service, give it the redirect address DuckDock shows, and sign in in the browser. *Your own service over HTTP* connects anything else with an address to test and a header with the key.

A connected service is then available:

- as service actions and requests in
  pipelines;
- as starts by an event, such as a new issue;
- for chat notifications, for Slack, Telegram and Discord.

A connected service opens as its own page: its state and account, what it can do, *Where it is used*,
which lists the pipelines that use it, and the sign-in. *Check* sends a request again;
*Disconnect* is in the **⋯** menu. Disconnecting deletes the stored key, and the steps and
starts that use it stop and wait for you.

The second tab, *Tools (MCP)*, holds tool servers for agents. See
Skills, tools and plugins.
