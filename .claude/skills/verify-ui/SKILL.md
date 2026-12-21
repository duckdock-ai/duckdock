---
name: verify-ui
description: Check a change to the DuckDock interface on a running copy before calling it done. Use after any edit under web/src.
---

# Verify an interface change

1. Run a copy of your own: `DUCKDOCK_PORT`, `DUCKDOCK_WEB_PORT` and `DUCKDOCK_HOME` set to free ports and a scratch
   folder, and `DUCKDOCK_NO_DIALOGS=1` so it opens nothing on the desktop. Never 4400, 4401 or `~/.duckdock`.
2. Put realistic content in it: a title of two lines, a description of several paragraphs, a list of
   thirty items, an empty list.
3. Open the screen you changed and go through every state it has: empty, loading, filled, error,
   running, waiting for a person, done.
4. Look at it at two window sizes, 1440 and 900 wide. Take a screenshot of each and look at the
   screenshot: text cut off, overlap, a control out of reach, a raw colour.
5. Use the control you changed: click it, type in it, drag it. See the request go and the screen change.
6. Report what you looked at and what you did not. "It builds" is not a check of the interface.
