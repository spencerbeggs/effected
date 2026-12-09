---
"@effected/lsp": minor
---

## Features

### `LspTrace`

`LspTrace.request(method)` and `LspTrace.notification(method)` run a handler under one `server`-kind span per message: `effected.lsp.LspTrace.request` or `effected.lsp.LspTrace.notification`, with the method as its only attribute, `effected.lsp.method`. Every span the handler opens becomes a child of that message's span instead of a root of its own, and a crash guard that flushes on exit has an open span to flush.

* Both are dual: `handler(params).pipe(LspTrace.request(method))` or `LspTrace.request(handler(params), method)`
* Nothing from `params` is recorded, and no request id
* A handler failure or defect ends the span failed, with `error.type` set to the failure's `_tag`, else its class name, else `_OTHER`, never its message
* A cancelled request ends the span interrupted, with no `error.type`

The kit owns no message loop, so the span only appears once your dispatcher wraps each handler in one of these. Run the dispatcher on a fiber that holds no process-long span, or the messages share a trace; `LspStdio.launch` opens none.

```ts
import { LspTrace } from "@effected/lsp";
import { Effect } from "effect";

declare const hover: (params: unknown) => Effect.Effect<unknown>;
declare const didOpen: (params: unknown) => Effect.Effect<void>;

const answerHover = (params: unknown) => hover(params).pipe(LspTrace.request("textDocument/hover"));
const onDidOpen = (params: unknown) => didOpen(params).pipe(LspTrace.notification("textDocument/didOpen"));
```

Addresses #1616; the consumer still wraps its own handlers.
