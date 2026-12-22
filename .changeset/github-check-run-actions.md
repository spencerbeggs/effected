---
"@effected/github": minor
---

## Features

### Buttons on a check run

`CheckRun` can now give a check run up to three buttons, which GitHub shows once the run has completed. Pass `actions` in the options of `create`, `update`, `updateRef`, `updateIfOpen`, `complete` or `completeRef`, or as the third argument of `conclude` inside `withCheckRun`.

```ts
const rerun = CheckRunAction.make({
  label: "Re-run this lane",
  description: "Run this check again",
  identifier: "rerun-lane",
});

yield* check.completeRef(id, "failure", output, { actions: [rerun] });
```

- `CheckRunAction` enforces GitHub's limits: 20 characters for the label, 40 for the description and 20 for the identifier
- A fourth button is a compile error. Decode a list whose length is known only at run time with the `CheckRunActions` schema, which refuses more than three
- A click sends your GitHub App a `check_run` webhook with the action `requested_action`, which the App handles itself
- A call that passes no `actions` sends the same request as before
