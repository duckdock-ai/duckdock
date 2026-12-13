---
name: reproduce-bug
description: See a reported failure happen before fixing it. Use at the start of any bug fix.
---

# Reproduce before fixing

1. Go through the real entry the report names: the screen, the HTTP route, the command line. Not a
   helper called from a script.
2. Write down the exact steps and what you saw. If it does not happen, say so and ask for what differs;
   do not fix a guess.
3. Find the owner of the wrong state: the module that writes it. Fix it there, not where it shows.
4. After the fix run the same steps. Ask: could they pass while the report is still true?
5. Check the neighbours: other callers of what you changed, the same screen in its other states.
