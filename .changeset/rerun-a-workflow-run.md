---
"@effected/github": minor
---

## Features

### `WorkflowDispatch.rerun` re-runs a workflow run

`rerun(runId, options?)` re-runs every job of a run as a new attempt under the same run id. It answers `"rerun"` or `"refused"`, fails with `GitHubError`, and needs `Repo` in `R`, like `runStatus` and `cancelRun`.

```ts
import { Effect } from "effect";
import { WorkflowDispatch } from "@effected/github";

const retry = (runId: number) =>
	Effect.gen(function* () {
		const dispatch = yield* WorkflowDispatch;
		const status = yield* dispatch.runStatus(runId);
		return yield* dispatch.rerun(runId, { fromAttempt: status.runAttempt });
	});
```

- A 201 answers `"rerun"`.
- `"refused"` means GitHub will not re-run this run: a 409, a 422, or a 403 that is not a rate limit, which is also what a token without permission to re-run gets.
- A rate limit, a 5xx and a transport failure fail with the retryable `GitHubError` the client classified. They are never `"refused"`.

A re-run can land while its reply is lost, and the request that follows is then refused because the run is already running again. So before a refusal is reported, `rerun` reads the run once and settles it:

- With `options.fromAttempt`, which is the `runAttempt` you last saw, the answer is `"rerun"` exactly when the run is now on a later attempt.
- Without it, the answer is `"rerun"` when `runAttempt` is greater than 1 or the run has not completed, and `"refused"` otherwise. This looser form cannot tell an earlier re-run from the one this call made.
- When that read fails, its own `GitHubError` is the failure. A refusal is never reported on evidence that was not read.

`RerunOptions` is exported. `WorkflowRunStatus` gains an optional `runAttempt` (GitHub's `run_attempt`), which tells attempts apart, and an optional `triggeringActor` (the login in `triggering_actor`), the user who started the attempt. Both are absent when the server does not report them.

### Drop the raw re-run requests

A caller that re-ran a run through raw `GitHubClient.request` calls, a `POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun` followed by a `GET` of the run to tell a lost reply from a refusal, can delete both for `WorkflowDispatch.rerun`, which makes those requests and does that classification. `WorkflowRunStatus.runAttempt` replaces reading `run_attempt` off the raw run.

The `WorkflowDispatch` test double gains a `rerun` member that dies unless overridden. A complete `WorkflowDispatchShape` object literal written by hand must add `rerun`.
