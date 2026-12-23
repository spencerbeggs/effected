# Server wiring: main.ts, the stdio boundary, protocols and crash guards

Loaded from [MCP servers](../mcp.md). Covers the complete `main.ts`, why `Stdio` is provided at the edge, `McpStdio`'s three pieces, protocol ordering, crash guards, and resolving a launched project directory.

## The complete `main.ts`

~~~ts
import { McpStdio, McpToolkit, ToolFailure } from "@effected/mcp-kit"
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeStdio from "@effect/platform-node/NodeStdio"
import { Effect, Layer, Schema } from "effect"
import { Tool, Toolkit } from "effect/ai"

class NotFound extends Schema.TaggedError<NotFound>()("NotFound", {
  ...ToolFailure.fields,
  id: Schema.String,
}) {}

const GetThing = Tool.make("get_thing", {
  description: "Fetch a thing by id.",
  parameters: Schema.Struct({ id: Schema.String }),
  success: Schema.Struct({ name: Schema.String }),
  failure: NotFound,
})

const MyTools = Toolkit.make(GetThing)

const MyHandlers = MyTools.toLayer({
  get_thing: ({ id }) =>
    id === "known"
      ? Effect.succeed({ name: "a known thing" })
      : Effect.fail(
          new NotFound({
            id,
            remediation: { hint: "List the ids first.", suggestedTool: "list_things" },
            message: ToolFailure.message(`No thing "${ToolFailure.truncate(id)}".`, {
              hint: "List the ids first.",
              suggestedTool: "list_things",
            }),
          }),
        ),
})

const ToolsLayer = McpToolkit.layer(MyTools).pipe(Layer.provide(MyHandlers))
const ServerLayer = McpStdio.layer({ name: "my-server", version: "1.0.0", registrations: ToolsLayer })

// The platform Stdio is the one service provided at the edge.
const Main = ServerLayer.pipe(Layer.provide(NodeStdio.layer))

NodeRuntime.runMain(McpStdio.launch(Main), { teardown: McpStdio.teardown })
~~~

`ServerLayer` is `Layer<McpServer, never, Stdio>`: it still requires `Stdio`, and `Main` supplies `NodeStdio.layer` from
`@effect/platform-node` just before launch, and leaving that line out fails
to typecheck. **Test `ServerLayer`, never `Main`**: `McpHarness.make` builds
its own queue-backed `Stdio`, and a `Stdio` the server already provides
internally would win over the harness's and talk to the real terminal.

## `McpStdio.layer`

`McpStdio.layer(options)` is `McpServer.layerStdio` (`layerStdio`) with
`LogToStderr` **merged** into its own output via `Layer.provideMerge`, and a
bad `protocols` list turned into a defect. Its output is `McpServer` (plus
the request-scope marker the transport discharges); it does **not** output
`McpServerClient`, because the stateless `v2026_07_28` revision in the
default protocol list has no client session — a handler reads the client's
details from `McpSchema.McpRequestContext` instead. Four consequences:

- **Pass the toolkit and handlers as `options.registrations`.** Core builds
  registrations before the server reads its first request, under
  `LogToStderr`, and `McpStdio.layer` is generic over the registration
  layer's types: a toolkit whose services are all provided gives
  `Layer<McpServer, never, Stdio>`. Providing `McpStdio.layer` to the
  toolkit (`ToolsLayer.pipe(Layer.provideMerge(McpStdio.layer(...)))`) also
  serves it and inherits the stderr routing. A sibling merged in beside it
  with `Layer.mergeAll` is neither: its build still logs through the default
  logger, which lands on stdout when nothing else has set `LogToStderr`, and
  core's `McpServer.toolkit` inside it requires `McpServer`.
- A registration's typed errors stay in the layer's error channel; only a
  `Cause.IllegalArgumentError` (the class core raises for a configuration
  mistake) dies.
- `LogToStderr` only reaches a logger that reads it: Effect's default logger
  and `Logger.consolePretty`. `Logger.consoleJson`, `Logger.consoleLogFmt`
  and `Logger.consoleStructured` are built with `Logger.withConsoleLog`,
  which writes through `console.log` whatever `LogToStderr` says (`effect`'s
  `Logger.ts` builds `consoleLogFmt`, `consoleStructured` and `consoleJson` on
  `withConsoleLog`, and the default logger, `defaultLogger` in `internal/effect.ts`,
  reads the reference too). Never install them in an MCP server: every log
  line lands on stdout, the wire. For JSON logs on stderr, install
  `Logger.layer([Logger.withConsoleError(Logger.formatJson)])`.
- A malformed `protocols` list — more than one stateless adapter — is the
  implementer's own defect: the layer turns the `IllegalArgumentError`
  core would otherwise raise into a die, since there is no way to recover
  from a static configuration mistake at runtime. `protocols` is typed
  `NonEmptyReadonlyArray`, so an empty list is a compile error, not a
  runtime one.

**Two stdio servers in one process: wrap each whole server bundle in
`Layer.fresh`.** `McpServer.layerStdio` builds a fresh stdio protocol on
every call, so each server reads its own `Stdio`. The tool registry,
`McpServer.McpServer.layer`, is still a module constant, and layers memoize
by reference. So two servers built through one memo map share one tool
registry: each lists both servers' tools. That happens when both are merged
into one graph, and also when the second is built or provided anywhere under
the first one's `Effect.provide`, since a nested `Layer.build` or
`Effect.provide` forks the memo map already in the fiber's context. The stdin
guard changes none of this.

`Layer.fresh(layer)` builds `layer` and everything under it through a new
memo map, so each bundle gets its own registry. Wrap
the **whole** bundle — the server with its `registrations` (or the toolkit
layers together with the server), and the `Stdio` too if it is per server:

~~~ts
const serverA = McpStdio.layer({
  name: "a",
  version: "1.0.0",
  registrations: McpToolkit.layer(ToolkitA).pipe(Layer.provide(HandlersA)),
})
const serverB = McpStdio.layer({
  name: "b",
  version: "1.0.0",
  registrations: McpToolkit.layer(ToolkitB).pipe(Layer.provide(HandlersB)),
})

const Both = Layer.mergeAll(
  Layer.fresh(serverA.pipe(Layer.provide(StdioA))),
  Layer.fresh(serverB.pipe(Layer.provide(StdioB))),
)
~~~

The trap is wrapping **only** `McpStdio.layer` (or `McpServer.layerStdio`)
in `Layer.fresh` and leaving the toolkit outside. The server then answers on
its own stdin but serves **no tools**, even when it is the only server: the
toolkit registers into the registry the outer memo map built, and the server
inside the fresh boundary built a second one nobody registers into. The
boundary goes around the toolkit and the server together, never between
them.

A nested server is separated the same way: build or provide the whole inner
bundle through `Layer.fresh`, or through `Effect.provide(layer, { local: true })`.
Its own `ManagedRuntime` or its own process also works. One server per
process, which is how an MCP client launches a stdio server, needs none of
this.

### Stdin guard

Core's own stdio decoder keeps serving past a line it cannot use and answers
most of them itself. A line that is not UTF-8, not JSON or over the 16 MiB cap
gets a `-32700` parse error; a JSON value that is no JSON-RPC message (`null`,
`{}`) gets `-32600`, and so does a request whose `id` is not a string or a safe
integer, or that lacks `"jsonrpc": "2.0"`; a line of spaces or tabs is skipped.
The one it leaves unanswered is an object whose `method` is not a string and
that has no `id`, which JSON-RPC 2.0 calls an Invalid Request (probed by
hand-wiring `McpServer.layerStdio`). Earlier Effect versions that
`@effected/mcp-kit` accepts get more of these wrong.

`McpStdio.layer` provides the server a `Stdio` wrapped by an internal
stdin-framing guard, so the replies are the same on every Effect version the
package accepts. It splits stdin into lines as bytes, decodes each as UTF-8,
strips a byte-order mark only at the start of the stream, and answers such a
line itself, on `stdout`, before core ever sees it:

- a line that is not UTF-8, not JSON or over the 16 MiB cap gets `{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}`,
  the over-cap case answered once, as soon as the held bytes pass the cap,
  discarding the rest of that line up to its newline, with nothing logged;
- a line of JSON whitespace is dropped, not answered;
- a line that is JSON but no JSON-RPC message core can handle gets
  `{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid Request"}}`
  and never reaches core: a value that is neither an object nor an array,
  an object whose `method` is not a string and whose `id` is absent or
  `null`, and an object with neither `method` nor `id`, which is neither a
  request nor a response. A request written in the same chunk after such a
  line is still answered.

A line whose `method` starts with `@effect/rpc/` is not special. Core
serves MCP with Effect's RPC control messages turned off, so
`{"jsonrpc":"2.0","method":"@effect/rpc/Eof"}` is an ordinary notification
it ignores, and such a request gets core's
`-32601` (`Method not found: @effect/rpc/Eof`), echoing its `id`. Neither
stops the server, and core writes no `@effect/rpc/Pong`.

Everything else goes to core, which handles it: an array gets core's own
`-32600` (it serves no batches), an object with an `id` and no `method` is a
response and gets no reply, and a request with an `id` is answered even when
its `method` is malformed (`-32602`).

Replies are matched by `id`, not by order: a guard reply can reach stdout
before core's answer to an earlier line.

The guard's own state — the held partial line — lives once per `Stdio`, not
per subscription, so it survives core re-subscribing to stdin. Hand-wiring
`McpServer.layerStdio` directly, without `McpStdio.layer`, keeps serving
through bad lines and answers all but the one named above.

~~~ts
import { unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { McpProcess } from "@effected/mcp-kit/testing"
import { Effect } from "effect"
import { ChildProcess } from "effect/process"

// A minimal server, written to disk so it can be spawned as a real process:
// this proves the guard over a real pipe, end to end.
const serverFile = join(import.meta.dirname, "mcp-guard-demo-server.mjs")
writeFileSync(
  serverFile,
  `
import { McpStdio, McpToolkit } from "@effected/mcp-kit"
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeStdio from "@effect/platform-node/NodeStdio"
import { Effect, Layer } from "effect"
import { Tool, Toolkit } from "effect/ai"

const Ping = Tool.make("ping", { description: "Liveness check.", parameters: Tool.EmptyParams })
const Tools = Toolkit.make(Ping)
const Handlers = Tools.toLayer({ ping: () => Effect.void })
const Main = McpToolkit.layer(Tools).pipe(
  Layer.provide(Handlers),
  Layer.provideMerge(McpStdio.layer({ name: "guard-demo", version: "0.0.0" })),
  Layer.provide(NodeStdio.layer),
)

NodeRuntime.runMain(McpStdio.launch(Main), { teardown: McpStdio.teardown })
`,
)

const program = Effect.gen(function* () {
  const server = yield* McpProcess.spawn(ChildProcess.make(process.execPath, [serverFile]))
  yield* server.handshake()
  // A bad line and a good one, written in the same chunk.
  yield* server.sendRaw('not json\n{"jsonrpc":"2.0","id":2,"method":"tools/list"}\n')
  const { response, seen } = yield* server.readUntilResponse(2)
  console.log("answered the bad line itself:", seen.some((f) => (f as { id: unknown }).id === null))
  console.log("kept serving after it:", Array.isArray((response.result as { tools: unknown }).tools))
}).pipe(Effect.scoped, Effect.provide(NodeServices.layer), Effect.timeout("5 seconds"))

await Effect.runPromise(program).finally(() => unlinkSync(serverFile))
~~~

Prints `answered the bad line itself: true` and `kept serving after it:
true` — the malformed line got its own `-32700` reply and the request written
after it in the same chunk was answered.

## `McpStdio.launch`

A bare `NodeRuntime.runMain(Layer.launch(Main).pipe(Effect.provideService(References.LogToStderr, true)))`
typechecks and serves — and still reports a launch failure on stdout. The
reason is where `runMain`'s own report happens: `Effect.tapCause`, attached
by `runMain` itself, **outside** anything the launched program provided
(`makeRunMain` in `Runtime.ts`). By the time that cause reaches the tap, the
`provideService` scope around the already-failed effect has closed and
`LogToStderr` is back to its ambient default, so `runMain`'s own
`Effect.logError` call writes through `console.log`.

`McpStdio.launch` fixes this from inside the effect, before `runMain` ever
sees it: it catches the cause, logs it itself while `LogToStderr` is
provided around the whole catch (not just the launched layer), then
re-raises marked `[Runtime.errorReported] = false` — so `runMain`'s later,
out-of-scope tap sees an already-reported failure and stays silent instead
of printing a second, malformed report onto the wire.

## `McpStdio.teardown`

A stdio server's session does not end by the program failing — it ends
because **stdin reaching EOF externally interrupts the main fiber**. A
`catchCause` wrapped around `Layer.launch` never sees this: an interrupt
skips every `catchCause`, so the cause reaches the runtime's own teardown
directly. Core annotates that EOF interrupt with `Runtime.InterruptExitCode`
`0`, so even the *default* teardown exits `0` for a clean client disconnect.
When a write to stdout fails, core logs the failure on stderr and annotates the
interrupt with `1`. Both teardowns keep that code, so a host does not read a
broken server as a clean stop.

`SIGINT` and `SIGTERM` are where the teardowns differ: `runMain` interrupts
the main fiber on either signal with no annotation, and the default teardown
reports `130` for an unannotated interrupt-only cause. `McpStdio.teardown`
maps a success, or an interrupt with no annotation, to `0`; everything else still goes
to `Runtime.defaultTeardown`. So a killed server reports `0` under
`McpStdio.teardown`, not the signal's own exit code.

Evidence: the complete `main.ts` snippet above, run with stdin `/dev/null`,
exits `0` with empty stdout — closing stdin immediately reproduces the EOF a
real client's disconnect produces.

Closing stdin while a request is still in flight does not drop it: the
server answers every request it has already read, then stops, and the
process exits `0`. `McpProcess.closeStdin` and `McpHarness.close` are both
`Queue.end`, never `Queue.shutdown`, so every frame already sent reaches the
server before the EOF does. The flip side: a request that never completes
keeps the server alive after EOF. In a test, `McpHarness.stop` interrupts the
server instead, failing every pending wait with `ServerStopped`.

## Protocol ordering

`McpStdio.protocols` is `[McpProtocol.v2026_07_28, v2025_11_25, v2025_06_18]`
— the stateless revision first, then the two newest stateful ones. The order
is load-bearing, not cosmetic, but it decides less than it looks like it
does: a request carrying `_meta` — `server/discover` included — is matched
against whichever adapter in the list recognizes it, in either order. What
the order actually decides is the **fallback** for a request with neither a
session nor `_meta`:

- **Stateless first** (the shipped order) answers that fallback case with
  `-32602 Invalid request metadata` from the stateless adapter.
- **Stateful first** answers it with `-32601` (method not found) for
  `server/discover` and `-32603` (internal error) for `tools/list`, since
  the stateful adapter tries to resolve a session that was never
  established.

Keep the stateless adapter first for the more specific, more diagnosable
error on that fallback path — not because ordering is required for a
`_meta`-carrying `server/discover` to be recognized at all.

- **Never reduce the list to one entry.** `initialize` only matches a
  *stateful* adapter — a stateless-only list refuses every client that opens
  with `initialize` instead of `server/discover`.
- **At most one stateless adapter** in the list; a second one fails the
  layer.

Do not assume every client opens with `initialize`: Claude Code has been
measured opening a stdio server with the stateless `server/discover`
instead. Correct any documentation, comment or test that says "clients send
`initialize` by default" — that claim does not hold for every real client.

## Server identity and instructions

Export the `instructions` string as its own named value so a test can assert
it verbatim rather than re-deriving it. `instructions` is surfaced in both
`initialize` and `server/discover` — write it once for both handshakes.
Capabilities are derived from what is actually registered (the tools and
resources on the server), never hand-declared separately from the
registration that would make them true.

## Crash guards

Node already exits `1` on its own for an uncaught exception or an unhandled
rejection with no listener — the guards below do not buy survival by
themselves, they buy a **custom** handler (a prefix on the message, a
process-specific policy) being in place in time to run before Node's default
behaviour does. That timing is the actual reason for the awkward shape: a
throw during evaluation of the server graph itself — a `Toolkit.make` call
that throws building a schema, a dynamic import that rejects — has to reach
*this* handler, not Node's default one, which only works if the guards are
registered **before** anything that could throw is even imported. A static
`import` at the top of the file runs before any code in the file does,
including a guard registration a few lines down — so the guards have to go
first, and everything that follows has to be a dynamic `import()`.

~~~ts
process.on("uncaughtException", (error) => {
  process.stderr.write(
    `server: uncaught exception: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  )
  process.exit(1)
})
process.on("unhandledRejection", (reason) => {
  process.stderr.write(
    `server: unhandled rejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}\n`,
  )
  process.exit(1)
})

// Do NOT "tidy" these into static imports at the top of the file: a throw
// during evaluation of the server graph itself must still reach the guards
// above, which only works if nothing here is imported before they run.
const { McpStdio } = await import("@effected/mcp-kit")
const NodeRuntime = await import("@effect/platform-node/NodeRuntime")
const NodeStdio = await import("@effect/platform-node/NodeStdio")
const { Layer } = await import("effect")

const Main = McpStdio.layer({ name: "guarded-server", version: "1.0.0" }).pipe(Layer.provide(NodeStdio.layer))

NodeRuntime.runMain(McpStdio.launch(Main), { teardown: McpStdio.teardown })
~~~

This skeleton is the **exit-always** policy: any uncaught exception or
unhandled rejection, at any point in the process's life, logs and exits `1`.

The other shipped policy is **survive-once-connected**, and it is not about
whether the server holds session-bound state *worth preserving* — it is
about whether any in-process mutable state *could be left half-written*.
Node's own guidance for `uncaughtException` is "do not resume normal
operation", because arbitrary in-process state may be corrupt; a server that
genuinely holds none — every call is a self-contained transaction against an
external store, nothing shared mutates across calls — can accept that
residual risk once a client is already relying on it, because the
alternative (silent process death mid-session, deregistering every tool from
that client) is strictly worse. Three parts, not one flag:

- **`unhandledRejection` never exits.** Anything reaching this handler
  originated outside a tool-call boundary (every in-flight call's own
  rejection is already caught) and has no caller waiting on it, so logging
  and continuing is safe regardless of connection state.
- **`uncaughtException` exits before the transport connects, and survives
  after.** Set a boolean flag once the whole server layer graph has finished
  building (a small `Layer.effectDiscard` tapped onto `Main` runs strictly
  after it, since `Layer.provide` builds its dependency to completion before
  the dependent) and exit only while that flag is still `false`.
- **Every startup step is awaited.** A rejected top-level `await` — a
  dynamic import that fails to resolve — does not reach `unhandledRejection`
  at all: Node routes it to `uncaughtException`, which still exits because
  the connected flag is `false`, and with no `uncaughtException` listener
  installed Node prints the error and exits `1` by itself. The rejection
  that slips through is one nobody awaits — a startup `import()` or setup
  promise left un-awaited drains to the `unhandledRejection` handler above,
  which never exits, so the process carries on with no server listening and
  exits `0` once its event loop drains. `await` every startup promise (or
  catch it and exit `1` yourself) so a startup failure takes the exiting
  path.

Choose **exit-always** when any in-process mutable state could be left
half-written; choose **survive-once-connected**, with all three parts
above, only when none can.

### `McpGuard.run` packages both policies

`@effected/mcp-kit/guard` ships the skeleton above as `McpGuard.run`. The
entrypoint has no static runtime import, so importing it statically is
safe; it registers both listeners, awaits `load()`, reports a rejected
`load()` as `startup failed` with exit `1`, then launches the returned layer
with `McpStdio.launch` and `McpStdio.teardown`. It owns the connected flag
too: `McpStdio.launch`'s `onReady` runs once the whole layer has built.

~~~ts
import { McpGuard } from "@effected/mcp-kit/guard"

await McpGuard.run({
  label: "guarded-server",
  host: process,
  // survive-once-connected; omit policy for exit-always
  policy: { onUncaught: "exitBeforeConnect", onRejection: "log" },
  load: async () => {
    const { McpStdio } = await import("@effected/mcp-kit")
    const NodeRuntime = await import("@effect/platform-node/NodeRuntime")
    const NodeStdio = await import("@effect/platform-node/NodeStdio")
    const { Layer } = await import("effect")
    const Main = McpStdio.layer({ name: "guarded-server", version: "1.0.0" }).pipe(Layer.provide(NodeStdio.layer))
    return { layer: Main, runMain: NodeRuntime.runMain }
  },
})
~~~

A server that exports telemetry also returns `beforeExit` from `load`: the guard runs it, bounded at 2 seconds, before a
crash exit, which skips every finalizer. Build both the server's telemetry layer and that `beforeExit` with
`McpTelemetry.make`, as [telemetry in an MCP server](../../../telemetry/references/mcp.md) shows.

Both policy fields default to `"exit"`. `injectCrash: { at, kind }` raises
an `"uncaughtException"` or an `"unhandledRejection"` for an end-to-end test
of the guards; wire it to an environment variable only the test sets, and
leave it unset everywhere else, where it does nothing. It is raised through
`host.emit` on a `setTimeout(0)` tick, never as a real throw, so a unit test
can pass a double of `McpGuardHost` (`on`, `emit`, `stderr`, `exit`) and
drive the same listener logic the real `process` runs; a double whose
`exit` throws makes `run` reject at `"load"` rather than hang.

- `at: "load"` raises it after both listeners are installed and before
  `load()` is called, and `load()` waits until the guard has handled it.
  The pre-connect half of the policy applies, so `"exitBeforeConnect"`
  exits 1; only `onRejection: "log"` goes on to load and serve. The report
  uses the guard's own formatter, since no `format` is loaded yet.
- `at: "connected"` raises it on a timer just after the server is serving,
  where `"exitBeforeConnect"` logs and keeps serving. **The report is
  asynchronous**: it lands on a later tick, possibly after the first
  responses the test reads, so a test that reads `stderrSoFar` once right
  after its `tools/list` response can see an empty buffer. Wait for it:

~~~ts
const stderr = yield* server.stderrUntil((text) => text.includes("[injected]"), { timeout: "5 seconds" })
~~~

  `McpProcess.stderrUntil` re-checks on every stderr chunk, fails
  `StreamEnded` if the child exits first and `TimedOut` at the real-time
  timeout, so run the test under `it.live`.

- `at: "signal"` raises it each time the process receives `SIGUSR2`
  (POSIX only), so the test picks the moment: make the tool call whose span
  should ship, then `yield* server.kill("SIGUSR2")` for a crash the policy
  exits on (an `unhandledRejection` under the default `onRejection`), and
  read the span from an `OtlpCollector`: the guard's `beforeExit` flushed
  it. `"connected"` fires before any request, so it can never show that
  flush. [Spawned processes](../../../effect-testing/references/spawned-processes.md)
  covers the collector and the child's environment.

Test both phases under the same `"exitBeforeConnect"` policy: exit 1 at
`"load"` and a handshake that still succeeds at `"connected"` is the pair
that proves the policy switches on the connect signal.

### Another transport: `ProcessGuard.run`

`McpGuard.run` is `ProcessGuard.run` from `@effected/kit/guard` with an
MCP launch in its `load`. A server on another transport, such as an LSP
over `vscode-languageserver`, takes the engine guard directly: same
listeners, policy, `startup failed` exit, `injectCrash` and formatter, and
the same import-free entrypoint, but it launches nothing. `load` receives a
control with `markConnected()` (the only thing that makes
`"exitBeforeConnect"` stop exiting) and `useFormat(fn)`:

~~~ts
import { ProcessGuard } from "@effected/kit/guard"

await ProcessGuard.run({
  label: "my-lsp",
  host: process,
  policy: { onUncaught: "exitBeforeConnect", onRejection: "exitBeforeConnect" },
  load: async (guard) => {
    const { startServer } = await import("./server.js")
    await startServer()
    guard.markConnected()
  },
})
~~~

The report lines are fixed (`<label>: uncaughtException (<origin>): …`,
`<label>: unhandledRejection: …`, `<label>: startup failed: …`); only
`label` is configurable.

## Project directory

Resolve a project directory once, in `main.ts`, from caller-supplied
`argv`/`env`/`cwd` — never by reading `process` anywhere else in the server.

**`argv` takes positional arguments only, never raw `process.argv.slice(2)`.**
`LaunchContext.projectDir` treats every non-empty `argv` entry as a
candidate, in order, so a flag is a directory to it. A plugin whose
`mcpServers` entry launches the server with `args: ["--stdio",
"${CLAUDE_PROJECT_DIR}"]` hands `main.ts` exactly that list, and an MCP
server has no command parser to strip the flag first:

~~~ts
import { LaunchContext } from "@effected/kit"

// The host launched: node server.js --stdio <project dir>
const args = process.argv.slice(2)
const keys = ["MY_TOOL_PROJECT_DIR", "CLAUDE_PROJECT_DIR"]

// WRONG: raw argv. "--stdio" is a non-empty candidate, so it wins.
const wrong = LaunchContext.projectDir({ argv: args, env: process.env, keys, cwd: process.cwd() })

// RIGHT: positionals only. Every flag is dropped before resolving.
const positionals = args.filter((arg) => !arg.startsWith("-"))
const right = LaunchContext.projectDir({ argv: positionals, env: process.env, keys, cwd: process.cwd() })

console.log(JSON.stringify({ wrong, right }))
~~~

Run as `server.js --stdio /work/project`, this prints
`{"wrong":"--stdio","right":"/work/project"}`: a server wired the wrong
way resolves every tool's paths against a directory named `--stdio`. With no
positional at all (`server.js --stdio`), `right` falls through to the `keys`
in order and then to `cwd`. The filter drops bare flags only — a flag that
takes a value (`--config a.json`) leaves its value behind as a positional.
When the launch arguments carry valued flags, or you do not control them,
pass the directory through an environment variable instead and resolve with
`argv: []` and the env `keys` alone:

~~~ts
import { LaunchContext } from "@effected/kit"

// The agent host left CLAUDE_PROJECT_DIR unsubstituted — a literal
// "${CLAUDE_PROJECT_DIR}" string, not an expanded path.
const env = { CLAUDE_PROJECT_DIR: "${CLAUDE_PROJECT_DIR}" }

const resolved = LaunchContext.projectDir({
  argv: [],
  env,
  keys: ["MY_TOOL_PROJECT_DIR", "CLAUDE_PROJECT_DIR"],
  cwd: process.cwd(),
})

console.log(resolved === process.cwd())
~~~

`LaunchContext.isUnsubstituted` is what makes this safe against an agent
host that leaves a template variable unexpanded: some hosts pass a literal
`${CLAUDE_PROJECT_DIR}` string through unsubstituted in some launch paths,
and `projectDir` treats that literal as unusable — trimmed-empty and
placeholder values are both skipped — falling through to the next `keys`
entry and finally to `cwd`, rather than resolving to the literal string
`"${CLAUDE_PROJECT_DIR}"` as a directory.

## Resources

Resource registration, the `mimeType` a read carries, and the URI-template `/` limit
have their own reference: [resources.md](./resources.md).
