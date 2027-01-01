// @module-tag e2e
// Real processes, through @effect/platform-node's real ChildProcessSpawner.
//
// Everything here exercises behavior a mocked spawner cannot reproduce: OS pipe
// backpressure, the platform backend's ENOENT mapping, and the unref/scope
// interaction that `Run.detach` rests on. Nothing here re-tests classification
// logic — that lives in the unit suite over a scripted spawner.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { SourceProcess, SpawnFaults } from "@effected/testing";
import { Cause, Deferred, Effect, Exit, Fiber, Option, Redacted, Schema, Sink, Stdio, Stream, Tracer } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as CommandError from "../../src/CommandError.js";
import * as Run from "../../src/Run.js";

/** The real platform services, built once for the file. */
const Platform = NodeServices.layer;

/** A program that detaches a child and has nothing left to do. */
const detachParent = fileURLToPath(new URL("./fixtures/detach-parent.ts", import.meta.url));

/** Runs a program against the real spawner. */
const live = <A, E>(program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>): Effect.Effect<A, E> =>
	Effect.provide(program, Platform) as Effect.Effect<A, E>;

/** `node -e "<script>"` — the one binary guaranteed to exist wherever these tests run. */
const node = (script: string) => ChildProcess.make(process.execPath, ["-e", script]);

/** A real (not virtual) pause; `Effect.sleep` would wait on the TestClock forever. */
const realDelay = (millis: number) => Effect.promise(() => new Promise((resolve) => setTimeout(resolve, millis)));

/** Whether a pid is still alive, without signalling it. */
const isAlive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

describe("Run against real processes", () => {
	it.effect("text captures stdout", () =>
		Effect.gen(function* () {
			const output = yield* live(Run.text(node("process.stdout.write('hello')")));
			assert.strictEqual(output, "hello");
		}),
	);

	it.effect("a real non-zero exit fails typed with the real code", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(live(Run.text(node("process.stderr.write('bad'); process.exit(3)"))));
			assert.instanceOf(error, CommandError.CommandFailedError);
			if (error instanceof CommandError.CommandFailedError) {
				assert.strictEqual(error.kind, "nonZero");
				assert.strictEqual(error.exitCode, 3);
				assert.include(error.stderr ?? "", "bad");
			}
		}),
	);

	it.effect("an absent executable maps to notFound", () =>
		// This pins PLATFORM-BACKEND behavior, not core's contract: the whole
		// "tool is absent" classification rests on the Node backend mapping ENOENT
		// to a NotFound SystemError. If a future backend changes that, every
		// availability answer in this package silently inverts — so it is tested
		// against a real spawn, not a fixture.
		Effect.gen(function* () {
			const error = yield* Effect.flip(live(Run.text(ChildProcess.make("effected-no-such-binary-xyz", []))));
			assert.instanceOf(error, CommandError.CommandFailedError);
			if (error instanceof CommandError.CommandFailedError) {
				assert.strictEqual(error.kind, "spawn");
				assert.isTrue(error.notFound, "ENOENT from a real spawn must classify as notFound");
			}
		}),
	);

	it.effect("succeeds answers false for an absent executable and true for a real one", () =>
		Effect.gen(function* () {
			assert.isFalse(yield* live(Run.succeeds(ChildProcess.make("effected-no-such-binary-xyz", []))));
			assert.isTrue(yield* live(Run.succeeds(node("process.exit(0)"))));
		}),
	);

	it.effect(
		"collect drains stdout and stderr concurrently under simultaneous backpressure on BOTH pipes",
		() =>
			// The single most important test in this file. Collecting the two
			// streams sequentially deadlocks the moment either OS pipe buffer
			// fills: the child blocks writing to a full pipe while the reader that
			// would drain it is still waiting on the other stream. A mock spawner
			// over in-memory streams CANNOT reproduce this, and a large-output-on-
			// one-stream case does not discriminate sequential from concurrent
			// collection — the pressure has to be on both at once.
			//
			// Do not delete this test. If `{ concurrency: "unbounded" }` in
			// `collectRaw` is ever relaxed, this hangs to the timeout below.
			Effect.gen(function* () {
				const script = [
					"const big = 'x'.repeat(1024 * 1024);",
					"process.stdout.write(big);",
					"process.stderr.write(big);",
					"process.stdout.write(big);",
					"process.stderr.write(big);",
				].join("");
				const output = yield* live(Run.collect(node(script)));
				assert.strictEqual(output.stdout.length, 2 * 1024 * 1024);
				assert.strictEqual(output.stderr.length, 2 * 1024 * 1024);
				assert.strictEqual(output.exitCode, 0);
			}),
		30_000,
	);

	it.effect(
		"exitCode and succeeds read both pipes to the exit, however far past the cap each one goes",
		() =>
			// The child exits only once both writes are flushed, so a reader that stopped at the cap would end it by EPIPE.
			Effect.gen(function* () {
				const script = [
					"const big = 'x'.repeat(1024 * 1024);",
					"process.stdout.write(big);",
					"process.stderr.write(big);",
				].join("");
				const options = { maxOutputBytes: 1024, timeout: "20 seconds" } as const;
				assert.isTrue(yield* live(Run.succeeds(node(script), options)));
				assert.strictEqual(yield* live(Run.exitCode(node(`${script}process.exitCode = 3;`), options)), 3);
			}),
		30_000,
	);

	it.effect(
		"bytes returns NULs and invalid UTF-8 verbatim, draining both pipes under backpressure",
		() =>
			// Run.bytes shares collect's concurrent drain: on a raw handle a stream
			// only moves while it is consumed, so the same both-pipes pressure that
			// pins collect pins this collector too.
			Effect.gen(function* () {
				const script = [
					"const big = Buffer.alloc(1024 * 1024, 0xff);",
					"process.stdout.write(Buffer.from([0, 0xc3, 0x28]));",
					"process.stderr.write(big);",
					"process.stdout.write(big);",
					"process.stderr.write(big);",
				].join("");
				const bytes = yield* live(Run.bytes(node(script)));
				assert.instanceOf(bytes, Uint8Array);
				assert.strictEqual(bytes.length, 3 + 1024 * 1024);
				assert.deepStrictEqual([...bytes.subarray(0, 4)], [0, 0xc3, 0x28, 0xff]);
			}),
		30_000,
	);

	it.effect.skipIf(process.platform === "win32")(
		'a child that kills itself with SIGKILL is "signaled", with what it wrote first',
		() =>
			// The shape the ask came from: `kill -KILL $$` in a shell. Core fails `exitCode` with a PlatformError on a
			// signal, so before `kind: "signaled"` this was indistinguishable from a binary that never started.
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					live(Run.collect(ChildProcess.make("sh", ["-c", "printf before; kill -KILL $$"]))),
				);
				if (!(error instanceof CommandError.CommandFailedError))
					return assert.fail(`expected CommandFailedError, got ${error}`);
				assert.strictEqual(error.kind, "signaled");
				assert.strictEqual(error.signal, "SIGKILL");
				assert.strictEqual(error.stdout, "before");
				assert.isUndefined(error.exitCode);
			}),
	);

	it.effect.skipIf(process.platform === "win32")(
		'a child that sends itself SIGTERM is "signaled" through Run.text and false through Run.succeeds',
		() =>
			Effect.gen(function* () {
				// The write callback holds the signal until the bytes are in the pipe, which is asynchronous on macOS.
				const selfTerm = node("process.stderr.write('bye', () => process.kill(process.pid, 'SIGTERM'))");
				const error = yield* Effect.flip(live(Run.text(selfTerm)));
				if (!(error instanceof CommandError.CommandFailedError))
					return assert.fail(`expected CommandFailedError, got ${error}`);
				assert.strictEqual(error.kind, "signaled");
				assert.strictEqual(error.signal, "SIGTERM");
				assert.strictEqual(error.stderr, "bye");
				assert.isFalse(yield* live(Run.succeeds(selfTerm)));
			}),
	);

	it.effect.skipIf(process.platform === "win32")(
		"a signalled child whose spawn scope also holds a dying finalizer stays classified, and out of the span",
		() =>
			Effect.gen(function* () {
				const marker = "MARKER-FROM-THE-CHILD";
				// The real spawner, wrapped so the spawn's scope holds one more finalizer, which dies as it closes.
				const dying = SpawnFaults.dyingFinalizer(Platform);
				const ended: Array<Tracer.NativeSpan> = [];
				const tracer = Tracer.make({
					span: (options) => {
						const span = new Tracer.NativeSpan(options);
						ended.push(span);
						return span;
					},
				});
				const exit = yield* Effect.exit(
					// The marker is split in the script, so only what the child printed holds it whole, never the arguments.
					Run.collect(ChildProcess.make("sh", ["-c", "printf %s%s MARKER- FROM-THE-CHILD; kill -KILL $$"])).pipe(
						Effect.provide(dying),
						Effect.withTracer(tracer),
					),
				);
				if (!Exit.isFailure(exit)) return assert.fail("expected the run to fail");
				const defects = exit.cause.reasons.flatMap((reason) => (Cause.isDieReason(reason) ? [reason.defect] : []));
				assert.include(defects, "finalizer defect");
				const classified = defects.find((defect) => defect instanceof CommandError.CommandFailedError);
				if (!(classified instanceof CommandError.CommandFailedError))
					return assert.fail("expected a classified defect");
				assert.strictEqual(classified.kind, "signaled");
				assert.strictEqual(classified.stdout, marker);
				const span = ended.find((candidate) => candidate.name === "effected.commands.Run.collect");
				if (span?.status._tag !== "Ended") return assert.fail("no ended Run.collect span");
				assert.notInclude(inspect(span.status.exit, { depth: null, showHidden: true }), marker);
				assert.notInclude(JSON.stringify(span.status.exit) ?? "", marker);
			}),
	);

	it.effect(
		"the same child with the caller interrupted while the scope closes: the stand-in in the span and the caller",
		() =>
			Effect.gen(function* () {
				const marker = "MARKER-FROM-THE-CHILD";
				// The dying finalizer holds at a gate while the scope closes, so the interruption is pending when it dies.
				const closing = yield* Deferred.make<void>();
				const release = yield* Deferred.make<void>();
				const dying = SpawnFaults.dyingFinalizer(Platform, {
					before: Effect.andThen(Deferred.succeed(closing, undefined), Deferred.await(release)),
				});
				const ended: Array<Tracer.NativeSpan> = [];
				const tracer = Tracer.make({
					span: (options) => {
						const span = new Tracer.NativeSpan(options);
						ended.push(span);
						return span;
					},
				});
				const fiber = yield* Effect.forkChild(
					Run.collect(ChildProcess.make("sh", ["-c", "printf %s%s MARKER- FROM-THE-CHILD; kill -KILL $$"])).pipe(
						Effect.provide(dying),
						Effect.withTracer(tracer),
					),
				);
				yield* Deferred.await(closing);
				fiber.interruptUnsafe();
				yield* Deferred.succeed(release, undefined);
				const exit = yield* Fiber.await(fiber);
				const span = ended.find((candidate) => candidate.name === "effected.commands.Run.collect");
				if (span?.status._tag !== "Ended") return assert.fail("no ended Run.collect span");
				for (const [label, ending] of [
					["caller", exit],
					["span", span.status.exit],
				] as const) {
					if (!Exit.isFailure(ending)) return assert.fail(`${label}: expected a failure`);
					assert.deepStrictEqual(
						ending.cause.reasons.map((reason) => reason._tag),
						["Die", "Die", "Interrupt"],
						label,
					);
					const standIn = ending.cause.reasons.flatMap((reason) =>
						Cause.isDieReason(reason) ? [reason.defect] : [],
					)[0];
					if (!(standIn instanceof CommandError.CommandFailedError))
						return assert.fail(`${label}: expected the stand-in`);
					assert.strictEqual(standIn.kind, "signaled", label);
					assert.isUndefined(standIn.stdout, label);
					assert.notInclude(inspect(ending, { depth: null, showHidden: true }), marker, label);
					assert.notInclude(JSON.stringify(ending) ?? "", marker, label);
					assert.notInclude(Cause.pretty(ending.cause), marker, label);
				}
			}),
	);

	it.effect('a missing binary and a bad cwd are "spawn", never "signaled"', () =>
		Effect.gen(function* () {
			const missing = yield* Effect.flip(live(Run.collect(ChildProcess.make("effected-no-such-binary-xyz", []))));
			if (!(missing instanceof CommandError.CommandFailedError)) return assert.fail("expected CommandFailedError");
			assert.strictEqual(missing.kind, "spawn");
			assert.isUndefined(missing.signal);
			const badCwd = yield* Effect.flip(
				live(
					Run.collect(
						ChildProcess.make(process.execPath, ["-e", "process.exit(0)"], { cwd: "/effected-no-such-directory-xyz" }),
					),
				),
			);
			if (!(badCwd instanceof CommandError.CommandFailedError)) return assert.fail("expected CommandFailedError");
			assert.strictEqual(badCwd.kind, "spawn");
			assert.isUndefined(badCwd.signal);
		}),
	);

	it.effect("json decodes real tool output through a schema", () =>
		Effect.gen(function* () {
			const parsed = yield* live(
				Run.json(node("process.stdout.write(JSON.stringify({ ok: true }))"), Schema.Struct({ ok: Schema.Boolean })),
			);
			assert.deepStrictEqual(parsed, { ok: true });
		}),
	);
});

describe("environment extension against a real spawn", () => {
	// One probe script serves both halves: it reports whether the child saw the
	// marker AND whether it saw a PATH. The pair is what discriminates — either
	// test alone would pass under the wrong env-resolution behavior.
	const probe =
		"process.stdout.write((process.env.EFFECTED_MARKER ?? 'no-marker') + ':' + (process.env.PATH ? 'has-path' : 'no-path'))";

	it.effect("Run.extendEnv gives the child the new variable WITHOUT losing the parent PATH", () =>
		Effect.gen(function* () {
			const output = yield* live(Run.text(node(probe).pipe(Run.extendEnv({ EFFECTED_MARKER: "x" }))));
			assert.strictEqual(output, "x:has-path");
		}),
	);

	it.effect("bare core setEnv strips the parent environment — the platform trap Run.extendEnv exists for", () =>
		// This empirically pins the resolveEnvironment behavior the combinator
		// compensates for: setEnv never sets extendEnv, so the child's WHOLE
		// environment is the one variable. The spawn itself still works because
		// `node` is invoked by absolute path, not through PATH lookup.
		Effect.gen(function* () {
			const output = yield* live(Run.text(node(probe).pipe(ChildProcess.setEnv({ EFFECTED_MARKER: "x" }))));
			assert.strictEqual(output, "x:no-path");
		}),
	);
});

describe("Run.setKillOptions against a real spawn", () => {
	it.live.skipIf(process.platform === "win32")(
		"a timeout with forceKillAfter ends a child that ignores SIGTERM, failing typed instead of hanging",
		() =>
			// The control is the same run without the combinator: core's default
			// kill is SIGTERM with no SIGKILL follow-up, so the scope's release waits
			// on this child forever and the test hangs to its vitest timeout.
			Effect.gen(function* () {
				const stubborn = node("process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);");
				const command = Run.setKillOptions(stubborn, { forceKillAfter: "300 millis" });
				const error = yield* Effect.flip(live(Run.collect(command, { timeout: "300 millis" })));
				assert.instanceOf(error, CommandError.CommandFailedError);
				if (error instanceof CommandError.CommandFailedError) assert.strictEqual(error.kind, "timeout");
			}),
		// The deadline is the assertion: without the forced kill the scope's release never returns.
		10_000,
	);
});

describe("Run.Options.killGrace against a real spawn", () => {
	// Every child here ends itself after two minutes, so a failing test leaves nothing running for good.
	const selfEnding = "setTimeout(() => process.exit(0), 120000);";

	it.live.skipIf(process.platform === "win32")(
		"a child that ignores SIGTERM is sent SIGKILL after the grace, and the error says so",
		() =>
			Effect.gen(function* () {
				const stubborn = node(`process.on('SIGTERM', () => {}); ${selfEnding}`);
				const error = yield* Effect.flip(live(Run.collect(stubborn, { timeout: "1 second", killGrace: "300 millis" })));
				assert.instanceOf(error, CommandError.CommandFailedError);
				if (error instanceof CommandError.CommandFailedError) {
					assert.strictEqual(error.kind, "timeout");
					assert.strictEqual(error.escalated, true);
					assert.strictEqual(error.signal, "SIGKILL");
				}
			}),
		// The control is the same run without killGrace: the trapped SIGTERM holds it until the child ends itself.
		10_000,
	);

	it.live.skipIf(process.platform === "win32")(
		"a child that ends on SIGTERM is not escalated",
		() =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					live(Run.collect(node(selfEnding), { timeout: "1 second", killGrace: "30 seconds" })),
				);
				assert.instanceOf(error, CommandError.CommandFailedError);
				if (error instanceof CommandError.CommandFailedError) {
					assert.strictEqual(error.kind, "timeout");
					assert.strictEqual(error.escalated, false);
					assert.strictEqual(error.signal, "SIGTERM");
				}
			}),
		10_000,
	);

	it.live.skipIf(process.platform === "win32")(
		"an explicit killGrace bounds an interruption from outside the run, with no timeout set",
		() =>
			Effect.gen(function* () {
				// The child traps SIGTERM, then prints its pid: the pid arriving through the tee is the sign the trap is set.
				const pid = yield* Deferred.make<number>();
				const tee = Stdio.layerTest({
					stdout: () =>
						Sink.forEachArray((chunks) =>
							Deferred.succeed(
								pid,
								Number(
									chunks.map((chunk) => (typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk))).join(""),
								),
							),
						),
				});
				const stubborn = node(
					`process.on('SIGTERM', () => {}); process.stdout.write(String(process.pid)); ${selfEnding}`,
				);
				const run = yield* Effect.forkChild(
					live(Run.collectTee(stubborn, { killGrace: "300 millis" }).pipe(Effect.provide(tee))),
				);
				const child = yield* Deferred.await(pid);
				assert.isTrue(isAlive(child));
				// The interrupt closes the run's scope; it returns once the spawner's release has ended the child, which
				// SIGTERM alone never does here. `Run` copied the grace onto the command as its `forceKillAfter`.
				yield* Fiber.interrupt(run);
				assert.isFalse(isAlive(child));
			}),
		// The deadline is the assertion. The control is the same run without killGrace: the release waits on the trapped
		// SIGTERM until the child ends itself, long after this timeout.
		10_000,
	);

	it.effect("a stream the command does not pipe is not captured, so it never counts toward the cap", () =>
		Effect.gen(function* () {
			// "ignore" and "inherit" both leave the handle's stream empty in the spawner.
			const loud = ChildProcess.make(process.execPath, ["-e", "process.stdout.write('x'.repeat(4096))"], {
				stdout: "ignore",
			});
			const output = yield* live(Run.collect(loud, { maxOutputBytes: 16 }));
			assert.strictEqual(output.stdout, "");
			assert.strictEqual(output.exitCode, 0);
		}),
	);
});

describe("Run.detach lifecycle", () => {
	it.effect(
		"an unref'd child SURVIVES its scope closing",
		() =>
			Effect.gen(function* () {
				// A child that would outlive the test if we leaked it — always reaped
				// below, whichever way the assertions go.
				const pid = yield* live(Run.detach(node("setTimeout(() => {}, 60_000)")));
				try {
					yield* realDelay(250);
					assert.isTrue(isAlive(Number(pid)), "detach must leave the child running after its scope closed");
				} finally {
					try {
						process.kill(Number(pid), "SIGKILL");
					} catch {
						// already gone
					}
				}
			}),
		15_000,
	);

	it.effect(
		"a child spawned WITHOUT unref is killed when its scope closes — the mirror case",
		() =>
			// Without this half, the test above could pass for the wrong reason: if
			// scope close never killed anything, "still alive" would prove nothing
			// about unref. This is what makes the pair discriminating.
			Effect.gen(function* () {
				const pid = yield* live(
					Effect.scoped(
						Effect.gen(function* () {
							const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
							const handle = yield* spawner.spawn(node("setTimeout(() => {}, 60_000)"));
							return handle.pid;
						}),
					),
				);
				yield* realDelay(250);
				assert.isFalse(isAlive(Number(pid)), "a referenced child must not survive its scope");
			}),
		15_000,
	);
});

describe("Run.detach and a stream the command leaves unset", () => {
	/** Kills `pid` if it still runs. */
	const reap = (pid: number) =>
		Effect.sync(() => {
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// already gone
			}
		});

	it.effect(
		"a child that writes past any pipe's buffer finishes, with nobody reading",
		() =>
			Effect.gen(function* () {
				const dir = yield* Effect.acquireRelease(
					Effect.sync(() => mkdtempSync(join(tmpdir(), "effected-detach-"))),
					(path) => Effect.sync(() => rmSync(path, { recursive: true, force: true })),
				);
				const marker = join(dir, "done");
				// The write is synchronous, so over a pipe nobody reads the child stops there and never writes its marker.
				const script = `const fs = require("node:fs"); fs.writeSync(1, "x".repeat(1 << 20)); fs.writeFileSync(${JSON.stringify(marker)}, "")`;
				yield* Effect.acquireRelease(live(Run.detach(node(script))), (pid) => reap(Number(pid)));
				// Bounded, so a blocked child fails the assertion rather than the test's deadline.
				for (let turn = 0; turn < 200 && !existsSync(marker); turn++) yield* realDelay(50);
				assert.isTrue(existsSync(marker), "the child never got past its write");
			}),
		30_000,
	);

	/** Whether the child `detach-parent.ts` detached is still alive once that program itself has ended. */
	const outlivesParent = (life: number, ...stdout: ReadonlyArray<string>) =>
		Effect.gen(function* () {
			const parent = yield* SourceProcess.run(detachParent, { args: [String(life), ...stdout] });
			assert.strictEqual(parent.exitCode, 0, parent.stderr);
			const pid = Number(parent.stdout.trim());
			assert.isAbove(pid, 0);
			const alive = isAlive(pid);
			yield* reap(pid);
			return alive;
		}).pipe(Effect.provide(Platform));

	it.effect(
		"the caller's program ends while the child still runs",
		() =>
			Effect.gen(function* () {
				// Held open by a pipe, the program would end only after the child had.
				assert.isTrue(yield* outlivesParent(15_000), "the program ended only once its detached child had");
			}),
		60_000,
	);

	it.effect(
		"a stream set to a pipe is still a pipe, and still holds the program open",
		() =>
			Effect.gen(function* () {
				assert.isFalse(yield* outlivesParent(1_000, "pipe"));
			}),
		60_000,
	);
});

describe("Run.detachSettled lifecycle", () => {
	it.live(
		"a child that outlasts the window survives it, unblocked by output nobody reads",
		() =>
			Effect.gen(function* () {
				// 1 MiB is past any pipe's buffer: over core's default pipe the write blocks and the child never exits.
				const loud = node("require('node:fs').writeSync(1, 'x'.repeat(1 << 20)); process.exit(0)");
				assert.isTrue(Option.isNone(yield* live(Run.detachSettled(loud, { settle: "10 seconds" }))));
				// A stream present but `undefined` is unset too, so it gets no pipe either.
				const unset = ChildProcess.make(
					process.execPath,
					["-e", "require('node:fs').writeSync(1, 'x'.repeat(1 << 20))"],
					{
						stdout: undefined,
					},
				);
				assert.isTrue(Option.isNone(yield* live(Run.detachSettled(unset, { settle: "10 seconds" }))));

				const answer = yield* live(Run.detachSettled(node("setTimeout(() => {}, 60_000)"), { settle: "100 millis" }));
				if (Option.isNone(answer)) return assert.fail("the child ended before the window passed");
				const pid = Number(answer.value);
				try {
					yield* realDelay(250);
					assert.isTrue(isAlive(pid), "the child must run on after the window");
				} finally {
					try {
						process.kill(pid, "SIGKILL");
					} catch {
						// already gone
					}
				}
			}),
		20_000,
	);

	// Under `it.effect` nothing advances the clock, so only the child's own exit can answer.
	it.effect("a child that starts and then fails is reported by its real exit code", () =>
		Effect.gen(function* () {
			const command = node("setTimeout(() => process.exit(3), 50)");
			const error = yield* Effect.flip(live(Run.detachSettled(command, { settle: "3 seconds" })));
			assert.strictEqual(error.kind, "nonZero");
			assert.strictEqual(error.exitCode, 3);
		}),
	);
});

describe("the arguments on a failed start's error", () => {
	// What the TSDoc of `Run.detach` and `Run.detachSettled` says: a plain argument is on the error, a `Redacted` is not.
	const missing = (args: ReadonlyArray<string | Redacted.Redacted<string>>) =>
		ChildProcess.make("no-such-executable-effected", args);
	type Start = (
		command: ChildProcess.Command,
	) => Effect.Effect<unknown, CommandError.CommandFailedError, ChildProcessSpawner.ChildProcessSpawner>;
	const members: ReadonlyArray<readonly [string, Start]> = [
		["detach", (command: ChildProcess.Command) => Run.detach(command)],
		["detachSettled", (command: ChildProcess.Command) => Run.detachSettled(command, { settle: "1 second" })],
	];
	for (const [name, run] of members) {
		it.effect(`Run.${name} holds a plain argument and never a Redacted one`, () =>
			Effect.gen(function* () {
				const plain = yield* Effect.flip(live(run(missing(["PLAIN-ARGUMENT"]))));
				assert.include(plain.message, "PLAIN-ARGUMENT");
				assert.include(inspect(plain.cause, { depth: null }), "PLAIN-ARGUMENT");
				const redacted = yield* Effect.flip(live(run(missing([Redacted.make("HIDDEN-ARGUMENT")]))));
				assert.notInclude(inspect(redacted, { depth: null, showHidden: true }), "HIDDEN-ARGUMENT");
				const piped = missing(["PLAIN-ARGUMENT"]).pipe(ChildProcess.pipeTo(missing(["PLAIN-ARGUMENT"])));
				const pipeline = yield* Effect.flip(live(run(piped)));
				assert.strictEqual(pipeline.command, "no-such-executable-effected | no-such-executable-effected");
				assert.notInclude(inspect(pipeline, { depth: null, showHidden: true }), "PLAIN-ARGUMENT");
			}),
		);
	}
});

describe("the bounded-stdout recipe on Run.collect", () => {
	// The shape of `Run.collect`'s `@example`: stdout read and bounded, stdin and stderr ignored.
	const limits = { maxOutputBytes: 1024, timeout: "30 seconds", killGrace: "2 seconds" } as const;
	const version = (file: string) =>
		Run.collect(ChildProcess.make(file, ["--version"], { stdin: "ignore", stderr: "ignore" }), limits).pipe(
			Effect.map((output) => (output.exitCode === 0 ? output.stdout.trim() : undefined)),
			Effect.catchTag("CommandFailedError", (error) => {
				switch (error.kind) {
					case "spawn":
					case "signaled":
					case "timeout":
						return Effect.succeed(undefined);
				}
			}),
		);

	it.effect("reads a real binary's version", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* live(version(process.execPath)), process.version);
			assert.isUndefined(yield* live(version("effected-no-such-binary-xyz")));
		}),
	);

	const bounded = (script: string) =>
		Run.collect(ChildProcess.make(process.execPath, ["-e", script], { stdin: "ignore", stderr: "ignore" }), limits);

	it.effect("an ignored stderr far past the cap is never counted", () =>
		Effect.gen(function* () {
			const output = yield* live(bounded("process.stderr.write('e'.repeat(65536)); process.stdout.write('v1.2.3')"));
			assert.strictEqual(output.stdout, "v1.2.3");
			assert.strictEqual(output.stderr, "");
		}),
	);

	it.effect("stdout past the cap fails tooLarge", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(live(bounded("process.stdout.write('x'.repeat(4096))")));
			assert.instanceOf(error, CommandError.CommandOutputError);
			assert.strictEqual(error.kind, "tooLarge");
		}),
	);
});

describe("Run.stream against real processes", () => {
	// Every child here ends itself after two minutes, so a failing test leaves nothing running for good.
	const selfEnding = "setTimeout(() => process.exit(0), 120000);";

	it.effect("emits every line, then fails nonZero with the real code", () =>
		Effect.gen(function* () {
			const seen: Array<string> = [];
			const error = yield* Effect.flip(
				live(
					Stream.runForEach(
						Run.stream(node("console.log('one'); console.log('two'); process.stderr.write('bad'); process.exit(3)")),
						(line) => Effect.sync(() => seen.push(line)),
					),
				),
			);
			assert.deepStrictEqual(seen, ["one", "two"]);
			assert.instanceOf(error, CommandError.CommandFailedError);
			if (error instanceof CommandError.CommandFailedError) {
				assert.strictEqual(error.kind, "nonZero");
				assert.strictEqual(error.exitCode, 3);
			}
		}),
	);

	it.effect.skipIf(process.platform === "win32")("a child that kills itself fails signaled", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				live(Stream.runDrain(Run.stream(node("console.log('one'); process.kill(process.pid, 'SIGKILL')")))),
			);
			assert.instanceOf(error, CommandError.CommandFailedError);
			if (error instanceof CommandError.CommandFailedError) {
				assert.strictEqual(error.kind, "signaled");
				assert.strictEqual(error.signal, "SIGKILL");
			}
		}),
	);

	it.effect("a line past maxLineBytes fails tooLarge however long the child keeps writing it", () =>
		Effect.gen(function* () {
			const endless = node(
				`const x = 'x'.repeat(65536); const write = () => process.stdout.write(x, write); write(); ${selfEnding}`,
			);
			const error = yield* Effect.flip(live(Stream.runDrain(Run.stream(endless, { maxLineBytes: 1024 * 1024 }))));
			assert.instanceOf(error, CommandError.CommandOutputError);
			assert.strictEqual(error.kind, "tooLarge");
		}),
	);

	it.live.skipIf(process.platform === "win32")(
		"a consumer that stops reading early leaves no child behind",
		() =>
			Effect.gen(function* () {
				const chatty = node(`console.log(process.pid); setInterval(() => console.log('tick'), 10); ${selfEnding}`);
				const first = yield* live(Stream.runCollect(Stream.take(Run.stream(chatty), 1)));
				const pid = Number([...first][0]);
				assert.isAbove(pid, 0);
				// The stream's close waited for the exit, so the child is gone by the time the stream returns.
				assert.isFalse(isAlive(pid));
			}),
		10_000,
	);

	it.live.skipIf(process.platform === "win32")(
		"an early stop sends SIGKILL to a child that ignores SIGTERM once the grace passes",
		() =>
			Effect.gen(function* () {
				const stubborn = node(
					`process.on('SIGTERM', () => {}); console.log(process.pid); setInterval(() => console.log('tick'), 10); ${selfEnding}`,
				);
				const first = yield* live(Stream.runCollect(Stream.take(Run.stream(stubborn, { killGrace: "300 millis" }), 1)));
				assert.isFalse(isAlive(Number([...first][0])));
			}),
		// The control is the same stream without killGrace: the trapped SIGTERM holds the close until the child ends itself.
		10_000,
	);

	it.live.skipIf(process.platform === "win32")(
		"a timeout stops a running child and fails timeout",
		() =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					live(Stream.runDrain(Run.stream(node(`console.log('up'); ${selfEnding}`), { timeout: "500 millis" }))),
				);
				assert.instanceOf(error, CommandError.CommandFailedError);
				if (error instanceof CommandError.CommandFailedError) {
					assert.strictEqual(error.kind, "timeout");
					assert.strictEqual(error.signal, "SIGTERM");
				}
			}),
		10_000,
	);
});
