---
"@effected/lsp": minor
---

## Features

### Ask the client to watch files with `LspWatchedFiles`

`LspWatchedFiles.registration(capabilities, { id, watchers })` builds the dynamic registration of `workspace/didChangeWatchedFiles`, for a server that needs changes to files outside the workspace. It gives the `register` and `unregister` requests to send, or fails with the capability the client did not declare.

```ts
const registration = LspWatchedFiles.registration(params.capabilities, {
  id: "shared-config",
  watchers: [{ globPattern: { baseUri: LspUri.fromPath("/etc/acme"), pattern: "*.toml" } }],
});
if (Result.isSuccess(registration)) {
  const { method, params } = registration.success.register;
  // send after the client's `initialized`
}
```

* `LspWatchedFilesUnsupported.capability` is `"dynamicRegistration"`, or `"relativePatternSupport"` when a watcher has a base URI and the client takes string globs only.
