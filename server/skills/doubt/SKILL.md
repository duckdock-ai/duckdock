---
name: doubt
description: "Have your result challenged before you hand it over: state what you claim, send it to a doubter that sees only the task and the change, and settle every remark. Use for work where a quiet mistake is expensive: money, data, permissions, migrations, concurrency, anything that cannot be undone, and whenever the step asks for doubt."
---

# Work with doubt

You are the worst judge of your own work: you know what you meant, so you read what you meant instead of what you wrote. The doubter does not know what you meant. It is a separate agent with an empty context that receives the task, the change you made and your claim, and looks only for what is wrong. It cannot see your reasoning, so it cannot be talked into agreeing.

## The loop

1. **Finish a real piece.** Doubt applies to a result, not to a plan. Make the change and run the project's checks first.
2. **State the claim.** One short paragraph: what the task asked, what you changed, and what you say is now true. Name the cases you checked and how. Say what you did not check. A vague claim gets vague remarks.
3. **Call `ask_doubter`** with that claim. The change itself is taken from your working copy; do not paste it.
4. **Settle every remark.** For each one, do exactly one of these:
   - fix it, and say what you changed;
   - show it is wrong, with the line of code or the command output that shows it;
   - decide it is outside the task, and say so in your report so a person sees it.
   Silence is not an answer. A remark you could not disprove is a remark you fix.
5. **Ask again only if you changed something.** A new round sees the new change. There are at most three rounds for one run of a step; the tool tells you how many are left.
6. **Stop** when a round brings nothing, or when the rounds are spent.

## In your report

Say how many rounds there were, which remarks you fixed, and which you turned down and why. If rounds ran out with remarks still open, list them as open: the reviewer and the person accepting the work decide what happens to them.

## What not to do

- Do not ask the doubter to confirm that the work is good. Ask it what is wrong.
- Do not rewrite the claim to hide a weak spot. Name the weak spot; that is where the doubter is most useful.
- Do not start a fourth round by other means, and do not treat an empty round as proof: it means this reader found nothing.
