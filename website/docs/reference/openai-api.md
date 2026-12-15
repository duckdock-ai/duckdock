---
title: OpenAI-compatible API
description: Talk to the lead agent or a named agent of DuckDock from any program that speaks the chat completions API.
---

# OpenAI-compatible API

A program that speaks the OpenAI chat completions API (an editor, a script, a chat client) can talk to
DuckDock's agents. It sends the same messages a person would send in the chat or in a new task, with the rights of
the person who owns the token.

## Tokens

<Label>Settings › Accounts</Label> › <Label>API tokens</Label>:

- Name the token after what will use it and press <Label>Create token</Label>. The token starts with `ddk_` and
  is shown once; <Label>Copy</Label> takes it.
- Each row shows the last characters, when the token was made and when it was last used.
- <Label>Revoke</Label> refuses programs holding it at once.

A token belongs to the person who made it. When DuckDock is open to people, a program with the token acts as
that person, with that person's role. It stops working when the person is removed or loses access.

Send it as `Authorization: Bearer <token>`. The outward name of the server must be in `DUCKDOCK_ALLOWED_HOSTS`,
as for the interface.

## Models

`GET /v1/models` lists one model per thing you can talk to:

| Model | Who answers |
|---|---|
| `lead/<project>` | The lead agent of the project, in its chat. |
| `agent/<project>/<agent>` | The agent, as a new task in the project, started at once. |

`<project>` and `<agent>` are ids, or the exact names (`agent/Api demo/Researcher`).

## Chat completions

`POST /v1/chat/completions` takes `model`, `messages` and `stream`.

- Only the last `user` message is sent; its text parts are joined. The lead agent keeps its own conversation,
  and a task gets the text as its description, with the first line as its title. System messages and the
  earlier turns are not passed on.
- `tools` and `functions` are refused with 400: the agents use DuckDock's tools and nothing a caller brings.
- Without `stream` the answer is one `chat.completion` when the agent is done. With `stream: true` it is
  server-sent `chat.completion.chunk` events as the agent writes, ending with `data: [DONE]`.
- A call to the lead agent goes through `chat.send`, so the message stands in the project chat as the
  person's. When the lead agent is already answering, the call is refused with 409. Closing the connection
  stops its answer, as <Label>Stop</Label> does.
- A call to an agent goes through `task.create` with the agent. The answer is what the agent said, followed by
  the state the task ended in (done, or waiting for a person). Closing the connection leaves the task running.
- A body over 4 MB is refused with 413.

```sh title="Ask the lead agent"
curl http://127.0.0.1:4400/v1/chat/completions \
  -H "Authorization: Bearer $DUCKDOCK_TOKEN" -H 'content-type: application/json' \
  -d '{"model": "lead/<project id>", "messages": [{"role": "user", "content": "What is waiting on me?"}]}'
```

Errors come in the OpenAI shape, `{ "error": { "message", "type", "code" } }`: 401 without a working token, 400
for a malformed request, 404 for an unknown model, 409 when the lead agent is busy.

| Command | Effect | What it does |
|---|---|---|
| `api_token.list` | read | Your tokens, without the tokens themselves. |
| `api_token.create` | read | Make a token; it is in the answer once. |
| `api_token.revoke` | read | Revoke one of your tokens. |
