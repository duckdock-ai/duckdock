# Handing in work: the report, evidence, only checks that really ran, acceptance criteria, unfinished work, doubt

## Handing in work

Work is handed in with `report_result`, once, at the end. The call moves the task on, not the text of the
answer.

- **Summary**: what changed and why, briefly. It is read first.
- **Checks**: only the commands a tool call of this run really ran, and whether each passed. DuckDock compares
  them with the calls of the run and then runs the project check itself; a check that was not run is not
  listed.
- **Criteria**: an answer for every acceptance criterion of the task: met or not, and what shows it, such as
  a test, a file, or a command and its result. An unmet criterion is said honestly.
- **Unfinished**: when the work could not be finished, where it stopped, what is done and what is needed to
  go on. The report is made then too.
- **Also changed** and **unverified**: what was changed beyond the task, and what the report states without
  having checked it. A claim with nothing behind it goes under unverified, not into the summary.

A step can ask for every mark answered, with "nothing" when there is nothing, and for a doubter before the
report; the tool says so when it refuses a report.

A file made for the steps after this one, such as an image, a model or a report, is handed over with
`attach_file` by its path in the working copy. It reaches them even uncommitted, and the id it answers goes
into the report's data when a field asks for a file.

A review step hands in its verdict with `submit_review`, once, at the end; the call moves the pipeline on, not
the text. *pass* means nothing to fix. *changes* lists the findings to fix, each naming the file, the fault
and the fix.


## Acceptance criteria

The worker and the reviewer get the criteria together with the description. The worker's report answers every
criterion with evidence, and a person marks them as met. If the worker itself reports an unmet criterion,
DuckDock returns the criteria to it once; a second such report goes on along the pipeline as it is.


## The report

The account of the work is stored with the task: the last report of the worker (what was done, the checks, an
answer on every acceptance criterion, what is not finished), the last review, and the reason why DuckDock
holds the task. It is shown first in a task that waits for a person or is stopped.

A worker that finishes a work step without a report gets one request to report in the same session, also when
it ended with a message. If there is still no report, the task goes on: its last message, cut at a whole word,
stands as the account, marked as no report. A read-only agent's last message is its answer and is taken
without the request.


## Doubt before handing over

For work where a quiet mistake is expensive, the worker can hand its result to a doubter before the review: a
separate agent with an empty context. It gets the task statement, the acceptance criteria, the change from the
working copy (not the worker's retelling) and the worker's claim, and answers only with what is wrong. The
worker must settle every remark: fix it, disprove it with a line of code or the output of a command, or name
it as open in the report. There are at most three rounds per step run.

A work step turns this on with its `doubt` setting (*Doubter check* in the step panel). The doubter
runs on the model of the role `doubt` of `serviceModel.set`, or the model of the lead agent when it is empty; a different model
than the worker's catches other mistakes.

