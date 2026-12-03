---
id: "0007"
title: "effect: RpcServer.layerProtocolStdio is a function, and stdio servers skip blank lines and answer non-JSON-RPC values"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["layerProtocolStdio", "makeProtocolStdio", "layerStdio"]
---

- `RpcServer.layerProtocolStdio` and `RpcServer.makeProtocolStdio` are now functions: write `RpcServer.layerProtocolStdio()` and `RpcServer.makeProtocolStdio()`. A bare reference fails to compile.
- RPC and MCP stdio servers skip lines holding only spaces or tabs, and reply `-32600 Invalid Request` to a JSON value that is not a JSON-RPC message. A test that expected silence for such a line now sees a reply.
- Stopping `McpServer.layerStdio` no longer answers interrupted in-flight requests with an `Internal error`.
- `McpServer.layerStdio` and `RpcServer.layerProtocolStdio` accept `onStdinEnd: "interrupt"`, which stops the server when stdin closes. Where you wrote your own exit at stdin end, check whether the option replaces it.

Check against the installed `effect/rpc` and `effect/ai` `.d.ts`.
