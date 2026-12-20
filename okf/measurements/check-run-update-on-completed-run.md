---
type: Measurement
title: GitHub ignores a status sent to a completed check run but applies its output and conclusion
description: "A 2026-12-15 probe against a scratch repository showed that PATCHing a completed check run with status in_progress or queued answers 200 and leaves the run completed, with its times unchanged, while an output or conclusion in the same or a later PATCH is still applied. GitHub's documentation does not state either result."
status: draft
stale_after: 2027-06-15T00:00:00Z
tags:
  - github
  - compat
sources:
  - id: probe
    resource: "Live probe by the repository owner against spencerbeggs/scratch, GitHub App installation token with Checks write, REST API version 2022-11-28"
    author: human:spencer
    last_modified: "2026-12-15T00:00:00Z"
  - id: update-reference
    resource: https://docs.github.com/en/rest/checks/runs#update-a-check-run
    last_modified: "2026-12-15T00:00:00Z"
  - id: checks-guide
    resource: https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-checks
    last_modified: "2026-12-15T00:00:00Z"
  - id: check-run-ts
    resource: ../../packages/github/src/CheckRun.ts
  - id: reopened
    resource: https://github.com/spencerbeggs/effected/issues/1747
    last_modified: "2026-12-18T00:00:00Z"
generated:
  by: "okfit/claude-code"
  at: 2026-12-20T01:05:24Z
x-okfit-integrity:
  generated:
    body: 2f6be9cfd1cd3503
---

# GitHub ignores a status sent to a completed check run but applies its output and conclusion

## Inputs

One check run in the throwaway repository `spencerbeggs/scratch`, already
completed with the conclusion `success`. The requests went through a GitHub App
installation token with Checks write permission, against REST API version
`2022-11-28`, on 2026-12-15.[^probe]

GitHub's documentation leaves the question open. The "Update a check run"
reference lists `queued`, `in_progress` and `completed` as statuses with no
restriction by the run's current state, and it documents only a 200
response. It says nothing about reopening, ignoring or refusing a status
sent to a completed run.[^update-reference] The checks guide describes status
changes only while a run is still in progress.[^checks-guide]

## Method

Each case was a `PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}`
followed by a read of the run. The readback's `status`, `conclusion`,
`started_at`, `completed_at` and output title and summary were compared
with the values before the PATCH.

## Results

| PATCH body | Answer | Readback |
| --- | --- | --- |
| `status: in_progress` with an `output` | 200 | still `completed`, conclusion and both times unchanged; title and summary **replaced** by the new output |
| `status: queued` | 200 | still `completed` |
| an `output` alone | 200 | title and summary replaced |
| `status: in_progress`, `conclusion: failure` | 200 | conclusion `success` became `failure` |
| `conclusion: success` alone | 200 | conclusion back to `success` |
| `status: completed`, `conclusion: neutral` | 200 | conclusion became `neutral` |

`completed_at` never moved in any case. No case answered 422.

## What it rules in and out

- **A run completed some time before was not reopened.** A queued or
  in-progress status sent to it was ignored, not refused. This does not hold
  for a run completed a moment before: see the 2026-12-18 observation below.
- **A late write still damages a completed run.** Its output overwrites the
  final report, and a conclusion overwrites the verdict. This is the reason
  for `CheckRun.updateIfOpen`, which reads the run and skips the PATCH when
  it has completed. It narrows that race but cannot close it, because a read
  then a write is two requests.[^check-run-ts]
- **Completing a completed run rewrites its verdict.** `complete` on such a
  run is applied, not rejected.

## A later observation: a status just after the completion reopened the run

On 2026-12-18 a check run was completed `success` at 22:51:26Z, and a PATCH
carrying `status: in_progress` and an output landed a second later, from
`CheckRun.updateIfOpen`, whose read had found the run still open. The run
then read `status: in_progress` with `conclusion: success`, a `started_at`
of 22:51:27Z (after its `completed_at` of 22:51:26Z) and the new output's
title, and it stayed that way.[^reopened]

So both results happen, and a caller cannot rely on a completed run staying
completed. Only a completion sets a conclusion, so an open run that carries
one was completed and reopened: `CheckRunRef.reopened` is that test. The
repair is to complete the run again from the verdict the caller holds.

This was seen once, in production, not reproduced by a probe. What decides
between the two results (the delay, or something else) is not known.

The probe above is one probe of one run, on one API version. It is observed behaviour,
not a documented contract. Re-run it when the API version moves.

[^probe]: The repository owner's live probe against `spencerbeggs/scratch`, 2026-12-15, through a GitHub App installation token with Checks write permission, REST API version `2022-11-28`.
[^update-reference]: GitHub REST reference, "Update a check run": <https://docs.github.com/en/rest/checks/runs#update-a-check-run>, read 2026-12-15.
[^checks-guide]: GitHub REST guide, "Using the REST API to interact with checks": <https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-checks>, read 2026-12-15.
[^reopened]: Reported in spencerbeggs/effected#1747 from savvy-web's integration scenarios, 2026-12-18.
[^check-run-ts]: `packages/github/src/CheckRun.ts`, the TSDoc on `UpdateCheckRunOptions.status`, `update`, `updateRef` and `updateIfOpen`.
