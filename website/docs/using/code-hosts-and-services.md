---
title: Code hosts and services
sidebar_label: Code hosts and services
description: Give DuckDock access to your GitHub or GitLab repositories, connect Slack, Jira and other services, and choose whether a connection is yours or everyone's.
---

# Code hosts and services

A model connection lets agents think (see [Agents and connections](../concepts/agents-and-connections.md)).
A **service connection** lets DuckDock reach the tools your team already uses: GitHub and GitLab for code,
Slack, Telegram and Discord for messages, Linear, Jira and Notion for tasks and pages, and more. All of them
live in <Label>Settings › Connections</Label>; <Label>Customize</Label> under <Label>More sections</Label> on the side rail opens the same
place. Keys are stored encrypted, and agents never see them.

Sign-ins kept by a program on this machine (Claude Code, Codex, the GitHub CLI) are a separate section,
<Label>Settings › Accounts</Label>.

## Connect GitHub

GitHub access goes through the **DuckDock AI GitHub App**. You install it on the repositories you choose, and
DuckDock sees only those. No password or secret is kept on your machine.

1. Open <Label>Settings › Connections</Label> and pick GitHub, or press <Label>Connect GitHub</Label> in the
   introduction or in the project form.
2. Under <Label>Whose access is this</Label>, choose <Label>For me</Label> or <Label>For everyone</Label> (see
   [Yours or shared](#yours-or-shared)).
3. Press <Label>Give DuckDock access to repositories</Label>. GitHub opens its own page. Choose the account or
   organisation and tick the repositories. If the app is already installed, press
   <Label>Already installed? Continue</Label>.
4. Back in DuckDock, press <Label>Installed, continue</Label>. GitHub shows a short code: open the page DuckDock
   names, enter the code and confirm. DuckDock waits and checks every few seconds.
5. The dialog says it is connected, with your GitHub name.

The connection then lists every account where the app is installed, with all or the chosen repositories.
<Label>Change repositories</Label> opens that installation on GitHub; <Label>Add an account or organisation</Label>
installs the app on another one.

The access renews by itself. If it expires or is revoked, the connection says <Label>Reconnect required</Label>:
<Label>Reconnect</Label> shows a code again, and the chosen repositories stay as they are.

DuckDock knowing your account does not prove you may push to a repository. That shows only when an agent
pushes.

## Connect GitLab

GitLab has no app to install. You confirm with a short code instead.

1. Pick GitLab (gitlab.com) or <Label>Your own GitLab</Label> (at your server's address).
2. Choose <Label>For me</Label> or <Label>For everyone</Label>.
3. For your own server, enter the <Label>Server address</Label> and the <Label>Application ID on your server</Label>. An
   administrator creates an instance application on the server once (not confidential, with the device flow).
   Without one, use a token (below).
4. GitLab shows a code. Open its page, enter the code and confirm.

A GitLab sign-in reaches every project you can reach. To limit it to chosen projects, paste a project or
group access token instead.

## Other ways to connect a code host

Under <Label>Other ways</Label> in the same dialog:

- **Use the `gh` (or `glab`) sign-in on this machine.** The key of the program you are already signed in to
  is copied into the connection and stored encrypted. Only someone who may manage DuckDock can do this.
- <Label>Paste a token</Label>. For GitHub, a fine-grained token limited to chosen repositories, with read and write on
  Contents, Pull requests, Issues and Workflows. For GitLab, a project, group or personal token.

## Yours or shared {#yours-or-shared}

Every service connection is either one person's own or shared:

| Choice | What it means |
|---|---|
| <Label>For me</Label> | Only your tasks use it: they push code and open pull requests in your name. Nobody else sees this connection. |
| <Label>For everyone</Label> | Everyone's tasks use it when the task's author has none of their own. Only someone whose role may manage DuckDock can make one. |

In the list, rows say <Label>Yours</Label> or <Label>Shared</Label>. You change, check and delete your own connections; shared ones
are managed by managers.

When a task needs GitHub or GitLab (to clone, push, open a pull request or read CI checks), DuckDock uses the
**task author's own connection** for that host, or else a working shared one. Without either, git and `gh` fall
back to the sign-in already on the machine. The key never shows in a log, a task feed or an error.

A pipeline step names a shared connection, or "the task author's" connection of a service, such as
`@author:github`: the author's own, or the shared one when they have none. See
[`service`](../concepts/step-types.md#service).

## Cloning a private repository

When you add a project by address or pick <Label>From GitHub</Label>, DuckDock reads where the code lives and clones
through the matching connection. Git on this machine needs no sign-in for it. If the DuckDock app cannot reach
that GitHub repository, the form says <Label>DuckDock cannot reach this repository</Label> and
<Label>Add it on GitHub</Label> opens the installation page.

## Other services

Pick a service in <Label>Settings › Connections</Label>, paste its key or token, and DuckDock sends one request to check
that the service accepts it. Some services (such as Linear and Microsoft 365) also offer <Label>Sign in with OAuth</Label>:
create an app in the service, give it the redirect address DuckDock shows, and sign in in the browser. <Label>Your own service over HTTP</Label> connects anything else with an address to test and a header with the key.

A connected service is then available:

- as [service actions](../concepts/step-types.md#service) and [requests](../concepts/step-types.md#request) in
  pipelines;
- as [starts by an event](../concepts/schedules.md#a-start-by-an-event-of-a-service), such as a new issue;
- for [chat notifications](./for-me-and-notifications.md#chat), for Slack, Telegram and Discord.

A connected service opens as its own page: its state and account, what it can do, <Label>Where it is used</Label>,
which lists the pipelines that use it, and the sign-in. <Label>Check</Label> sends a request again;
<Label>Disconnect</Label> is in the **⋯** menu. Disconnecting deletes the stored key, and the steps and
starts that use it stop and wait for you.

The second tab, <Label>Tools (MCP)</Label>, holds tool servers for agents. See
[Skills, tools and plugins](../concepts/skills-and-plugins.md#tool-servers).
