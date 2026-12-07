---
"@effected/ai-plugins": patch
---

## Documentation

* The `upgrade` skill's ledger starts a new round: the previous round's entries stay readable at the `@effected/ai-plugins@0.57.2` tag, and `applicable.mjs` fetches them for any repository below the new baseline
* The new round opens with the Effect 4.2.1 entries: `withDecodingDefaultKey` keeping a present `undefined`, `McpServer`'s strict JSON-RPC wire, `Schema.toType`/`toEncoded` optionality, the CLI `orElse` and completions changes, the runtime fixes that can flip a test, the new surfaces worth adopting, and the catalog move
* Step 6 of the `upgrade` skill now carries the Effect language-service check: count warnings with a direct `effect-tsgo` run, then prove the rules fire with a scratch control file
* The schema skill states what a "Key" decoding default does with a present `undefined`; the MCP pages give the over-cap stdin line's current reply; the module index lists `FiberDiagnostics` and `HttpApiClientError`
* Source citations re-anchored to the vendored Effect 4.2.1 tree, including the rewritten regexp arbitrary compiler
* The effect skill has a page on `effect/reactivity` as a memoized derivation graph (`Atom`, `AtomRegistry`), its one working configuration and its sharp corners, with a "Routing by task" row pointing to it
* The telemetry skill has a Language Server page: where the layer goes under `LspStdio.launch` and `ProcessGuard`, the shared build through `ProcessTelemetry`, and the trace level from an environment variable through `TraceLevel`
* The ledger records the kit's new `ProcessTelemetry` and `TraceLevel`, the `McpTelemetry` report prefix, and the bundler's `inferred-any-export` check, which fails a CI build on an export the declaration pass typed `any`
* Every agent can now run `Monitor` and `TaskStop` to follow and end its own long build or test run, and `ListAgents` beside `SendMessage` to find the session it reports to. The developer, reviewer and action-engineer agents also get `LSP`, more vitest-agent tools and the plugin's own `effected` server tools (`package_build`, `action_build`, `schema_check` and the rest)
* The effected-tool skill names `inferred-any-export` beside `ae-forgotten-export` as a warning that fails CI
* The telemetry skill's MCP and Language Server pages say what a crash the guard policy only logs flushes: nothing at the crash, because the server keeps serving and its spans ship at shutdown, so under `exitBeforeConnect` the `beforeExit` hook covers the boot window alone
