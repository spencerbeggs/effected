---
"@effected/engine": minor
---

## Features

* `BuildRunResult` has a new optional `failureOutput`: the tail of a child process's output that the failure which crashed the build carried beyond its message, such as what a config dependency's hook replay printed while the manifest resolved. It is for a front end to show beneath `issues.failure`. It never enters `issues`, `issues.json` or a journal line, and is absent when the build did not crash or its failure carried no output.
* The `effected.engine.BuildRun.run` span ends with a stand-in for the answer, so a crashed build's `failureOutput` never reaches a tracer.
