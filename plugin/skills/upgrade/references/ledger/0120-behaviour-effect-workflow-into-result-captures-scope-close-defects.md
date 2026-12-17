---
id: "0120"
title: "effect: Workflow.intoResult returns a defect raised while closing the workflow scope, such as a failing compensation, inside a Complete result instead of failing"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.1.6"
detect: ["Workflow\\.intoResult", "WorkflowEngine\\.makeUnsafe", "CaptureDefects"]
exclude: ["*.md", "**/dist/**", "dist/**"]
closes: [1734]
---

With `Workflow.CaptureDefects` on, which is the default, `Workflow.intoResult` now catches a defect raised while it closes the instance's workflow scope (a compensation or `Workflow.addFinalizer` finalizer that dies) and returns it as `Complete` with a failed exit (Effect-TS/effect#10818). Before, that defect failed the `intoResult` effect itself. The exit's cause combines the workflow's own outcome with the close defect: a workflow that failed with `E` and whose compensation died carries both the `Fail` and the `Die`, and one that succeeded carries the `Die` alone. With `CaptureDefects` off, the defect still fails the effect. An interrupt raised by a finalizer still fails the effect and produces no `Complete`. The compiler does not find this; a test or a replay does.

This matters if you run your own `WorkflowEngine` (built with `WorkflowEngine.makeUnsafe`) or call `Workflow.intoResult` yourself, and you relied on a failed effect to mean "retry this run". A storage failure inside a compensation used to fail the run so a queue retried it; it now arrives as a finished `Complete` and the run is not retried.

- **Where your engine retries only when `intoResult` fails**, also inspect a `Complete` whose exit is a failure. Read the `Die` reasons in its cause (`Cause.isDieReason`) and treat the ones that mean a transient failure, such as your storage error, as retryable.
- **Where a test expects a dying compensation to fail the run**, expect a `Complete` with a failed exit whose cause holds the defect, or annotate the workflow with `Workflow.CaptureDefects` set to `false`.
- **Where a test counts how often an engine records a failure**, check the count again: a run whose scope close dies now finishes with that defect in its result.

An older round listed this fix in one line among other workflow changes; this entry states what it does to a retry. Check the shapes against the installed `.d.ts`.
