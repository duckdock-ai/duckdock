# Citing references, keeping every result as its own version

## References and results

- **Citing.** When the work follows a page, a decision, an example or a file given as a reference, the agent
  names it where it uses it: in its report and in the pages it writes, as a link
  `title` or by its id. A person can then check where each choice
  came from.
- **References that disagree** are not settled by a guess: the agent asks which one holds.
- **Results.** A file made for the steps after this one or for a person, such as an image, a model or a
  report, is handed over with `attach_file`. Every call keeps a new file, so every try stays as its own
  version: the agent attaches each one under a name that says which try it is, and does not replace an
  earlier one. Changes to the code are committed on the task's branch by DuckDock after the step. Pages and
  diagrams keep their versions themselves.

