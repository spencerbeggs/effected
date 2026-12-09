---
id: "0023"
title: "lsp: give each request and notification a span with LspTrace"
kind: adopt
shows: none
applies:
  "@effected/lsp": ">=0.13.0"
detect: ["LspStdio\\.launch", "onRequest\\(|onNotification\\("]
exclude: ["*.md", "**/__test__/**"]
changesets: ["swift-lsp-spans-every-message"]
closes: []
---

A language server on `@effected/lsp` owns its own message loop, so nothing opens a span per message unless its dispatcher does. Without one, every handler's spans are roots with nothing tying them to the LSP method. `LspTrace.request(method)` and `LspTrace.notification(method)` wrap one handler run in a server span that records the method and nothing from the parameters (tracking issue #1616).

Where the repository dispatches a request or a notification to a handler:

- Pipe the handler's effect through `LspTrace.request(method)` for a request and `LspTrace.notification(method)` for a notification, at the one place every handler passes through.
- **Do not run the dispatcher on a fiber that holds a process-long span.** Each message span parents under the fiber's current span, so a transport built inside a long-lived span puts every message in one trace. Build the transport's runtime outside any span.
- A failed handler ends its span failed with `error.type`; a cancelled request ends it interrupted.

Assert the wiring with a span capture in a test: one span per message, the handler's own span as its child, two sequential messages as siblings. Check each shape against the installed `.d.ts`.
