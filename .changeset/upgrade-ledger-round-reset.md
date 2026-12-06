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
