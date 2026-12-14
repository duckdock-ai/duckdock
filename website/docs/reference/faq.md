---
title: FAQ
description: Short answers to the questions people ask most about DuckDock.
---

# FAQ

**Does DuckDock send my code anywhere?**
Only to the model provider you connected, as part of the agents' requests, and to the services you connected
for the steps you placed. DuckDock has no server of its own that receives your data.

**Can an agent push or merge on its own?**
No. An agent's shell refuses `git push`. DuckDock merges at a merge step of the pipeline, after your
acceptance. See [Review and acceptance](../concepts/review-and-acceptance.md#merging-is-yours).

**Does accepting a task merge it?**
No. Accepting moves the task along its route. A task that changed code offers **Apply changes**, and the next
step is a merge; a task with nothing to merge offers **Accept result** and simply ends. If your pipeline has no
merge or pull request step, the changes stay on the task's branch.

**Which pipelines come with DuckDock?**
None. DuckDock comes with three agents (Coder, Reviewer, Researcher), and each task goes to one of them. Every
pipeline is one you draw or ask the lead agent to build. See [Pipelines](../concepts/pipelines.md).

**Can I use DuckDock without git?**
Yes. A plain folder works: DuckDock keeps its history in its own data folder. A project without a folder works
too, for research and texts.

**Can I use my Claude or ChatGPT subscription?**
Yes, through its own program signed in on this machine (Claude Code, Codex). API keys and your own model
server work too. See [Agents and connections](../concepts/agents-and-connections.md#connections).

**Do I need GitHub or GitLab?**
No. A local repository is enough. Connect a code host when you want pull requests, CI checks, issues or private
clones. See [Code hosts and services](../using/code-hosts-and-services.md).

**Can each person on a team use their own GitHub account?**
Yes. When you connect GitHub or GitLab, choose **For me**. Your tasks then push and open pull requests in your
name. A connection made **For everyone** is used for tasks whose author has none of their own.

**How much does it cost to run?**
DuckDock counts what agents spend in tokens, as the model reports them. The status line shows today, the
project settings show seven days, and the [Week view](../using/week.md) compares weeks. Set token limits per
task and per day in the [project settings](../concepts/projects.md#spending-limits).

**Will DuckDock change its own pipelines or prompts?**
Not by itself. The improvement loop proposes changes; nothing applies until a person accepts. See
[Improving the harness](../using/improvements.md).

**Where do I report a bug?**
In the [repository's issues](https://github.com/duckdock-ai/duckdock/issues), with the output of
`duckdock doctor` and the relevant lines of the log. A vulnerability goes by the
[Security](../project/security.md) page instead.
