# The live view: `CliUi.live`, `DocView` and `UiProvider`

Loaded from [CLIs](../cli.md). Covers drawing progress that updates in place while work runs: folding a stream of events into state, how runs start and end, logging without tearing the frame, ending the view without losing its tail, forwarding output the program did not write (`CliUi.routeStream`), hosting a view from code not built on Effect (`CliUi.liveDetached`), drawing the `Doc` IR inside Ink, and giving an Ink tree the kit did not mount the same theme. All of it lives behind `@effected/cli-kit/ui` and its optional peers `ink` and `react`.

## The shape

`CliUi.live(options)` → `Effect<LiveHandle<S>, never, Scope | CliTheme>`. It folds `events` into state in a fiber of the caller's scope and draws **runs**: a run begins at an `isStart` event and ends at an `isTerminal` one, whose frame is committed to the terminal (the view never clears it). Between runs nothing is drawn; the next run mounts afresh below. It is a view, not a screen: it mounts no input, so Ctrl-C stays the platform's SIGINT and closes the scope. `live` returns its handle **at once, before Ink loads** — Ink is loaded when a run first mounts, or when an owned run prints its final frame — and a `close` before any run mounted loads nothing. A host that is not an Effect program uses `CliUi.liveDetached` (below).

The JSX lives in a module of its own, so the command that uses the view imports no React until a run draws:

```tsx
// view.tsx: the only module that holds JSX
import { Doc, Status } from "@effected/cli-kit"
import { DocView } from "@effected/cli-kit/ui"
import type { ReactElement } from "react"

export interface State { readonly done: number; readonly failed: number }

export const renderView = (state: State): ReactElement => (
  <DocView
    doc={Doc.counts({
      layout: "inline",
      counters: [
        Doc.counter(Status.core, "success", { key: "ok", label: "passed", n: state.done - state.failed }),
        Doc.counter(Status.core, "failure", { key: "bad", label: "failed", n: state.failed }),
      ],
    })}
  />
)
```

```ts
// verify.ts: the command module, no JSX
import { CliUi } from "@effected/cli-kit/ui"
import { Console, Effect, PubSub } from "effect"
import type { State } from "./view.js"

type Event =
  | { readonly _tag: "RunStarted"; readonly files: number }
  | { readonly _tag: "FileDone"; readonly ok: boolean }
  | { readonly _tag: "RunEnded" }

const program = Effect.scoped(
  Effect.gen(function* () {
    const { renderView } = yield* Effect.promise(() => import("./view.js")) // render is synchronous: import first
    const pubsub = yield* PubSub.unbounded<Event>()
    const events = yield* PubSub.subscribe(pubsub) // subscribe before anything publishes

    const view = yield* CliUi.live<Event, State>({
      events,
      initial: { done: 0, failed: 0 },
      reduce: (state, event) =>
        event._tag === "RunStarted" ? { done: 0, failed: 0 }
        : event._tag === "FileDone" ? { done: state.done + 1, failed: state.failed + (event.ok ? 0 : 1) }
        : state,
      render: renderView,
      isStart: (event) => event._tag === "RunStarted",
      isTerminal: (event) => event._tag === "RunEnded",
    })

    yield* Effect.gen(function* () {
      yield* PubSub.publish(pubsub, { _tag: "RunStarted", files: 1 })
      yield* Console.log("checking a.ts") // lands above the frame
      yield* PubSub.publish(pubsub, { _tag: "FileDone", ok: true })
      yield* PubSub.publish(pubsub, { _tag: "RunEnded" })
    }).pipe(Effect.provideService(Console.Console, view.logConsole))

    yield* view.close // folds what is still queued, then ends the run
  }),
)
```

## `LiveOptions`

| Option | Meaning |
| --- | --- |
| `events` | a `PubSub.Subscription<E>` (the surest) or a `Stream<E>` |
| `initial`, `reduce(state, event)` | the fold; the kit never resets state, so a reducer that wants a fresh run resets it |
| `render(state, frame)` | the drawing, inside the kit's providers (`useTheme`, `useGlyphs`, `Styled`, `useTerminalSize` work). `frame` is `floor(now / tickMillis)`, so a spinner keeps turning |
| `isStart`, `isTerminal` | what begins and ends a run |
| `begins(event, before, after)` | optional: begin a run on something other than a start, for a program that joins a stream mid-run |
| `mode` | `"owned"` (default) or `"hosted"` (drawn inside a host such as a test reporter); they differ only when not interactive |
| `tickMillis` | redraw interval while a run is drawn, `80` by default; must be positive and finite |

`LiveHandle<S>` is `state`, `logConsole`, `printAbove`, `done` (completes when the events have ended and the last frame is committed; dies with what the view died of) and `close`.

## Subscribe first, then end without losing the tail

- **Pass the `PubSub.Subscription` itself, made before the first publish.** The view takes from it directly, so nothing published after the subscribe is missed. A stream is subscribed only on its first pull: `live` makes that pull before returning, so `Stream.fromPubSub` is subscribed in time, and so is a `Stream.merge` of it (merge starts both sides at once), but a stream that forks its upstream (`buffer`, a concurrent `flatMap`) subscribes later and loses what was published before.
- **End with `handle.close`** — it folds every message still queued in a subscription, ends the run as the events ending would, then waits for `done`. It is idempotent, and it dies as `done` dies (a `reduce` that threw, a stream that died), so a host that only calls `close` still sees the defect.
- **`PubSub.end(pubsub, last)` is lossless too**: the view folds the buffer, then `last` once. Make `last` an `isTerminal` event to commit the run with it.
- **`PubSub.shutdown` drops what the view has not taken**, and closing the caller's scope stops the fold at once: both lose a tail. Close first, then release the scope; a host outside Effect gets that order from `CliUi.liveDetached`'s `close` rather than writing it.

## Logging while drawn: `logConsole`

A line written to the terminal while a run is drawn tears the frame. `handle.logConsole` is a `Console` whose every method writes **above** the frame while a run is mounted (split to stdout and stderr as Node's console splits them), and straight to the stream otherwise. **`Console.Console` is the seam**: `CliLogger`, `CliLog` and `Effect.log*` all write through the fiber's `Console`, so providing `logConsole` around the work routes every log line correctly with no reference to the view. Output that bypasses Effect's `Console` (a library's own `process.stderr` writes) still tears the frame.

**A host forwarding output it did not write uses `handle.printAbove(stream, line)`, or `CliUi.routeStream` over it.** It is synchronous (callable from a Node stream's `write` callback) and returns `true` once the line went above a mounted frame, or `false` having written nothing: no frame is mounted before the first run, between runs, after `close`, in a degraded run, and never when the view is not interactive. Check and write are one step, so the answer is never stale about the frame; `true` means Ink took the line, which it drops while a render has suspended the terminal (`useApp().suspendTerminal`). Use it to capture a child process's stderr or a test runner's streams: on `false`, send the line wherever it would have gone anyway. There is deliberately no separate "is a frame mounted" query: one run could answer it and the line land after that run's unmount.

A `data` chunk is not a line: it can end mid-line. `CliUi.routeStream(original, printer, { stream, maxHeld?, carriageReturn?, onText? })` does the line work: its `writable` holds a partial line until its break (or `maxHeld`, 8192 characters by default), decodes UTF-8 across writes, offers each complete line to `printer` and writes a declined one to `original`, and flushes the held tail on `end()`. Hand it to a library in place of `process.stderr`, or pipe a child into it:

```ts
const routed = CliUi.routeStream(process.stderr, handle.printAbove, { stream: "stderr", carriageReturn: "last" })
child.stderr.pipe(routed.writable)
```

The `writable` reports the original's `isTTY`, `columns`, `rows` and colour-depth methods, so a library that sizes its output to the terminal still sees one. `route(false)` sends every write straight to `original` until turned back on; `flush()` offers the held text now. `printAbove` and `routeStream` write a line as given: a child's own cursor movements (a cursor-up, an erase-line) still tear the frame, because they move the cursor Ink repaints from. `carriageReturn: "last"` keeps only what a progress bar redrawn with `\r` would have shown; otherwise run the child with its progress output off.

## Hosting a view outside Effect: `CliUi.liveDetached`

A test runner's reporter, a bundler plugin or a build hook is not an Effect program, so it cannot hold a scope around `CliUi.live`. **`CliUi.liveDetached(options, env)` is that host**: it runs `CliUi.live` in a fiber and a scope of its own, under the `env` layer the host builds, and returns at once with Promises.

```ts
const view = CliUi.liveDetached(
  { ...viewOptions, events: pubsub }, // a PubSub is subscribed before liveDetached returns
  CliEnv.layer().pipe(Layer.provide(NodeServices.layer)),
)
const routed = CliUi.routeStream(process.stderr, view.printAbove, { stream: "stderr" })
// ...publish while the runner works
routed.flush()
await view.close() // folds the queued tail, commits the last run, then releases the scope
await Effect.runPromise(PubSub.shutdown(pubsub)) // only after close resolves
```

- **`events`** is a `PubSub` or a `Stream`. A `PubSub` is subscribed synchronously, in the view's own scope, so an event published right after the call is seen.
- **`render`** is the view, as for `CliUi.live`, or an `Effect` that makes it, run once under `env` before the view is set up, so a render that needs `CliLinks` or `TerminalEnv` reads the same build the view runs under instead of building the layer twice. `env` must provide what that effect reads. It may return a `CliUi.lazyView`.
- **`close()`** stops `printAbove` printing, awaits the setup, runs the handle's `close` (folding the subscription's queued tail and committing the last run), then closes the scope. It is idempotent and never rejects. **Shut the `PubSub` down only after it resolves.**
- **`exit`** says how the view ended: success, the failure it died of (a throwing `reduce`, a dying stream, a failed setup, a render effect that died), or an interrupt. `handle` rejects when setup failed; the rejection is handled, so a host that never awaits it sees no unhandled rejection.
- **`printAbove`** answers `false`, writing nothing, before setup, whenever no frame is mounted, and from the moment `close` is called: the host writes the line itself.

Inside an Effect program, use `CliUi.live` in a scope instead. A test gives `env` as `CliEnv.layerTest` with a `CliUiTest` session's layer.

## Not interactive: `owned` vs `hosted`

When `CliInteractive` is false (a pipe, a non-human audience, `TERM=dumb`), nothing is mounted. `owned` prints each run's final frame **once**, as a string at stdout's width, escape-free at colour `none` and for an agent; `hosted` prints nothing, its host having its own output. In that printed frame `useTerminalSize().rows` is `Infinity`, so a render must never allocate per row.

**Give an owned view a `final: (state) => Document` and a run that is not interactive never loads Ink, nor React through the kit.** (A view passed to `render` directly is imported with your module, React and all; pair `final` with `CliUi.lazyView` to keep React off those runs entirely. `lazyView` is optional: `render` still takes the view directly.) At each run's terminal event (or when the events end mid-run) the view prints `final(state)` **instead of** the Ink string, never both, once per run however many runs one handle sees (watch mode included: an event after a run's end that begins none prints nothing). It is rendered as `Doc.print` renders a document (`plain` for an agent, `ansi` for a person, `githubLog` under Actions, `Render.context("stdout")` when `CliRuntime.main`'s environment is there, no width limit otherwise) and written to the view's stdout (`UiStreams`), so `CliUiTest.live`'s `transcript` shows it. It need not match the Ink frame. An interactive run never calls it; a `final` that throws degrades that run (one warning, nothing printed). With `final` set, `render` is never called on a run that is not interactive, not even to build an unused string.

## Height, failures and the run's tick

- The frame is clipped to `rows - 1` (its content keeps its height and is clipped, never squeezed); the kit imposes no width.
- A render that throws **degrades** the run: it unmounts, logs one warning, and keeps folding; the last good frame stays. A throwing `reduce` unmounts and `done` dies.
- Each run's tick is a `Schedule.spaced(tickMillis)` in the run's own scope, so under `it.effect` a test moves it with `TestClock`.
- **The tick keeps the process alive.** Its timer is not unref'd, so while a run is drawn the process cannot exit until the run's terminal event or the scope's close.
- **A `CliUi.run` during a drawn run waits for the run to end** (one Ink mount at a time, process-wide), so a handler must not prompt in the middle of progress; a run between runs mounts at once.
- **Load the view lazily with `render: CliUi.lazyView(() => import("./view.js"))`**, the module's default export being the view `(state, frame) => ReactElement` (or resolve to the view itself, for a named export: `() => import("./views.js").then((module) => module.syncView)`): the module, and React with it, loads only when a run first draws with Ink (see `prompts-and-screens.md`, "Keeping React off the runs that never prompt"). A failed import degrades that run with one warning and the next run tries again; a load that resolves to no view (no function, no function as `default`: a named export, a CommonJS `default.default`, a typo resolving to `undefined`) is a deterministic programming error, kept for the view's life: one warning saying what it received and what `lazyView` expects, and no run draws or loads again (a view function carrying a `default` property is the view); the lazy render throws if anything but `CliUi.live` calls it first. Keep the `LiveOptions` in a module the view does not import (model, view importing the model, options importing both), or Biome's `noImportCycles` flags the lazy import back into the model.
- **Test the same view the handler runs.** Define the view's options minus `events` as one exported value, use it in the handler, and pass the same value to `CliUiTest.live` (see `testing-a-cli.md`); a test that rebuilds the options exercises a copy.

## Drawing documents and hosting trees

- **`DocView`** draws the `Doc` IR as Ink rows (`<DocView doc={document} />`, or one block), through the same renderer as the static output, so a live view and a static report show a document byte for byte alike. Without a `ctx` prop it builds a context from the tree's theme and terminal size; under GitHub Actions it neutralizes workflow commands. A link in the document is an OSC 8 hyperlink where `Doc.print` would write one: `CliEnv.layer` is around the mount, stdout supports hyperlinks and the audience is not an agent.
- **`UiProvider`** gives an Ink tree the kit did **not** mount (your own `render`, `renderToString`) the context `useTheme`, `useGlyphs`, `Styled` and `useTerminalSize` read. Take its value from `CliUi.context` (`Effect<UiContextValue, never, CliTheme>`): `<UiProvider value={value}>…</UiProvider>`. Pass `size` in the value when laying out at a width other than the process's stdout.
