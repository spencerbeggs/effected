---
id: "0022"
title: "The effected commands print one report shape; --verbose and --quiet are levels"
kind: behaviour
shows: behavioural
applies:
  "@effected/cli": ">=0.36.0"
  "@effected/plugin": ">=0.8.1"
detect:
  - "effected (package|action) build.*--verbose"
  - "effected (package|action|schema) (build|check|validate|init).*\\| *(grep|awk|sed|tee|rg)"
  - "GATE FAILED|CATALOG BLOCKED|held \\((drift|gate failed) elsewhere\\)|DRIFT (contract|annotations)"
  - "would write \\((created|contract|annotations)"
exclude:
  - "*.md"
changesets: ["quiet-views-draw"]
closes: [1485]
---

`effected package build`, `action build`, `action init` and `schema build|check|validate` now print through one report: rows per group, then issue lines, hints and one verdict line (`✓ built in …`, `✗ stale in …`, `✓ valid: …`). Exit codes, the `--format json` documents are unchanged, and the MCP tool results gained only optional fields, so a gate on any of those needs nothing.

- **A script that reads the human text must stop.** The old lines (`DRIFT contract at X, needs a version bump → suggest Y`, `would write (created) <path>`, `held (drift elsewhere)`, `GATE FAILED`, `CATALOG BLOCKED`) are gone. Gate on the exit code, or pass `--format json` and parse stdout, which is exactly one document; the report's lines then go to stderr.
- **`--verbose` on `package build` is now a level.** It used to turn on gzip measurement; sizes are always measured now, and `--verbose` adds the files, the resolved config, the suppressed diagnostics and whole diffs. Remove it from a script that only wanted sizes. `--quiet` prints the errors and the verdict. Passing both exits 64.
- **A drift let through by `--on-drift=warn` is a warning line in the report on stdout**, no longer a line on stderr. A log scraper watching stderr for it will see nothing.
- **When piped, a schema run prints diffs and keyword-change blocks only under `--verbose`.** A CI log groups them at the default level.
- Under CI, `action build` now writes workflow annotations and a step summary, as `package build` does. A person on a terminal gets a live frame; nothing else does.
