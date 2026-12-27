---
id: "0052"
title: "runtimes: the feed fallback warning carries its failure as a cause"
kind: behaviour
shows: behavioural
applies:
  "@effected/runtimes": ">=0.26.0"
detect: ["Live ((node|bun|deno) )?release feed unavailable", "from [\"']@effected/runtimes[\"']"]
exclude: ["*.md"]
closes: ["#1818"]
changesets: ["runtimes-fallback-warning"]
---

- When a live release feed fails and a resolver falls back to its bundled snapshot, the warning's message is now one plain string that names the runtime: `Live bun release feed unavailable; falling back to the bundled snapshot`, or `node` or `deno` in place of `bun`. The failure is in the log entry's cause, and the runtime is also the annotation `effected.runtimes.runtime`. The message used to be the text without the runtime, followed by an object holding `runtime` and `cause`.
- `ActionLogger` from `@effected/github-actions` and `CliLogger` from `@effected/cli-kit` both write the entry's cause after its message, so the line still says which runtime fell back and why: `::warning::Live bun release feed unavailable; falling back to the bundled snapshot: <the feed's URL and status>`. An action or a CLI on either logger changes nothing.
- Act when code matches the old text `Live release feed unavailable`, such as a log filter or a test's assertion: the runtime's name now sits after `Live`. Act too when a custom `Logger` reads `runtime` or `cause` from that warning's message, or prints the message alone: read the annotation and the entry's cause.
- Every error this package raises now has a message; most were empty. One that names a URL shows it without its query, fragment or credentials, and the checksum errors now do the same. A test that asserted an empty message, or a checksum URL's query in a message, fails. The `url` field still holds the URL as given.
