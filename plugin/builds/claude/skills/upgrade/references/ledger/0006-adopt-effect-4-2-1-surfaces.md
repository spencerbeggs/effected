---
id: "0006"
title: "effect: new 4.2.1 surfaces worth adopting"
kind: adopt
shows: none
applies:
  "effect": ">=4.2.1"
---

Replace a hand-rolled pattern with one of these where it fits. Each is additive; check the installed `effect` `.d.ts` for the exact shape.

- `AtomRegistry.has` checks for a staged or initialized value by atom or serialization key without evaluating the atom (Effect-TS/effect#11383).
- `HttpServerResponse.fromWeb` takes a `raw` option that hands the original `ReadableStream` to the runtime instead of converting it through an Effect stream (Effect-TS/effect#11536).
- `Xml.attribute` reads an attribute by namespace URI and local name, and `Xml.resolveQName` resolves a qualified name in a value; both need `namespaces: "strict"` decoding, which now also keeps inherited namespace bindings on elements from `Xml.elements` (Effect-TS/effect#11406).
- `RpcSerialization.jsonRpc` and `ndJsonRpc` take `strict: true` for plain JSON-RPC 2.0 peers (Effect-TS/effect#11563).
- `Replier.withParentSpan` runs `Entity.toLayerQueue` handler work under the dequeued request's RPC server span (Effect-TS/effect#11384).
- `FiberDiagnostics` (experimental) inspects live fibers, their parents and waits, and defects from fibers nobody awaited (Effect-TS/effect#11326). Use it to debug, not as an API to build on: it may change in a patch.
