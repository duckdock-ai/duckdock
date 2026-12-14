---
title: Expressions
description: The {{…}} values a step field takes from the task, its start form, its properties and earlier steps, and how the editor helps you write them.
---

# Expressions

A step field can hold a fixed text, or a text with values in double braces that DuckDock fills in when the step
runs: `Done: {{task.title}}`. The same values work in the fields of service actions, requests, merge and pull
request titles, conditions and the title of a task a schedule creates.

## The values

| Value | What it becomes |
|---|---|
| `{{task.id}}` | The task's id. |
| `{{task.title}}` | The task's title. |
| `{{task.description}}` | The task's description. |
| `{{task.branch}}` | The task's branch. Empty for a task that has no copy of its own, such as one a read-only agent answered. |
| `{{task.project}}` | The task's project. A field that names a project defaults to it ("This task's project"). |
| `{{report}}` | The summary of the work in the task's report. |
| `{{previous}}` | The result line of the step that finished last. |
| `{{task.inputs.<field>}}` | A field of the pipeline's start form, such as `{{task.inputs.version}}`. |
| `{{task.props.<property>}}` | A property of the task, such as `{{task.props.priority}}`. |
| `{{step.<Step name>}}` | The result line of an earlier step of the same run. |
| `{{step.<Step name>.<path>}}` | One field of what an earlier step answered: `{{step.Open the issue.number}}`, `{{step.Open the issue.user.login}}`, `{{step.Open the issue.labels.0.name}}`. |
| `{{event.<path>}}` | In a start by a service event: a field of what happened, such as `{{event.title}}` or `{{event.html_url}}`. See [Schedules](./schedules.md#a-start-by-an-event-of-a-service). |

A value the task does not have yet, a step that did not run, or a field that is not in the answer becomes an
empty text. An agent step with an `output` setting hands over named fields, which later steps read the same
way as a service's answer.

## Fixed and Expression

Every field that takes values has two modes, <Label>Fixed</Label> and <Label>Expression</Label>:

- <Label>Fixed</Label>: the text is taken as it is. A field that names an object is a picker.
- <Label>Expression</Label>: an inline editor for text with values.

In the Expression mode:

- <Label>Insert value</Label>, or typing `{{`, opens a list of the values this step can use: the task's own, the start form, the properties,
  and for every earlier step the fields of its latest answer with a sample of each;
- a value DuckDock knows is shown as a green pill, an unknown one in red, so a typo shows before the run;
- a value can be dragged from the input of the step panel, or from the <Label>Values</Label> tray, into any field;
- the result line under the field shows what the text becomes on the project's latest task. It is filled
  by the same function a running step uses, so the preview and the run cannot differ.

The fields of an earlier step are known once it has run or has been tried with <Label>Try the step</Label>. Until then
they are not in the list, but can be typed.

The lead agent fills text the same way, and can ask for the preview with the command `pipeline.preview_text`.
`pipeline.step_answers` lists the fields earlier steps can give.

## Where values are used

| Place | Example |
|---|---|
| A service action's fields | Message: `Done: {{task.title}}\n{{report}}` |
| A request's path and body | Body: `{ "title": "{{task.title}}" }` |
| Merge commit title and text | `Merge {{task.branch}}: {{task.title}}` |
| Pull request title and description | `{{report}}` |
| A condition or a switch | `{{task.props.type}}` equals `bug` |
| For each: the list | `{{task.inputs.platforms}}` |
| Wait: until | `{{task.inputs.release_date}}` |
| A start by a service event | Title: `Look at {{event.title}}` |
