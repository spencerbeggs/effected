---
"@effected/ai-plugins": patch
---

## Documentation

* The `actions` and `effected-packages` skills teach the `Checkout` service, its test doubles, `ActionEnvironment`'s `all`, `ChildEnv.withhold` with its `set` option and `ChildEnv.runnerFiles`
* The `actions` skill covers `Action.run` interrupting the program on `SIGINT` and `SIGTERM` (finalizers run, exit code `130` or `143`, `interruptOnSignal: false` to opt out) and `ActionLogger.command`'s `collect: false`, `drain` and `CommandOutputLimitError`
* The `effected-packages` and `telemetry` skills cover `LspTrace.request` and `LspTrace.notification`, `Git.layerNotARepository`, `SpanCapture.ancestors` and `ancestorNames`, and the `assertSame` and `assertNotSame` type assertions
* The `effect-testing` skill adds a page on work that must finish when its caller is interrupted and when to fork it with `forkChild`, `forkIn` or `forkDetach`, a section on code that may never return and why a timeout cannot stop it, and the gate's `calls`, `callsTo`, `peak` and `arrivedWhileHolding` counts in the doubles table
* The `effect-testing` skill explains how to wait for an `effect/reactivity` registry to drop a node nothing holds, without racing `setImmediate`, and says where a probe's console output goes under a reporter that captures it
* The `effect` skill's observability section explains that a context captured inside a span carries `Tracer.ParentSpan` and `References.CurrentStackFrame`, so later spans parent under the build-time span, and compares capturing an allowlist with `Context.pick` against omitting both keys with `Context.omit`
* The `actions` skill covers the checkout reading the remote with git, `Checkout.classify`, `ActionEnvironment.pickGitHub` and `pickRunner`, `ActionInput.trimmed`, the `TestOidcRunner` test endpoint, that a checkout ref or auth value is a plain tagged object, that a table cell is escaped for pipes only, core's `HttpClient.retryTransient` for an HTTP API with a credential, and how to find what brought a module into a bundle
* The `actions` skill names the second case where a mask line leaks (a child process sharing the action's stdout) beside the detached worker, with `OidcTokenIssuer.layerUnmasked`; covers `GitHubMarkdown.text`, `ActionInput.trimmedRedacted`, `TestOidcRunner`'s `handle` and its need for real time under `TestClock`; and says a test double that must stay out of a bundle ships as a free-standing export
* The `actions` skill's step example defines its error with `Schema.TaggedError`, matching the `effect` skill
* The `effected-tool` skill warns that overloading a member breaks every existing `{@link}` to it until the link names an overload
* Closes #1627, #1628, #1629 and #1605
* The github-actions, git, lsp and plugin construct indexes and the lsp span index are regenerated for the new exports

## Maintenance

* Adds sixteen upgrade-ledger entries (0017 to 0032) for this release's `github-actions`, `git`, `glob`, `lsp` and `plugin` changes: the `Checkout` service and its move to git for remote lookups, signal handling in `Action.run`, the `ActionLogger.command` output limit, the brace-expansion port, `Git`'s error class outside a repository, the `OidcTokenError` reason split, the mask line that prints a token after `::stop-commands::`, and the new surfaces worth adopting
