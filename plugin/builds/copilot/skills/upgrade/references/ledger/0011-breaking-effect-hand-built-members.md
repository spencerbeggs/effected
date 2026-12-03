---
id: "0011"
title: "effect: hand-built Pool stats, tool handler contexts and AI clients need new members"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["acquiring", "HandlerContext", "OpenAiClient", "OpenRouterClient"]
---

Values built by hand in test doubles now require new members:

- A `Pool.Stats` snapshot needs `acquiring` (`0` when no acquisition runs).
- A `Toolkit.HandlerContext` needs `modelOutput` (`() => Effect.void`).
- An `OpenAiClient` or `OpenRouterClient` service needs `createTranscription`.
- A SQL `Connection` may implement the new optional `executeBatch` behind `SqlClient.batch`.

Find each in test doubles and add the member. Check against the installed `.d.ts`.
