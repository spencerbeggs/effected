---
id: "0267"
title: "github: dispatchAndWait matches a run to its workflow by whole file name or by id when GitHub does not name the run"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])dispatchAndWait([^A-Za-z0-9_]|$)", "[{]repo[}]/actions/runs[\"'`]"]
---

- This touches only the search that `WorkflowDispatch.dispatchAndWait` makes when the dispatch answers 204: a server or an `apiVersion` that does not report the run it created. When GitHub names the run, that run is polled, as before.
- In that search a run with no `path` matches no workflow. It matched every workflow before.
- A file name matches whole: `ci.yml` no longer matches a run of `other-ci.yml`. A `path` that ends in `@` and a ref, such as `.github/workflows/ci.yml@main`, now matches.
- A numeric workflow id matches the run's `workflow_id`. Before, it matched only a run with no `path`, so the wait usually ran out.
- The search reads the workflow's own runs, `GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs`, with `event=workflow_dispatch`, the branch and the creation time. It read one page of ten runs of the whole repository (`GET /repos/{owner}/{repo}/actions/runs`), so in a busy repository the run could be missed and the wait ran out. A run a push started is no longer taken for the dispatched one.
- A fixture client or a mock server that answers the repository's run list for this search must answer the workflow's list instead.
- Pass the workflow's file name, its path or its id. A partial name such as `deploy` or `ci` matches nothing, whether or not it is the end of one.
- In a test, give each listed run a `path` or a `workflow_id`. A fixture run with neither is no longer found, and the wait runs out.
- The service can be held under any name, and `dispatchAndWait` can be taken off it by destructuring. The search finds the method name in both cases.
