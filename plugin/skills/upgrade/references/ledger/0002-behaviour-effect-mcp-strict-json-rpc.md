---
id: "0002"
title: "effect: McpServer speaks strict JSON-RPC 2.0"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.1"
detect: ["McpServer\\.layer(Stdio|Http)?", "RpcSerialization\\.(jsonRpc|ndJsonRpc)"]
exclude: ["*.md"]
---

`McpServer` now serializes with `RpcSerialization`'s new `strict` JSON-RPC mode (Effect-TS/effect#11563), and JSON-RPC serializers encode a connection-level defect with `id: null` and the standard `-32603` "Internal error" code (Effect-TS/effect#11543).

What a probe on both versions showed unchanged, over stdio on `2025-11-25`: a tool handler defect (an `isError` result reading "Tool execution failed due to an internal server error."), a declared tool failure, an unknown method (`-32601`), malformed `tools/call` and `ping` params (`-32602`), an unknown tool (`-32602`) and an unknown resource (`-32002`). A test that pins those keeps passing.

What changes, and what to check:

- A stdin line over the 16 Mi-code-unit cap, probed on both versions against a hand-wired `McpServer.layerStdio`, was answered with a malformed defect response (`"id":-32603`, an Effect `Defect` object as the error) and is now answered `{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"Internal error"}}`. A server behind `@effected/mcp-kit`'s `McpStdio.layer` never reaches this: its stdin guard still answers that line with a `-32700` first.
- An error response never carries an encoded Effect `Cause`. A test or client that read `error.data` for a `Cause` gets the plain JSON-RPC error object.
- In strict mode the server ignores Effect RPC extension fields on an incoming request: `headers`, `discard`, `spanId` and `traceId`. A client that sent `spanId`/`traceId` to parent the server's spans, or `discard: true` to suppress a response, loses that. Check any trace-continuity test across an MCP call.
- If you call `RpcSerialization.jsonRpc` or `ndJsonRpc` yourself for a plain JSON-RPC 2.0 peer, pass `strict: true` to get the same behaviour.

Read the installed `effect/rpc` `RpcSerialization` `.d.ts` for the `strict` option before relying on it.
