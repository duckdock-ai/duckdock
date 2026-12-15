---
title: Permissions and questions
description: What agents may do without asking, how they ask you, and how your answers become rules.
---

# Permissions and questions

The [sandbox](./isolation.md) decides where a command runs. Permissions decide which actions an agent takes
without asking, which ones it asks you about, and which ones it may never take.

## Three layers

| Layer | What it is | Can it be changed? |
|---|---|---|
| **The hard floor** | Commands refused in every project: `sudo` and the like, erasing a disk or the home folder, code downloaded or decoded and run by a shell, `git push`, power off, reading the keychain. | No. |
| **Rules** | Allow, ask or deny for a command, an edit, an address, a tool or a DuckDock action. | Yes: in **Settings › Permissions**, or by answering a question. |
| **Your answer** | What you decide when an agent asks. | It becomes a rule of the scope you pick. |

Commands are read the way the shell reads them, so quoting or escaping a name does not get around a rule.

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

## Rule sets

A project starts from a rule set, which you can apply again in **Settings › Permissions** and change rule by
rule. Your own rules stay when you apply another set.

| Set | In short |
|---|---|
| **Strict** | Asks before any command that is not a read-only one; addresses outside the project's list stay closed. A project in a plain folder, not a git repository, starts here. |
| **Normal** | The default. Work inside the sandbox goes through; dangerous commands are asked about; a new address is asked about. |
| **Trusted** | Asks only about publishing, cloud and database commands; the package registries are open. |

The hard floor holds under every set.

## Rules

A rule has a kind, a pattern, an effect, where it applies (anywhere, inside the sandbox, outside it) and whom it
is for (this installation, you, a project, a step, an agent, a task, a conversation).

- When several rules match, **deny** wins, then **ask**, then **allow**.
- A pattern of `*` alone is the default for its kind: it counts only when no other rule matches.
- Every rule shows where it came from (a set, a person, an answer) and when it was last used. Any rule can be
  revoked; the answers list keeps the record.
