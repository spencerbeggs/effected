// KIT EXTENSION (fault injection). The delegate-by-default wrapper behind
// `makeFaulty`, `layerFaulty` and `options.faults`: handlers run first, and a
// handler answering `undefined` delegates to the wrapped filesystem.

import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Predicate from "effect/Predicate";
import type {
	MemoryFileSystemCall,
	MemoryFileSystemFaultMethod,
	MemoryFileSystemFaults,
	MemoryFileSystemFaultsFactory,
	MemoryFileSystemFileFaults,
	MemoryFileSystemGate,
	MemoryFileSystemGateOptions,
	MemoryFileSystemInterleave,
	MemoryFileSystemInterleaveOptions,
	MemoryFileSystemMarker,
	MemoryFileSystemSpies,
	MemoryFileSystemTransientFault,
} from "../MemoryFileSystem.js";
import { callPaths, recordedMembers } from "./recorder.js";

// The armed form of a fault: per-method parameter and return typing is erased
// for storage in the method → handler map (a handler may return an Effect, a
// Stream, a Sink, or undefined); `wrapFaulty` restores it at each call site.
type ArmedHandler = (...args: ReadonlyArray<unknown>) => unknown;

const armFault = (fault: ArmedHandler | MemoryFileSystemTransientFault): ArmedHandler => {
	if (typeof fault === "function") {
		return fault as ArmedHandler;
	}
	let remaining = fault.times;
	return () => {
		if (remaining <= 0) {
			return undefined;
		}
		remaining -= 1;
		return Effect.fail(fault.error);
	};
};

/**
 * Throws a `RangeError` naming any fault key that is not a function-valued
 * member of `target`. A misspelled key would otherwise be ignored silently and
 * the test would pass without its fault ever firing — a wiring bug, surfaced at
 * construction like `failTimes`' invalid counts.
 */
export const assertKnownFaultKeys = (faults: object, target: object, subject: string): void => {
	const members = new Set(
		Object.keys(target).filter((key) => typeof (target as Record<string, unknown>)[key] === "function"),
	);
	const unknown = Object.keys(faults).filter((key) => !members.has(key));
	if (unknown.length > 0) {
		throw new RangeError(
			`${subject}: unknown fault key(s) ${unknown.map((key) => `"${key}"`).join(", ")}; expected one of ${[...members].sort().join(", ")}`,
		);
	}
};

// KIT EXTENSION (gated faults). A gate never replaces a call: it holds a
// matching execution (signal `arrived`, await `release`) and then runs the
// member it intercepts. Its hold budget (`times`) is counted per build, like
// `failTimes`; its two Deferreds belong to the gate value and are shared.
type ArmedGate = (method: MemoryFileSystemFaultMethod, args: ReadonlyArray<unknown>) => boolean;

const isGate = (fault: unknown): fault is MemoryFileSystemGate =>
	typeof fault === "object" && fault !== null && (fault as { _tag?: unknown })._tag === "MemoryFileSystemGate";

const isInterleave = (fault: unknown): fault is MemoryFileSystemInterleave =>
	typeof fault === "object" && fault !== null && (fault as { _tag?: unknown })._tag === "MemoryFileSystemInterleave";

const assertTimes = (subject: string, times: number | undefined): void => {
	if (times !== undefined && (!Number.isInteger(times) || times < 0)) {
		throw new RangeError(`${subject}: times must be a non-negative integer, got ${String(times)}`);
	}
};

// What a gate observes, shared by every build that registers it, like its
// Deferreds: the calls in flight through it and their peak, the calls parked
// at it now, and each call that arrived while one was parked.
interface GateTracker {
	calls: number;
	readonly callsByPath: Map<string, number>;
	inFlight: number;
	peak: number;
	holding: number;
	readonly arrivals: Array<MemoryFileSystemCall>;
}

// Keyed by the gate value, so a hand-built gate literal is tracked too.
const trackers = new WeakMap<MemoryFileSystemGate, GateTracker>();

const trackerOf = (gate: MemoryFileSystemGate): GateTracker => {
	let tracker = trackers.get(gate);
	if (tracker === undefined) {
		tracker = { calls: 0, callsByPath: new Map(), inFlight: 0, peak: 0, holding: 0, arrivals: [] };
		trackers.set(gate, tracker);
	}
	return tracker;
};

/** The gate `MemoryFileSystem.gate` returns; throws on an invalid `times`. */
export const makeGate = (options?: MemoryFileSystemGateOptions): MemoryFileSystemGate => {
	const times = options?.times;
	assertTimes("gate", times);
	const gate: MemoryFileSystemGate = {
		_tag: "MemoryFileSystemGate",
		arrived: Deferred.makeUnsafe<void>(),
		release: Deferred.makeUnsafe<void>(),
		path: options?.path,
		when: options?.when,
		times,
		get calls() {
			return trackerOf(gate).calls;
		},
		callsTo: (path) => trackerOf(gate).callsByPath.get(path) ?? 0,
		get peak() {
			return trackerOf(gate).peak;
		},
		get arrivedWhileHolding() {
			return trackerOf(gate).arrivals.slice();
		},
	};
	return gate;
};

// KIT EXTENSION (interleaved changes). An interleave never replaces a call: it
// runs a change of the test's own right before or after the member it
// intercepts, as another process could between two calls. Its budget is counted
// per build, like a gate's; `ran` belongs to the value and is shared.
const interleaveRuns = new WeakMap<MemoryFileSystemInterleave, { count: number }>();

const runsOf = (interleave: MemoryFileSystemInterleave): { count: number } => {
	let runs = interleaveRuns.get(interleave);
	if (runs === undefined) {
		runs = { count: 0 };
		interleaveRuns.set(interleave, runs);
	}
	return runs;
};

/** The change `MemoryFileSystem.interleave` returns; throws on an invalid `times`. */
export const makeInterleave = (
	run: MemoryFileSystemInterleave["run"],
	options?: MemoryFileSystemInterleaveOptions,
): MemoryFileSystemInterleave => {
	assertTimes("interleave", options?.times);
	const mark = options?.after?.mark ?? 1;
	if (!Number.isInteger(mark) || mark < 1) {
		throw new RangeError(`interleave: after.mark must be a positive integer, got ${String(mark)}`);
	}
	const nth = options?.nth ?? 1;
	if (!Number.isInteger(nth) || nth < 1) {
		throw new RangeError(`interleave: nth must be a positive integer, got ${String(nth)}`);
	}
	const interleave: MemoryFileSystemInterleave = {
		_tag: "MemoryFileSystemInterleave",
		run,
		at: options?.at ?? "before",
		path: options?.path,
		when: options?.when,
		nth,
		times: options?.times ?? 1,
		after: options?.after === undefined ? undefined : { marker: options.after.marker, mark },
		get ran() {
			return runsOf(interleave).count;
		},
	};
	return interleave;
};

/** The marker `MemoryFileSystem.marker` returns. */
export const makeMarker = (): MemoryFileSystemMarker => {
	let marks = 0;
	return {
		mark: () => {
			marks += 1;
		},
		get marks() {
			return marks;
		},
	};
};

/** One interleave as the fault of every member that answers an `Effect`, the derived ones left to the calls they make. */
export const onEveryCall = (interleave: MemoryFileSystemInterleave): MemoryFileSystemFaults =>
	Object.fromEntries(
		recordedMembers
			.filter((method) => !DERIVED.has(method) && method !== "watch")
			.map((method) => [method, interleave]),
	);

/**
 * Which calls a gate holds, or an interleave runs beside: at most `times` of those naming `path` that `when` accepts,
 * from the `nth` of them on. A call made before its marker has reached its mark is not counted.
 */
const armSelection = (
	gate: Pick<MemoryFileSystemGate, "path" | "when" | "times"> &
		Partial<Pick<MemoryFileSystemInterleave, "nth" | "after">>,
): ArmedGate => {
	let passing = (gate.nth ?? 1) - 1;
	let remaining = gate.times ?? Number.POSITIVE_INFINITY;
	return (method, args) => {
		if (remaining <= 0) return false;
		if (gate.after !== undefined && gate.after.marker.marks < gate.after.mark) return false;
		const paths = callPaths(method, args);
		if (gate.path !== undefined && !paths.includes(gate.path)) return false;
		if (gate.when !== undefined && !gate.when(paths, args)) return false;
		if (passing > 0) {
			passing -= 1;
			return false;
		}
		remaining -= 1;
		return true;
	};
};

// The members `FileSystem.make` derives from the core ones.
export type DerivedMember = "exists" | "glob" | "readFileString" | "sink" | "stream" | "writeFileString";

const DERIVED: ReadonlySet<string> = new Set<DerivedMember>([
	"exists",
	"glob",
	"readFileString",
	"sink",
	"stream",
	"writeFileString",
]);

export const wrapFaulty = (
	base: FileSystem.FileSystem,
	registration: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory,
	spies?: MemoryFileSystemSpies,
): FileSystem.FileSystem => {
	const faults = typeof registration === "function" ? registration(base) : registration;
	assertKnownFaultKeys(faults, base, "MemoryFileSystem faults");
	if (spies !== undefined) assertKnownFaultKeys(spies, base, "MemoryFileSystem spies");
	const armed = new Map<MemoryFileSystemFaultMethod, ArmedHandler>();
	const gates = new Map<
		MemoryFileSystemFaultMethod,
		{ readonly gate: MemoryFileSystemGate; readonly holds: ArmedGate; readonly tracker: GateTracker }
	>();
	const interleaves = new Map<
		MemoryFileSystemFaultMethod,
		{ readonly interleave: MemoryFileSystemInterleave; readonly matches: ArmedGate }
	>();
	// "The first call after the mark" is one call, whichever member it is, so one selection serves every member.
	const marked = new Map<MemoryFileSystemInterleave, ArmedGate>();
	const selectionOf = (interleave: MemoryFileSystemInterleave): ArmedGate => {
		const matches = marked.get(interleave) ?? armSelection(interleave);
		if (interleave.after !== undefined) marked.set(interleave, matches);
		return matches;
	};
	const assertEffectful = (method: MemoryFileSystemFaultMethod, what: string): void => {
		if (method === "stream" || method === "sink" || method === "watch") {
			throw new RangeError(
				`MemoryFileSystem faults: ${what} an Effect-returning member, and "${method}" is not one (stream and sink run through "open", which takes one)`,
			);
		}
	};
	for (const method of Object.keys(faults) as Array<MemoryFileSystemFaultMethod>) {
		const fault = faults[method];
		if (isInterleave(fault)) {
			assertEffectful(method, "an interleave runs beside");
			interleaves.set(method, { interleave: fault, matches: selectionOf(fault) });
		} else if (isGate(fault)) {
			assertEffectful(method, "a gate holds");
			gates.set(method, { gate: fault, holds: armSelection(fault), tracker: trackerOf(fault) });
		} else if (fault !== undefined) {
			armed.set(method, armFault(fault as ArmedHandler | MemoryFileSystemTransientFault));
		}
	}
	// KIT EXTENSION (spies): a spy runs first and its return value is
	// discarded, so it observes every call — one a fault then fails included —
	// and can never replace one. It rides the same interception, so it runs per
	// execution and propagates into derived members exactly as a fault does.
	for (const method of Object.keys(spies ?? {}) as Array<MemoryFileSystemFaultMethod>) {
		const spy = spies?.[method] as ArmedHandler | undefined;
		if (spy === undefined) continue;
		const fault = armed.get(method);
		armed.set(method, (...args) => {
			spy(...args);
			return fault?.(...args);
		});
	}
	// Effect-returning methods defer through Effect.suspend so each EXECUTION
	// re-consults its handler — a retried effect re-decides, which is what lets
	// failTimes count Effect.retry attempts rather than method invocations.
	const intercept = <Method extends MemoryFileSystemFaultMethod>(
		method: Method,
		target: FileSystem.FileSystem[Method],
	): FileSystem.FileSystem[Method] => {
		const handler = armed.get(method);
		const gated = gates.get(method);
		const interleaved = interleaves.get(method);
		if (handler === undefined && gated === undefined && interleaved === undefined) {
			return target;
		}
		const delegate = target as (...args: ReadonlyArray<unknown>) => Effect.Effect<unknown, unknown, unknown>;
		// A gate holds the real call; a spy beside it (in `handler`) runs first.
		const proceed = (args: ReadonlyArray<unknown>): Effect.Effect<unknown, unknown, unknown> => {
			if (interleaved !== undefined) {
				const { interleave, matches } = interleaved;
				if (!matches(method, args)) return delegate(...args);
				// A change that fails never staged the race, so it is a defect, not an answer of the filesystem.
				const change = Effect.suspend(() => interleave.run(base)).pipe(
					Effect.orDie,
					Effect.andThen(
						Effect.sync(() => {
							runsOf(interleave).count += 1;
						}),
					),
				);
				return interleave.at === "before"
					? Effect.andThen(change, () => delegate(...args))
					: Effect.result(delegate(...args)).pipe(
							Effect.tap(() => change),
							Effect.flatMap(Effect.fromResult),
						);
			}
			if (gated === undefined) return delegate(...args);
			const { gate, holds, tracker } = gated;
			// Every call reaching the gate counts toward `peak` from its arrival to
			// the end of the member it runs, held or not. acquireUseRelease counts it
			// out exactly when it was counted in, interruption included.
			const arrive = Effect.sync(() => {
				tracker.calls += 1;
				// A call naming one path twice (a rename onto itself) counts once toward it.
				for (const path of new Set(callPaths(method, args))) {
					tracker.callsByPath.set(path, (tracker.callsByPath.get(path) ?? 0) + 1);
				}
				if (tracker.holding > 0) {
					tracker.arrivals.push({ method, args, paths: callPaths(method, args) } as MemoryFileSystemCall);
				}
				tracker.inFlight += 1;
				tracker.peak = Math.max(tracker.peak, tracker.inFlight);
			});
			const leave = Effect.sync(() => {
				tracker.inFlight -= 1;
			});
			const run = Effect.suspend(() =>
				// An open gate holds nothing and signals nothing, and spends none of its `times`.
				Deferred.isDoneUnsafe(gate.release) || !holds(method, args)
					? delegate(...args)
					: Effect.acquireUseRelease(
							Effect.sync(() => {
								tracker.holding += 1;
							}),
							() => Deferred.succeed(gate.arrived, undefined).pipe(Effect.andThen(Deferred.await(gate.release))),
							() =>
								Effect.sync(() => {
									tracker.holding -= 1;
								}),
						).pipe(Effect.andThen(() => delegate(...args))),
			);
			return Effect.acquireUseRelease(
				arrive,
				() => run,
				() => leave,
			);
		};
		const intercepted = (...args: ReadonlyArray<unknown>) =>
			Effect.suspend(
				() => (handler?.(...args) as Effect.Effect<unknown, unknown, unknown> | undefined) ?? proceed(args),
			);
		return intercepted as FileSystem.FileSystem[Method];
	};
	// `stream`, `sink` and `watch` return Streams/Sinks — lazy by construction
	// — so their handlers are consulted when the method is called; the value
	// the handler returns (or the delegate's) carries its own per-run laziness.
	const interceptLazy = <Method extends "sink" | "stream" | "watch">(
		method: Method,
		target: FileSystem.FileSystem[Method],
	): FileSystem.FileSystem[Method] => {
		const handler = armed.get(method);
		if (handler === undefined) {
			return target;
		}
		const delegate = target as (...args: ReadonlyArray<unknown>) => unknown;
		const intercepted = (...args: ReadonlyArray<unknown>) => handler(...args) ?? delegate(...args);
		return intercepted as FileSystem.FileSystem[Method];
	};
	// Rebuilding through FileSystem.make re-derives `exists`, `glob`,
	// `readFileString`, `writeFileString`, `stream` and `sink` from the
	// intercepted core methods, so a fault registered on e.g. `readFile`,
	// `readDirectoryEntries` or `open` propagates coherently
	// into the members derived from it — exactly as an OS-level failure would.
	// The six derived members are destructured out of the spread so the
	// contract is explicit rather than relying on `make` to overwrite them.
	const {
		exists: _exists,
		glob: _glob,
		readFileString: _readFileString,
		sink: _sink,
		stream: _stream,
		writeFileString: _writeFileString,
		...primitives
	} = base;
	// Each object below is checked against a COMPLETE mapped type, so a member
	// core adds to `FileSystem` later fails the typecheck until it is wired
	// here — the `...primitives` spread would otherwise forward it untouched,
	// and faults and spies (the call recorder included) would never see it.
	const intercepted = {
		access: intercept("access", base.access),
		chmod: intercept("chmod", base.chmod),
		chown: intercept("chown", base.chown),
		copy: intercept("copy", base.copy),
		copyFile: intercept("copyFile", base.copyFile),
		link: intercept("link", base.link),
		lstat: intercept("lstat", base.lstat),
		makeDirectory: intercept("makeDirectory", base.makeDirectory),
		makeTempDirectory: intercept("makeTempDirectory", base.makeTempDirectory),
		makeTempDirectoryScoped: intercept("makeTempDirectoryScoped", base.makeTempDirectoryScoped),
		makeTempFile: intercept("makeTempFile", base.makeTempFile),
		makeTempFileScoped: intercept("makeTempFileScoped", base.makeTempFileScoped),
		open: intercept("open", base.open),
		readDirectory: intercept("readDirectory", base.readDirectory),
		readDirectoryEntries: intercept("readDirectoryEntries", base.readDirectoryEntries),
		readFile: intercept("readFile", base.readFile),
		readLink: intercept("readLink", base.readLink),
		realPath: intercept("realPath", base.realPath),
		remove: intercept("remove", base.remove),
		rename: intercept("rename", base.rename),
		stat: intercept("stat", base.stat),
		symlink: intercept("symlink", base.symlink),
		truncate: intercept("truncate", base.truncate),
		utimes: intercept("utimes", base.utimes),
		watch: interceptLazy("watch", base.watch),
		writeFile: intercept("writeFile", base.writeFile),
	} satisfies {
		readonly [Method in Exclude<MemoryFileSystemFaultMethod, DerivedMember>]: FileSystem.FileSystem[Method];
	};
	const core = FileSystem.make({ ...primitives, ...intercepted });
	const derived = {
		exists: intercept("exists", core.exists),
		glob: intercept("glob", core.glob),
		readFileString: intercept("readFileString", core.readFileString),
		sink: interceptLazy("sink", core.sink),
		stream: interceptLazy("stream", core.stream),
		writeFileString: intercept("writeFileString", core.writeFileString),
	} satisfies { readonly [Method in DerivedMember]: FileSystem.FileSystem[Method] };
	return { ...core, ...derived };
};

// KIT EXTENSION (file decoration). A `File` is commonly a class instance whose
// members live on its prototype (memfs's own is), so a spread copies none of
// them. This forwards every member by name, consulting a handler first; each
// member is intercepted on its own — the wrapped file's `writeAll` still
// calls its OWN `write`, never the decorated one.
const fileMethods = ["seek", "read", "readAlloc", "truncate", "write", "writeAll"] as const;
const fileMembers: ReadonlyArray<string> = [...fileMethods, "stat", "sync"];

export const wrapFile = (file: FileSystem.File, overrides: MemoryFileSystemFileFaults): FileSystem.File => {
	const unknown = Object.keys(overrides).filter((key) => !fileMembers.includes(key));
	if (unknown.length > 0) {
		throw new RangeError(
			`MemoryFileSystem.wrapFile: unknown override key(s) ${unknown.map((key) => `"${key}"`).join(", ")}; expected one of ${[...fileMembers].sort().join(", ")}`,
		);
	}
	const armed = new Map<string, ArmedHandler>();
	for (const [key, fault] of Object.entries(overrides)) {
		if (fault !== undefined) armed.set(key, armFault(fault as ArmedHandler | MemoryFileSystemTransientFault));
	}
	type Delegate = (...args: ReadonlyArray<unknown>) => Effect.Effect<unknown, unknown>;
	const method = (name: (typeof fileMethods)[number]) => {
		const handler = armed.get(name);
		const delegate = (...args: ReadonlyArray<unknown>) => (file[name] as Delegate).call(file, ...args);
		return handler === undefined
			? delegate
			: (...args: ReadonlyArray<unknown>) =>
					Effect.suspend(() => (handler(...args) as Effect.Effect<unknown, unknown> | undefined) ?? delegate(...args));
	};
	// `stat` and `sync` are Effect-valued members, read afresh on each access
	// (memfs's are getters), so the wrapper reads them lazily too.
	const property = (name: "stat" | "sync") => {
		const handler = armed.get(name);
		return handler === undefined
			? () => file[name]
			: () => Effect.suspend(() => (handler() as Effect.Effect<unknown, unknown> | undefined) ?? file[name]);
	};
	const stat = property("stat");
	const sync = property("sync");
	return {
		// Not a member of core's `File`, but the node adapter and memfs both carry the descriptor as `fd`, and code that
		// looks for it there would otherwise find none on a wrapped file.
		...(Predicate.hasProperty(file, "fd") ? { fd: file.fd } : undefined),
		[FileSystem.FileTypeId]: FileSystem.FileTypeId,
		get stat() {
			return stat() as FileSystem.File["stat"];
		},
		get sync() {
			return sync() as FileSystem.File["sync"];
		},
		seek: method("seek") as FileSystem.File["seek"],
		read: method("read") as FileSystem.File["read"],
		readAlloc: method("readAlloc") as FileSystem.File["readAlloc"],
		truncate: method("truncate") as FileSystem.File["truncate"],
		write: method("write") as FileSystem.File["write"],
		writeAll: method("writeAll") as FileSystem.File["writeAll"],
	};
};
