---
id: "0012"
title: "effect: 4.2 fixes that can change what a test sees"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.0"
detect: ["Metric\\.(value|snapshot)", "Prompt\\.List", "Ini\\.parse", "layerHttp"]
---

None of these changes a type. Each can flip a test that pinned the old behaviour:

- Fibers yield through `scheduler.postTask` in browsers without `setImmediate`, and forks, waits, `onExit` finalizers, `Queue.offer`, `Queue.take` and `Pool` lease returns take fewer fiber steps, so automatic yields can land at different points. A test that depended on an interleaving can change.
- `Cause.annotate` and the runtime no longer call a reason's own `annotate` method: overriding it is unsupported.
- `Metric.value` and `Metric.snapshot` keep frequency counts after later updates; `Pool` no longer starts another acquisition after a failed checkout with no waiting borrower; `Prompt.List` keeps an explicit empty `delimiter`; `Ini.parse` replaces an earlier scalar or array with a section of the same name; `SchemaBinary` decoding leaves earlier byte fields intact when a Node `Buffer` is reused.
- `McpServer.layerHttp` evicts the least recently used idle sessions past `maxSessions` (default `10_000`), whose ids then get `404`.

Re-run the suite after the upgrade, and read any newly failing assertion against these before changing code.
