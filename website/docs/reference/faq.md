---
title: FAQ
description: Short answers to the questions people ask most about DuckDock.
---

# FAQ

**Does DuckDock send my code anywhere?**
Only to the model provider you connected, as part of the agents' requests, and to the services you connected
for the steps you placed. DuckDock has no server of its own that receives your data. With a local model
(Ollama, LM Studio, vLLM) nothing leaves your machine for the model.

**Can an agent push or merge on its own?**
No. An agent's shell refuses `git push`, however the command spells it. DuckDock merges at a merge step, after
your decision. See [Review and acceptance](../concepts/review-and-acceptance.md#merging-is-yours).

**Does accepting a task merge it?**
Only when its route merges. A task whose route merges its changes or opens a pull request offers
<Label>Apply changes</Label>. A task with nothing to merge (a review, an answer to a question, or work that
changed no files) offers <Label>Accept result</Label> and simply ends.

**Which pipelines come with DuckDock?**
None. DuckDock comes with three agents (Coder, Reviewer, Researcher), and each task goes to one of them. Every
pipeline is one you draw or ask the lead agent to build. See [Agents and routes](../concepts/agents-and-routes.md)
and [Pipelines](../concepts/pipelines.md).

**Can I use DuckDock without git?**
Yes. A plain folder works: DuckDock keeps its history in its own data folder. A project without a folder works
too, for research and texts.

**Can I use my Claude or ChatGPT subscription?**
Yes, through its own program signed in on this machine: Claude Code for a Claude subscription, Codex for
ChatGPT. DuckDock's own runtime doesn't take a subscription; it works with API keys and model servers. See
[Providers and local models](../guides/providers-and-local-models.md).

**Can I use a local model?**
Yes. Connect Ollama, LM Studio or vLLM in <Label>Settings › Models</Label>. On DuckDock's own runtime the model
needs a context window of at least 32,768 tokens; raise Ollama's `num_ctx` if it starts smaller. See
[Local models](../guides/providers-and-local-models.md#local-models).

**Which providers work besides Anthropic and OpenAI?**
OpenRouter, DeepSeek, Z.ai and Moonshot through their Anthropic-compatible APIs, and Groq, Mistral, Gemini,
Azure OpenAI and any other OpenAI-compatible server through DuckDock's own runtime.

**Is the agents' shell sandboxed on Linux?**
Yes. DuckDock's own runtime uses bubblewrap on Linux and `sandbox-exec` on macOS. Without a working sandbox a
step that needs one doesn't run. See [Sandbox and isolation](../concepts/isolation.md).

**Can an agent read my SSH keys or other projects?**
Not in an isolated project. The sandbox closes your home folder except the toolchain places a run needs, and
always hides `.ssh`, `.aws`, `.gnupg` and other key folders. The Codex runtime's own sandbox doesn't close the
home folder; see [Codex reads more](../concepts/isolation.md#codex-reads-more).

**Do I need GitHub or GitLab?**
No. A local repository is enough. Connect a code host when you want pull requests, CI checks, issues or private
clones. See [Code hosts and services](../using/code-hosts-and-services.md).

**Can each person on a team use their own GitHub account?**
Yes. When you connect GitHub or GitLab, choose <Label>For me</Label>. Your tasks then push and open pull
requests in your name. A connection made <Label>For everyone</Label> is used for tasks whose author has none of
their own.

**How much does it cost to run?**
DuckDock counts the tokens the model reports, split into new input, cached input and output. Token limits per
task and per day count them weighted by price. See [Tokens and spend](../concepts/tokens-and-spend.md) and the
[Week view](../using/week.md).

**Will DuckDock change its own pipelines or prompts?**
Not by itself. The improvement loop proposes changes; nothing applies until a person accepts. See
[Improving the harness](../using/improvements.md).

**Where do I report a bug?**
In the [repository's issues](https://github.com/duckdock-ai/duckdock/issues), with the output of
`duckdock doctor` and the relevant lines of the log. A vulnerability goes by the
[Security](../project/security.md) page instead.
