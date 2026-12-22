---
title: Providers and local models
description: The three runtimes, which model providers each one reaches, OpenAI-compatible servers, local models and the context window they need.
---

# Providers and local models

DuckDock doesn't include a model. Agents work through a model you connect: a program already signed in on
this machine, an API key, a hosted provider or a model server you run yourself. This page says which of them
work with which runtime, and what a local model needs to be useful.

## Runtimes

A runtime is the program that runs an agent's loop: it sends the conversation to the model, runs the tools
the model asks for and gives the results back. Every agent has one, under <Label>Runtime</Label> in its
settings.

| Runtime | What it is | Signs in with |
|---|---|---|
| Claude Code | The Claude Code program, driven through the Claude Agent SDK. | A Claude subscription (the sign-in on this machine or a subscription token), an Anthropic API key, or an address with an Anthropic-compatible API. |
| Codex | The Codex CLI. | A ChatGPT sign-in on this machine or an OpenAI API key. |
| DuckDock | DuckDock's own agent loop. | An API key (Anthropic or OpenAI), an address with an Anthropic-compatible API, or any server with an OpenAI-compatible API. |

### A Claude subscription works only through Claude Code

A Claude subscription (a sign-in on this machine or a subscription token) is used only by the Claude Code
runtime. The DuckDock runtime reaches models only through the providers' official APIs, so it needs an API key
or an address. If an agent on the DuckDock runtime is given a subscription connection, the run is refused with
that reason. The same holds for a ChatGPT sign-in: it works through Codex.

### Which connections each runtime can use

A connection lists the runtimes it serves. It always serves its own runtime. It also serves the DuckDock
runtime when the official SDK can reach it:

- an Anthropic API key, or an address with an Anthropic-compatible API (Ollama, LM Studio, OpenRouter,
  DeepSeek, Z.ai, Moonshot or your own server);
- an OpenAI API key;
- any address added under one of the OpenAI-compatible providers below.

An agent with no connection and no model of its own runs on the [lead agent](../concepts/lead-agent.md#where-it-runs)'s
connection and model (“Same as the lead” with the model). When the lead's connection does not work, or cannot serve
the agent's runtime, the agent takes the first working connection that serves its runtime, in the order the
connections were added. An agent's own connection or model, and the model chosen for a kind of work, still come first.

The [lead agent](../concepts/lead-agent.md#where-it-runs) follows the same rules. When its connection cannot
serve the runtime it is set to, it moves to the DuckDock runtime, so the chat works with only an OpenAI key or
an OpenAI-compatible server too.

Whatever the runtime, every tool call passes DuckDock's guard, the turn limit and the repeat limits, and the
tokens count toward the project's limits. In an isolated or read-only run, Codex works inside DuckDock's
sandbox with the project's hosts. A step whose runtime cannot hold a limit the step needs is refused with the
reason before the work starts.

## Connect a provider

Open <Label>Settings › Models</Label> and pick a provider. A connection counts as working only after the
model replied to one short request: press <Label>Connect and test</Label>. If the check fails, the
connection shows the reason and what to do (see [Troubleshooting](../reference/troubleshooting.md#a-connection-does-not-work)).

For a server with an address, <Label>Ask the server</Label> fills <Label>Models</Label> with the models it
serves. The first model in the list is the default.

| Provider | Runtime | How it connects |
|---|---|---|
| Claude | Claude Code | The Claude Code sign-in on this machine, a subscription token, or an API key. |
| ChatGPT · OpenAI | Codex | The Codex sign-in on this machine, or an API key. |
| OpenRouter | Claude Code | Address and key (Anthropic-compatible API). |
| DeepSeek, Z.ai · GLM, Moonshot · Kimi | Claude Code | Address and key (Anthropic-compatible API). |
| <Label>Own address</Label> | Found from the address | Any server: DuckDock asks it what it is (Ollama, LM Studio, vLLM, llama.cpp, an OpenAI- or Anthropic-compatible API) and picks the runtime. Embedding models it lists are left out: they do not chat. |
| Groq, Mistral, Gemini · Google | DuckDock | The provider's OpenAI-compatible address and your key. |
| Azure OpenAI | DuckDock | The OpenAI-compatible address of your Azure resource and its key. |

Keys are stored encrypted on the machine DuckDock runs on. The lead agent never takes a key in the chat; it
opens this screen instead.

## OpenAI-compatible servers

The OpenAI-compatible providers serve only the DuckDock runtime. DuckDock speaks the Chat Completions API
to them. Servers that call themselves compatible still differ in small ways, and DuckDock adjusts to each by
its address: the name of the output limit field, the role of the system prompt, usage in the stream, the
tool name on a tool result. The prompt cache key is sent only to OpenAI itself. An effort level is sent only
to models that list one.

A server that refuses tools for a model is asked again with the tools described in the prompt, and
DuckDock remembers that for the model.

### Small models and tool calls

Small and local models make mistakes when they call tools. DuckDock repairs what is unambiguous and tells the
model the rest:

- a tool name written differently (case, dashes, `CamelCase`, a `_tool` ending) is mapped to the one tool it
  names;
- a text value is turned into the number, yes/no, object or list the tool expects;
- arguments that are not valid JSON go back to the model as they were, so it can see the mistake;
- an unknown tool name gets a "did you mean" with the closest tool;
- an answer made only of tool calls written as text (`<tool_call>` blocks, `<function=…>` blocks, a fenced
  JSON block, `[name]{…}`) becomes real calls when every name is a tool.

## Local models

### On this computer

<Label>Settings › Models</Label> sizes every model of the catalog that ships with DuckDock for this computer and
recommends one. <Label>Set up</Label> installs the engine (llama.cpp, a pinned build), downloads the model,
checks its sha256, starts it and makes it the model for new chats. The download can be paused and resumed;
what is downloaded stays. The model is reached as the connection <Label>This computer</Label>.

While a model loads into memory, the row shows how far it got. A model with no work for 15 minutes leaves
memory and loads again on the next request. <Label>Settings</Label> on the row picks the context window it
starts with; the window also grows by itself while it still fits in memory.

### A server you run

Run the model with [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai),
[vLLM](https://docs.vllm.ai) or llama.cpp. Ollama and LM Studio are found on their usual ports on this machine
and offered under <Label>On this computer</Label>. For any other server use <Label>Own address</Label>:
<Label>Find models</Label> asks the server what it is and which models it serves.

### Model properties

<Label>Settings</Label> on a connection shows, for each model, its context window, whether it calls tools and
whether it reads images, and where each value comes from: the server, the model catalog, you, or an
assumption. Set a value when the server says nothing or says it wrongly. A model with tool calls off gets
them written as text; a model that does not read images gets a note in their place.

### The context window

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

### The minimum window

On the DuckDock runtime, a model whose window is under **32,768 tokens** is refused before the run starts.
The prompt and the tool descriptions take several thousand tokens on their own; in a smaller window the
history would be compacted at every step. The task's feed says how to raise the window.

- **Ollama** starts models with a small context by default. Raise `num_ctx` for the model, or start the
  server with `OLLAMA_CONTEXT_LENGTH=32768 ollama serve`, then load the model again.
- **LM Studio:** raise *Context Length* in the model's settings and reload the model.
- Or choose a model with a larger window.

### Compaction

When the input of a turn reaches the smaller of the window minus 16,384 tokens and 85% of the window, the
DuckDock runtime compacts the conversation. First it clears old tool results, with no model call. If that is
not enough, a model writes a summary of the middle of the conversation: the run's own model, or the one
chosen for compaction (`service_compaction_model`). The task and the recent turns
stay word for word. A provider's "prompt too long" compacts at once. Each compaction is a line in the task's
feed.

## When a model call fails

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
| Rate limit | The provider limited the rate of requests. A limit that resets later than in a minute moves the connection aside until then; see [Provider limits](./provider-limits.md). |
| Overloaded, server, network, timeout | Retries did not help. Try again later. |
| Context overflow | The conversation does not fit the window, even after compaction. |
| Too large | The request is too large, usually a picture or a file. |
| Model not found | The provider doesn't know this model. Fix the agent's model or the connection's list. |
| Rejected request | The provider refused the request as it was. |

The Claude Code and Codex runtimes retry by their own rules.

## Effort

An agent's <Label>Effort</Label> is sent in the form the model takes, and left out where the model would
refuse it. Claude models from 4.6 on get an effort level; Claude 3.7 to 4.5 get a thinking budget; OpenAI
models that reason get a reasoning effort. A level the model doesn't have becomes the nearest stronger one.

## Plan usage and limits

A subscription has usage windows and limits. What DuckDock does when a provider stops taking requests is on
[Provider limits](./provider-limits.md). How tokens are counted is on
[Tokens and spend](../concepts/tokens-and-spend.md).
