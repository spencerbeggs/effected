---
"@effected/github": minor
---

## Features

### `CheckRunRef.reopened`

A new getter that is `true` for a check run that is not `completed` yet still carries a conclusion. Only a completion sets a conclusion, so such a run was completed and then moved back to an open status: a status PATCH that lands just after a completion can do that, and the run stays open until it is completed again. It is `false` for a run built without a `conclusion`, such as a test double.

```ts
if (run.reopened) {
  // complete it again from the verdict you hold
}
```

## Documentation

* `UpdateCheckRunOptions.status`, `update`, `updateRef` and `updateIfOpen` no longer say GitHub never reopens a completed run. On a run completed some time before, the status is ignored; on a run completed about a second before, GitHub applied `in_progress`. A caller that holds the verdict should complete the run again when the answer is `reopened`
* `updateIfOpen` documents that its read-then-write guard can still lose that race and reopen the run

Closes #1747.
