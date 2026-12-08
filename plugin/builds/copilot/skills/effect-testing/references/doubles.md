# Test doubles by service

The double to use for each service a test's `R` needs, or each kind of thing under test. A hand-written double
encodes only what its author remembered, so use the one named here. For anything not listed, grep the kit's construct
index with the router's command.

| Service in `R`, or thing under test | Use | From |
| --- | --- | --- |
| `FileSystem` | `MemoryFileSystem.layerWith(seed)` — never `FileSystem.layerNoop` or a `node:fs` stub | `@effected/memfs` ([memfs](./memfs.md)) |
| a program that must touch no file | `MemoryFileSystem.layerDying`: every member dies naming itself and its paths. Never `FileSystem.layerNoop({})`, whose `exists` answers `false`, whose `remove` succeeds and whose other members fail a catchable `NotFound` ([memfs](./memfs.md#recording-holding-and-forbidding-calls)) | `@effected/memfs` |
| one `FileSystem` call held mid-flight, to stage an interleaving | `MemoryFileSystem.gate({ path })` as that member's fault: `arrived`, then `release` runs the real member; `gate.peak`, `gate.arrivedWhileHolding` and `gate.calls` assert overlap, with each call forked `{ startImmediately: true }` ([memfs](./memfs.md#recording-holding-and-forbidding-calls)) | `@effected/memfs` |
| every `FileSystem` call recorded | `MemoryFileSystem.recorder()` and `layerSpied(recorder.spies)`, or `options.spies` on a memory volume | `@effected/memfs` |
| `Path` | `Path.layer` (POSIX) | `effect` |
| `ChildProcessSpawner` | `ScriptedSpawner.make(script)`: `{ layer, spawns }`. Under `@effected/git`'s live layer, script git's real stderr with the exit code (`fatal: Not a valid object name HEAD`, exit 128): the package classifies failures by stderr, so a bare exit code reads as a different error ([why](../../effected-packages/references/git.md#testing-machinery)) | `@effected/commands` |
| the processes git starts itself (hooks, helpers, submodules), which no spawner double sees | `GitFixture.recordSpawns(effect, { config })` over git's trace2 stream (`GIT_TRACE2_EVENT`) ([false-greens](./false-greens.md)) | `@effected/git/testing` |
| real `git` against local repositories, kept off the network | `GitFixture.layer` beside `Git.layer`: an isolated environment that allows only the `file` transport (`GIT_ALLOW_PROTOCOL=file`), so a remote derived by mistake fails `transport 'https' not allowed` instead of reaching a real host; widen it for one loopback suite with `GitFixture.runOptionsWith({ allowProtocol: ["file", "http"] })`. Code that runs `untrusted: true` refuses a fixture's `file://` origin: make the remote with `GitFixture.makeRemote(dir, files, { network: true })` and clone its `networkUrl` under `GitFixture.layerWith({ globalConfig: remote.globalConfig })`, which rewrites it to the fixture ([the detail](../../effected-packages/references/git.md#testing-machinery)) | `@effected/git/testing` |
| code under test that runs the real `Git` service (`Git.layer`) | `GitFixture.layerIsolated` beside `Git.layer` (needs `FileSystem`). `Git.layer` alone inherits the test process's environment, so its git reads the developer's global and system config and the default excludes and attributes files, and an `untracked` or `checkIgnore` answer, and any report stored from it, changes from machine to machine. The layer turns them off and gives git an empty scratch `HOME` and `XDG_CONFIG_HOME` it removes with its scope. For a counting double instead of real git, use `GitFixture.recorder().layerTest({ ... })`: typed stubs, every call recorded, no cast; `recorder({ members: [...] })` records only those. A git process the test starts itself takes `GitFixture.envOver(process.env)`, never `GitFixture.env` spread over `process.env`, which keeps a hook's `GIT_DIR` | `@effected/git/testing` |
| `HttpClient` | `HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body))))` in a `Layer.succeed(HttpClient.HttpClient, …)` | `effect/http` |
| `Config` reads | `ConfigProvider.fromUnknown({ KEY: "value" })` — never `process.env` ([env-seam](./env-seam.md)) | `effect` |
| `Clock`, `Schedule`, timeouts | `TestClock` (already installed by `it.effect`) | `effect/testing` |
| `Stdio` | `Stdio.layerTest({ … })` | `effect` |
| `Digest`, `Mac`, `Signature`, `SecureRandom` | the real layer, no double: `Digest.layerWebCrypto` (needs nothing), `Mac.layerWebCrypto` or `Signature.layerWebCrypto` with `Layer.provide(SecureRandom.layerWebCrypto)`, or `NodeCrypto.layerDigest` / `NodeCrypto.layer`. **`NodeServices.layer` provides no crypto service, `Digest` included** — only `ChildProcessSpawner`, `FileSystem`, `Path`, `Stdio` and `Terminal` — so a test or a standalone script that hashes composes `NodeCrypto.layerDigest` beside it | `effect/crypto`; `@effect/platform-node` |
| a `Store`, or an app on `@effected/app` | `Store.layerTest({ migrations })`; `AppTest.layer(options)` | `@effected/store`; `@effected/app/testing` |
| a CLI bin; an Ink screen | `CliTest`; `CliUiTest`, whose snapshot serializer is the one place a test uses `expect` ([CLIs](../../effect-cli-and-mcp/references/cli.md)) | `@effected/cli-kit/testing`; `@effected/cli-kit/ui/testing` |
| an MCP server; an LSP server | `McpHarness`, `McpProbe` ([MCP servers](../../effect-cli-and-mcp/references/mcp.md)); `LspProbe` | `@effected/mcp-kit/testing`; `@effected/lsp/testing` |
| the spans or metrics a program emits | `SpanCapture.run(effect)` or `SpanCapture.layer`; `MetricSnapshot.isolated`, `series`, `histogram` ([metrics](./metrics.md)) — never a hand-written `Tracer.make` | `@effected/plugin/testing` |
| a JWT or OIDC verifier | `TestIssuer` | `@effected/jwt/testing` |
| an action, the GitHub API, an SBOM signer | the doubles in [testing actions](../../actions/references/testing.md) | `@effected/github-actions`, `@effected/github` |
| a monorepo's own layering and packed installs | the repo-shape checks | `@effected/workspaces/testing` |

**Declare the package that ships a double in the `package.json` of the package whose tests import it**, as a
devDependency. In a workspace, a copy hoisted to the root resolves the import without one, so the suite passes locally
and breaks for anyone who installs that package alone, or after the root drops the hoisted copy. `SpanCapture` and
`MetricSnapshot` are the common case: add `@effected/plugin` to the testing package's `devDependencies`, beside its
own `effect`, because a capturing tracer sees only the program that runs on the same copy of `effect`
([plugin](../../effected-packages/references/plugin.md#test-helpers-effectedplugintesting)).
