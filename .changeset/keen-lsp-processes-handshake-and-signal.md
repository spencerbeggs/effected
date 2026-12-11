---
"@effected/lsp": minor
---

## Features

### `LspProcess` follows a server from handshake to signal

The test tooling in `@effected/lsp/testing` gains what an end-to-end test of a spawned language server needs:

* `handshake(options?)` sends `initialize` (id 1), reads its response and sends `initialized` when it succeeded, then answers the response. A refused `initialize` is still a response, and no `initialized` is sent, so assert `response.error === undefined`. Use ids of 2 or more for your own requests.
* `connected` is an effect that answers whether the server has answered an `initialize` request without an error, whether the request was sent by `handshake` or by `send`. It is `false` until a reader has read that response.
* `pid` is the child's process id, for a signal `kill` does not send, such as one that does not end it.
* `kill(signal?)` sends a signal (`SIGTERM` by default) and waits for the child to exit. It waits with no time limit, so send only a signal the server ends on.
* `LspHandshakeOptions`, the `initialize` request's `rootUri`, `processId`, `capabilities` and `initializationOptions`, is exported. `LspProbeOptions` extends it, so the probe's options are unchanged.
