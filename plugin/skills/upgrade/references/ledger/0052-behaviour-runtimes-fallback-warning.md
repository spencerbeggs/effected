---
id: "0052"
title: "runtimes: the feed fallback warning carries its failure as a cause"
kind: behaviour
shows: behavioural
applies:
  "@effected/runtimes": ">=0.26.0"
detect: ["Live release feed unavailable", "from [\"']@effected/runtimes[\"']"]
exclude: ["*.md"]
closes: ["#1818"]
changesets: ["runtimes-fallback-warning"]
---

- When a live release feed fails and a resolver falls back to its bundled snapshot, the warning's message is now the plain string `Live release feed unavailable; falling back to the bundled snapshot`. The failure is in the log entry's cause, and the runtime is the annotation `effected.runtimes.runtime`. The message used to be an object holding both.
- Act only when a custom `Logger` reads that warning's message for `runtime` or `cause`: read the annotation and the entry's cause.
- Every error this package raises now has a message; most were empty. One that names a URL shows it without its query, fragment or credentials, and the checksum errors now do the same. A test that asserted an empty message, or a checksum URL's query in a message, fails. The `url` field still holds the URL as given.
