import * as Equal from "effect/Equal";
import type * as Graph from "effect/Graph";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import { Atom, AtomRegistry } from "effect/reactivity";
import type {
	Change,
	CommitResult,
	Compute,
	Fact,
	FactGraph,
	Family,
	NodeOptions,
	Read,
	Recomputed,
	SnapshotNode,
	Source,
	SourceFamily,
	Watch,
} from "../FactGraph.js";
import { FactCycleError, FactError } from "./factError.js";
import type { UsageReason } from "./factGraphUsageError.js";
import { FactGraphUsageError } from "./factGraphUsageError.js";
import { buildSnapshot } from "./snapshot.js";

type Equals = (previous: unknown, next: unknown) => boolean;

/** The change `set` builds: the opaque {@link Change} plus the value it carries. */
interface ValuedChange extends Change {
	readonly value: unknown;
}

/** The cost of loop detection on one graph: the reachability walks made, and the nodes they visited in all. */
export interface WalkStats {
	readonly walks: number;
	readonly visits: number;
}

interface SourceRecord {
	readonly kind: "source";
	readonly name: string;
	readonly key: string | undefined;
	readonly atom: Atom.Writable<unknown, unknown>;
	readonly equals: Equals;
	revision: number;
	/** Ends the graph's own hold on the source's node: what lets the registry drop it once `removeSource` has run. */
	readonly release: () => void;
	/** A source-family member's way out of its family, run by `removeSource`; a plain source has none. */
	drop?: () => void;
	/** Set by `removeSource`: every use of the handle is then a defect. */
	removed: boolean;
}

interface FactRecord {
	readonly kind: "fact";
	readonly name: string;
	readonly key: string | undefined;
	/** Holds a `Result<A, FactError>`: a compute that threw is a failure value, never an exception. */
	readonly atom: Atom.Atom<Result.Result<unknown, FactError>>;
	/** The graph's revision clock at the last compute that gave a result unequal to the one before: `0` until the first. */
	revision: number;
	/** The result of the last compute, which the next one is compared with; `undefined` before the first. */
	last: Result.Result<unknown, FactError> | undefined;
	/** A family member's way out of its family, for `removeSource`; a plain fact has none and cannot be released. */
	drop?: () => void;
	/** Set when `removeSource` released the member with its source: every use of the handle is then a defect. */
	removed: boolean;
	/**
	 * Set when the member left its family (`family.remove`, or `removeSource` releasing it). Its node can stay in the
	 * registry, still reading what it read, until the registry's next scheduler turn: `removeSource` does not count
	 * such a node as a reader that is still there.
	 */
	dropped: boolean;
	/** Whether the last outcome is a cycle failure: such a fact looks for a loop at every read, see `read`. */
	looped: boolean;
	/** Set by `retire`: the node holds its last value and reads nothing, so a read of it must build it again first. */
	retired: boolean;
}

/** Sets a source to a value, for a commit. */
export const set = <A>(source: Source<A>, value: A): Change => ({ source, value }) as ValuedChange;

/** `FactGraph.label`: a node's name, and its family key in brackets when it has one. */
export const labelOf = ({ name, key }: { readonly name: string; readonly key?: string | undefined }): string =>
	key === undefined ? name : `${name}[${key}]`;

/** Built at run time: a bundler may print a spelled NUL in a template as a raw byte. */
const NUL = String.fromCodePoint(0);

/**
 * `FactGraph.nodeId`: what a watch tells a node by. A source is its label, which the graph keeps unique among names. A
 * family's fact is its name and key around a NUL, because its label can be a plain node's name too.
 */
export const nodeIdOf = (node: {
	readonly kind: "source" | "fact";
	readonly name: string;
	readonly key?: string | undefined;
}): string => (node.kind === "source" || node.key === undefined ? labelOf(node) : `${node.name}${NUL}${node.key}`);

const defaultEquals: Equals = (previous, next) => Equal.equals(previous, next);

/**
 * A node's own equality, or `Equal.equals`, with `A` erased the way the atoms hold it. A throw counts as "not equal":
 * upstream would leave the old value in place or fail the read or the write, depending on its version.
 */
const equalsOf =
	<A>(options: NodeOptions<A> | undefined): Equals =>
	(previous, next) => {
		try {
			return ((options?.equals ?? defaultEquals) as Equals)(previous, next);
		} catch {
			return false;
		}
	};

/**
 * Two successes compare by the fact's equality. Two failures are equal when they are the same object, or when both are
 * cycles: a loop is found from more than one fact, and facts that chase each other round it with different cycle
 * failures would never settle, where one that is already failed with a cycle has nothing new to tell its dependents.
 * A cycle failure's `fact` and `path` therefore name a loop the fact was found in, possibly an earlier one: they are
 * diagnostic only, and a caller must not branch on them.
 */
const resultEquals =
	(equals: Equals) =>
	(previous: Result.Result<unknown, FactError>, next: Result.Result<unknown, FactError>): boolean => {
		if (previous._tag === "Success") return next._tag === "Success" && equals(previous.success, next.success);
		if (next._tag !== "Failure") return false;
		return (
			previous.failure === next.failure ||
			(previous.failure.cause instanceof FactCycleError && next.failure.cause instanceof FactCycleError)
		);
	};

/**
 * One compute in progress. `failure` is the root failure the graph itself raised inside it (a failed dependency, a
 * cycle, a usage error): the compute is failed with it even when its own code catches the throw.
 */
interface Frame {
	readonly record: FactRecord;
	/** The graph the compute belongs to: a call on another graph from inside it is refused. */
	readonly owner: object;
	failure: FactError | undefined;
}

/**
 * The most times one fact's compute may run inside one outermost call (`get`, `commit`, `family.get`, or the settle
 * that follows one). Past it the fact does not run its function: it is failed with a `FactCycleError` whose path is its own
 * label (its name, and its key in brackets for a family member). A safety net, not the detection mechanism: it exists so
 * that a loop detection missed ends in a value instead of a hang, whatever order the registry rebuilds in. An acyclic
 * graph can reach it too, where a fact reads a long chain from its far end and is rebuilt once per link. The settle
 * evaluates the fact again, so it ends with its real value there, and recovers when the loop is broken elsewhere.
 */
export const MAX_RECOMPUTES = 64;

// Module-level, shared by every graph: `Atom.batch` and a running compute are process-wide, so a fact on one graph
// that reaches into another graph is caught too. Both are restored in `finally`, so a throw never poisons the process.
let committing = false;
/** The computes in progress, outermost first: the cycle path, and "a compute is running" for `get` and `commit`. */
const computing: Array<Frame> = [];
/** The records of `computing`, kept in step with it: the constant-time test that a read closes a cycle. */
const computingRecords = new Set<FactRecord>();

/** Options of {@link makeGraph}, for this package's own tests. */
export interface MakeOptions {
	/** Turns the reachability walk off (default on). For tests that need the recompute bound to be what ends a loop. */
	readonly loopWalk?: boolean;
}

/** Makes an empty graph over its own registry, with the cost counter its tests read. */
export const makeGraph = (
	options?: MakeOptions,
): { readonly graph: FactGraph; readonly walkStats: () => WalkStats } => {
	const walkEnabled = options?.loopWalk !== false;
	const registry = AtomRegistry.make();
	/** Identifies this graph on the frames of its computes. */
	const owner = {};
	const names = new Set<string>();
	/** The record of each handle this graph issued. Kept apart from `byAtom` so that a handle lookup never accepts an atom. */
	const records = new WeakMap<object, SourceRecord | FactRecord>();
	/** The record of each atom this graph declared, for the snapshot: a registry node whose atom is not here is not ours. */
	const byAtom = new WeakMap<object, SourceRecord | FactRecord>();
	/** The one place a node is entered in both maps, so a new kind of node cannot be left out of the snapshot. */
	const register = (handle: object, record: SourceRecord | FactRecord): void => {
		records.set(handle, record);
		byAtom.set(record.atom, record);
	};
	let buffer: Array<Recomputed> = [];
	/** The open watches, each with the ids it has not given out yet. A `Set` keeps them once each, in the order noted. */
	const watches = new Set<Set<string>>();
	/** Notes on every open watch that a node's revision moved, or that the node was released. */
	const moved = (record: SourceRecord | FactRecord): void => {
		if (watches.size === 0) return;
		const id = nodeIdOf(record);
		for (const pending of watches) pending.add(id);
	};
	/**
	 * The one counter every revision is drawn from. A node's revision is the value of this clock at its last change, so
	 * a number is never repeated across the graph: a member released and built afresh cannot reproduce a revision its
	 * earlier lifetime held.
	 */
	let revisionClock = 0;
	let disposed = false;

	/** The facts that closed a cycle since the last settle: they hold no dependency on the fact they tried to read. */
	const closers = new Set<FactRecord>();
	let settling = false;
	/** The members that left their family and may still have a node: what {@link sweep} looks through. */
	const lingering = new Set<FactRecord>();
	/** The members being let go of by {@link retire}: each gives up its reads and keeps its value. */
	let retiring: ReadonlySet<FactRecord> | undefined;
	let walks = 0;
	let visits = 0;
	/** How often each fact has computed inside the outermost call in progress; see {@link MAX_RECOMPUTES}. */
	const callRuns = new Map<FactRecord, number>();
	let depth = 0;
	/** Runs `body` as part of a call on this graph; the outermost one starts every fact's run count from zero. */
	const call = <T>(body: () => T): T => {
		if (depth++ === 0) callRuns.clear();
		try {
			return body();
		} finally {
			depth--;
		}
	};

	// Annotated, not inferred: TypeScript narrows after a call only when the callee's type is written out.
	const usage: (reason: UsageReason, detail: string) => never = (reason, detail) => {
		const error = new FactGraphUsageError({ reason, detail, message: `${reason}: ${detail}` });
		const frame = computing[computing.length - 1];
		if (frame !== undefined) {
			frame.failure ??= new FactError({ fact: frame.record.name, key: frame.record.key, cause: error });
		}
		throw error;
	};
	const live = (): void => {
		if (disposed) usage("disposed", "the graph was disposed");
	};
	/** Refuses a call that reads without recording a dependency, or swaps a commit's buffer, inside a compute. */
	const outsideCompute = (call: string, why: string): void => {
		if (computing.length > 0)
			usage("get-inside-compute", `${call} was called inside a fact's compute function; ${why}`);
	};
	/** Refuses a call that changes the graph inside a compute: the running batch would not see the change whole. */
	const notInCompute = (call: string): void => {
		if (computing.length > 0) usage("nested-commit", `${call} was called inside a fact's compute function`);
	};
	/** The compute in progress, refusing `call` when it belongs to another graph. */
	const ownCompute = (call: string): Frame | undefined => {
		const top = computing[computing.length - 1];
		if (top !== undefined && top.owner !== owner) {
			usage("get-inside-compute", `${call} was called inside another graph's compute function`);
		}
		return top;
	};
	const claim = (name: string): void => {
		live();
		if (names.has(name)) usage("duplicate-name", `a node named "${name}" already exists`);
		names.add(name);
	};
	const recordOf = (node: object): SourceRecord | FactRecord => {
		const record = records.get(node);
		if (record === undefined) usage("foreign-node", "the node was not declared on this graph");
		if (record.removed) {
			usage(
				"removed",
				record.kind === "source"
					? `the source "${record.name}" was removed`
					: `the fact "${labelOf(record)}" was released with the source it read`,
			);
		}
		return record;
	};
	const sourceOf = (node: object): SourceRecord => {
		const record = recordOf(node);
		if (record.kind !== "source") usage("foreign-node", `"${record.name}" is not a source`);
		return record;
	};

	/** Builds one source: a plain one (no key) or one member of a family, which claims its label, `name[key]`. */
	const buildSource = <A>(
		name: string,
		key: string | undefined,
		initial: A,
		options: NodeOptions<A> | undefined,
	): Source<A> => {
		claim(labelOf({ name, key }));
		const equals = equalsOf(options);
		// Not Atom.make: it reads a function value as a read function and an Effect as asynchronous.
		const atom = Atom.withEquality(equals)(
			Atom.writable<unknown, unknown>(
				() => initial,
				(ctx, value) => ctx.setSelf(value),
			),
		);
		// Held by a mount, not `keepAlive`: a kept-alive node can never leave the registry, and `removeSource` ends this hold.
		const release = registry.mount(atom);
		const handle: Source<A> = { kind: "source", name, key };
		const record: SourceRecord = { kind: "source", name, key, atom, equals, revision: 0, release, removed: false };
		register(handle, record);
		return handle;
	};

	const source = <A>(name: string, initial: A, options?: NodeOptions<A>): Source<A> =>
		buildSource(name, undefined, initial, options);

	/** Whether anything reads `record` now: a fact nothing reads cannot close a loop. */
	const hasDependents = (record: FactRecord): boolean => (registry.getNodes().get(record.atom)?.children.size ?? 0) > 0;

	/**
	 * Whether a read of `target` by `reader` adds an edge that could close a loop the compute stack cannot see: the
	 * reader has dependents, the target has been computed, and the registry does not hold the edge yet. A steady-state
	 * recompute, a first computation and a fact nothing reads all answer false, so they never pay for a walk.
	 */
	const edgeIsNew = (reader: FactRecord, target: FactRecord): boolean => {
		const nodes = registry.getNodes();
		const readerNode = nodes.get(reader.atom);
		if (readerNode === undefined || readerNode.children.size === 0) return false;
		const targetNode = nodes.get(target.atom);
		if (targetNode === undefined || targetNode.currentState() === "uninitialized") return false;
		return !readerNode.parents.has(targetNode);
	};

	/**
	 * The cycle path `[reader, target, …, reader]` when `target` already depends on `reader` through the registry's
	 * edges, else `undefined`. A breadth-first walk up the parents of `target`, run only after the read has recorded the
	 * new edge. Conservative: a stale node keeps the parents of its last build, so it can report a loop that a rebuild
	 * in the same flush is about to drop (`settle` heals that), and it never misses one.
	 */
	const loopThrough = (reader: FactRecord, target: FactRecord): ReadonlyArray<string> | undefined => {
		if (!walkEnabled) return undefined;
		const nodes = registry.getNodes();
		const readerNode = nodes.get(reader.atom);
		const targetNode = nodes.get(target.atom);
		if (readerNode === undefined || targetNode === undefined) return undefined;
		walks++;
		/** For each node reached, the node it was reached from: the way back to `target`. */
		const via = new Map<AtomRegistry.Node<unknown>, AtomRegistry.Node<unknown> | undefined>([[targetNode, undefined]]);
		const queue: Array<AtomRegistry.Node<unknown>> = [targetNode];
		for (let index = 0; index < queue.length; index++) {
			const node = queue[index] as AtomRegistry.Node<unknown>;
			visits++;
			if (node === readerNode) {
				const chain: Array<string> = [];
				for (let at: AtomRegistry.Node<unknown> | undefined = node; at !== undefined; at = via.get(at)) {
					const found = byAtom.get(at.atom);
					chain.push(found === undefined ? "?" : labelOf(found));
				}
				return [labelOf(reader), ...chain.reverse()];
			}
			for (const parent of node.parents) {
				if (via.has(parent)) continue;
				via.set(parent, node);
				queue.push(parent);
			}
		}
		return undefined;
	};

	/**
	 * Lets go of `record` when nothing but members that left their families can reach it: each of them keeps its value
	 * and gives up its reads. The registry would do half of that alone, and late. It drops a node on its next turn, so a
	 * commit before that would compute the member again, and its `family.get` calls would make members nobody asked for.
	 * It drops a node only once no node reads it, so members that read each other round a loop would stay for ever.
	 */
	const retire = (record: FactRecord): void => {
		const node = registry.getNodes().get(record.atom);
		if (node === undefined) {
			lingering.delete(record);
			return;
		}
		const reached = new Set<AtomRegistry.Node<unknown>>([node]);
		const found = new Set<FactRecord>();
		for (const at of reached) {
			const reader = byAtom.get(at.atom);
			if (reader?.kind !== "fact" || !reader.dropped) return;
			found.add(reader);
			for (const child of at.children) reached.add(child);
		}
		retiring = found;
		try {
			Atom.batch(() => {
				for (const entry of found) registry.refresh(entry.atom);
			});
		} finally {
			retiring = undefined;
		}
		for (const entry of found) lingering.delete(entry);
	};

	/**
	 * Retires what it can of the members that left their families. Run on both sides of a commit's batch: before it, so
	 * that none of them is computed again, and after it, for those whose last reader the commit took away.
	 */
	const sweep = (): void => {
		for (const record of [...lingering]) retire(record);
	};

	/** Makes a retired member read again what it reads, for a caller that kept its handle. */
	const revive = (record: FactRecord): void => {
		if (!record.retired) return;
		record.retired = false;
		registry.refresh(record.atom);
	};

	/**
	 * Builds the atom and handle of one fact: a plain fact (`keepAlive`, no key) or one member of a family (not kept
	 * alive: the family decides how long it lives).
	 */
	const build = <A>(
		name: string,
		key: string | undefined,
		compute: Compute<A>,
		options: NodeOptions<A> | undefined,
		keepAlive: boolean,
	): { readonly record: FactRecord; readonly handle: Fact<A> } => {
		const same = resultEquals(equalsOf(options));
		const readable = Atom.withEquality(same)(
			Atom.readable((get): Result.Result<unknown, FactError> => {
				if (record.last !== undefined && retiring?.has(record)) {
					record.retired = true;
					return record.last;
				}
				record.retired = false;
				const frame: Frame = { record, owner, failure: undefined };
				// Recorded on the frame as well as thrown: a compute that catches the throw is failed all the same.
				const fail = (failure: FactError): never => {
					frame.failure ??= failure;
					throw failure;
				};
				const read = ((node) => {
					// A read after the compute returned, or from inside another fact's compute, would put the dependency on the
					// wrong fact or on a build that is over, and the fact that uses the value would be memoized stale.
					if (computing[computing.length - 1] !== frame) {
						usage("read-outside-compute", `the read of "${labelOf(record)}" was called outside its compute function`);
					}
					const target = recordOf(node);
					if (target.kind === "source") return get(target.atom);
					if (computingRecords.has(target)) {
						const loop = computing.findIndex((entry) => entry.record === target);
						const path = [...computing.slice(loop).map((entry) => labelOf(entry.record)), labelOf(target)];
						// A fact that reads itself has nothing else to depend on, so it is never evaluated again.
						if (target !== record && !settling) closers.add(record);
						return fail(new FactError({ fact: name, key, cause: new FactCycleError({ path }) }));
					}
					// A fact that is failed with a cycle and has dependents looks again at every read: the facts around it may
					// still hold the values they had before the loop, and reading one of those must not undo the failure. One
					// that nothing reads cannot close a loop. The walk comes after the read: the read records the edge and may
					// rebuild the target, which drops edges that a walk made first would have crossed.
					const fresh = (record.looped && hasDependents(record)) || edgeIsNew(record, target);
					revive(target);
					const held = get(target.atom);
					// An ordinary failure on a new edge still gets the walk: the edge may be the one that closes a loop, and the
					// loop is then the better answer. A cycle failure is already the answer, and needs no second walk.
					if (held._tag === "Failure" && held.failure.cause instanceof FactCycleError) return fail(held.failure);
					if (fresh) {
						// A loop a commit created between memoized facts: the compute stack never held it.
						const path = loopThrough(record, target);
						if (path !== undefined) {
							// Handed to `settle`, which looks again once every node is valid and so heals a transient find.
							if (!settling) closers.add(record);
							return fail(new FactError({ fact: name, key, cause: new FactCycleError({ path }) }));
						}
					}
					if (held._tag === "Failure") return fail(held.failure);
					return held.success;
				}) as Read;
				/** Notes whether the fact is now failed with a cycle, which is what makes it look for a loop at every read. */
				const outcome = (result: Result.Result<unknown, FactError>): Result.Result<unknown, FactError> => {
					record.looped = result._tag === "Failure" && result.failure.cause instanceof FactCycleError;
					// Computed again through a handle kept after the member left its family: its node is back.
					if (record.dropped) lingering.add(record);
					// The registry's own cutoff test, so the revision moves exactly when dependents are told.
					if (record.last === undefined || !same(record.last, result)) {
						record.revision = ++revisionClock;
						moved(record);
					}
					record.last = result;
					return result;
				};
				// The hard bound: past MAX_RECOMPUTES runs inside one call the function does not run. Only inside a call, so a
				// rebuild the registry schedules by itself never meets a count left over from an earlier one.
				if (depth > 0) {
					const runs = (callRuns.get(record) ?? 0) + 1;
					callRuns.set(record, runs);
					if (runs > MAX_RECOMPUTES) {
						// With no reads, the fact has no dependencies left: `settle` evaluates it again with a fresh count, which
						// reads what it reads and gives the registry its edges back.
						if (!settling) closers.add(record);
						return outcome(
							Result.fail(new FactError({ fact: name, key, cause: new FactCycleError({ path: [labelOf(record)] }) })),
						);
					}
				}
				buffer.push({ name, key });
				computing.push(frame);
				computingRecords.add(record);
				try {
					const value = compute(read);
					return outcome(frame.failure === undefined ? Result.succeed(value) : Result.fail(frame.failure));
				} catch (error) {
					return outcome(Result.fail(frame.failure ?? new FactError({ fact: name, key, cause: error })));
				} finally {
					computing.pop();
					computingRecords.delete(record);
				}
			}),
		);
		const record: FactRecord = {
			kind: "fact",
			name,
			key,
			// Not lazy: `Atom.batch` rebuilds only the atoms that count as observed, and leaves a lazy one that nothing
			// observes stale until its next read. A commit promises to recompute every computed fact its changes reach.
			atom: Atom.setLazy(keepAlive ? Atom.keepAlive(readable) : readable, false),
			revision: 0,
			last: undefined,
			removed: false,
			dropped: false,
			looped: false,
			retired: false,
		};
		const handle: Fact<A> = { kind: "fact", name, key };
		register(handle, record);
		return { record, handle };
	};

	/**
	 * Once the outermost read or commit has unwound, evaluates again each fact that closed a cycle. The loop's other
	 * facts are memoized by then, so the closer now reads its target through the registry and records the dependency
	 * it could not record while the target was still computing. A change to anything the loop read then reaches the
	 * closer through its target, and the loop recovers when it is broken. Each refresh runs inside its own `Atom.batch`: a
	 * closer that comes out equal (the loop still exists) then leaves its dependents alone, where a refresh outside a
	 * batch would invalidate them. The batches are separate, not one, because one batch rebuilds every stale closer
	 * in a single pass, and a closer rebuilt inside another's build meets its target still on the stack: it records no
	 * dependency on it, and the loop never recovers through it. A closer found while settling is dropped, so
	 * a loop that still exists settles once and never retries.
	 */
	const settle = (): void => {
		if (settling || computing.length > 0 || closers.size === 0) return;
		const pending = [...closers];
		closers.clear();
		settling = true;
		// The settle has its own count, so a fact the bound stopped is evaluated afresh.
		callRuns.clear();
		try {
			for (const record of pending) Atom.batch(() => registry.refresh(record.atom));
		} finally {
			settling = false;
		}
	};

	const fact = <A>(name: string, compute: Compute<A>, options?: NodeOptions<A>): Fact<A> => {
		claim(name);
		return build(name, undefined, compute, options, true).handle;
	};

	const family = <A>(name: string, member: (key: string) => Compute<A>, options?: NodeOptions<A>): Family<A> => {
		claim(name);
		// The family's own hold on each member: `mount` keeps the node, and so its value, until `release` runs.
		const members = new Map<string, { readonly handle: Fact<A>; readonly drop: () => void; release: () => void }>();
		return {
			name,
			get: (key) => {
				live();
				ownCompute("family.get");
				const held = members.get(key);
				if (held !== undefined) return held.handle;
				// A throw from `member` is made the member's own failure, the way a throw in a compute is, instead of escaping
				// this call.
				let compute: Compute<A>;
				try {
					compute = member(key);
				} catch (error) {
					compute = () => {
						throw error;
					};
				}
				// `member` can ask for its own key: the member it made is the one the family holds, and a second one would stay
				// mounted with nothing left to release it.
				const nested = members.get(key);
				if (nested !== undefined) return nested.handle;
				const { record, handle } = build(name, key, compute, options, false);
				// Registered before `mount`: mounting computes the member, and a compute that asks for its own key finds it.
				const entry = {
					handle,
					// The one way out of the family, for `remove` and for `removeSource`. A second call finds nothing to do, and
					// must not drop a member built afresh for the key since.
					drop: () => {
						if (members.get(key) === entry) members.delete(key);
						if (!record.dropped) moved(record);
						record.dropped = true;
						lingering.add(record);
						entry.release();
						entry.release = () => {};
						retire(record);
					},
					release: () => {},
				};
				record.drop = entry.drop;
				members.set(key, entry);
				call(() => {
					entry.release = registry.mount(record.atom);
					settle();
				});
				return handle;
			},
			peek: (key) => {
				live();
				outsideCompute("peek", "membership a fact needs must come from a source");
				return Option.map(Option.fromUndefinedOr(members.get(key)), (entry) => entry.handle);
			},
			remove: (key) => {
				live();
				notInCompute("remove");
				const held = members.get(key);
				if (held === undefined) return false;
				held.drop();
				return true;
			},
			keys: () => {
				live();
				outsideCompute("keys", "membership a fact needs must come from a source");
				return [...members.keys()];
			},
		};
	};

	const sourceFamily = <A>(name: string, initial: (key: string) => A, options?: NodeOptions<A>): SourceFamily<A> => {
		claim(name);
		const members = new Map<string, Source<A>>();
		return {
			name,
			get: (key) => {
				live();
				const top = ownCompute("sourceFamily.get");
				const held = members.get(key);
				if (held !== undefined) return held;
				if (top !== undefined) {
					usage(
						"get-inside-compute",
						`sourceFamily.get cannot create "${name}[${key}]" inside a fact's compute function`,
					);
				}
				// `initial` runs before the name is claimed, so a throw leaves nothing behind.
				const handle = buildSource(name, key, initial(key), options);
				sourceOf(handle).drop = () => {
					if (members.get(key) === handle) members.delete(key);
				};
				members.set(key, handle);
				return handle;
			},
			peek: (key) => {
				live();
				outsideCompute("peek", "membership a fact needs must come from a source");
				return Option.fromUndefinedOr(members.get(key));
			},
			current: (key) => {
				live();
				outsideCompute("current", "membership a fact needs must come from a source");
				return Option.map(Option.fromUndefinedOr(members.get(key)), (held) => registry.get(sourceOf(held).atom) as A);
			},
			remove: (key) => {
				live();
				const held = members.get(key);
				if (held === undefined) {
					notInCompute("remove");
					return false;
				}
				// `removeSource` runs the member's `drop`, which takes it out of the map.
				removeSource(held);
				return true;
			},
			keys: () => {
				live();
				outsideCompute("keys", "membership a fact needs must come from a source");
				return [...members.keys()];
			},
		};
	};

	const commit = (changes: ReadonlyArray<Change>): CommitResult => {
		live();
		if (committing) usage("nested-commit", "commit was called while another commit was running");
		notInCompute("commit");
		// Last write per source wins; the order is that of the first mention.
		const pending = new Map<SourceRecord, unknown>();
		for (const change of changes) {
			pending.set(sourceOf(change.source), (change as ValuedChange).value);
		}
		const changed: Array<string> = [];
		const outside = buffer;
		buffer = [];
		committing = true;
		try {
			sweep();
			call(() => {
				Atom.batch(() => {
					for (const [record, value] of pending) {
						if (record.equals(registry.get(record.atom), value)) continue;
						registry.set(record.atom, value);
						record.revision = ++revisionClock;
						moved(record);
						changed.push(labelOf(record));
					}
				});
				settle();
			});
			sweep();
			return { changed, recomputed: buffer };
		} finally {
			committing = false;
			buffer = outside;
		}
	};

	const get = <A>(node: Fact<A>): Result.Result<A, FactError> => {
		live();
		if (computing.length > 0) usage("get-inside-compute", "get was called inside a fact's compute function; use read");
		const record = recordOf(node);
		if (record.kind !== "fact") usage("foreign-node", `"${labelOf(record)}" is not a fact`);
		return call(() => {
			revive(record);
			registry.get(record.atom);
			// Settled before the value is returned, so a closer's second evaluation is what the caller sees.
			settle();
			return registry.get(record.atom) as Result.Result<A, FactError>;
		});
	};

	const snapshot = (): Graph.DirectedGraph<SnapshotNode, "feeds"> => {
		live();
		return buildSnapshot(registry.getNodes().values(), (atom) => {
			const record = byAtom.get(atom);
			if (record === undefined) return undefined;
			return { kind: record.kind, name: record.name, key: record.key, revision: record.revision };
		});
	};

	const removeSource = (handle: Source<unknown>): void => {
		live();
		if (committing) usage("nested-commit", "removeSource was called while a commit was running");
		notInCompute("removeSource");
		const record = sourceOf(handle);
		const start = registry.getNodes().get(record.atom);
		// What goes with the source: every family member reached from it whose reads all end at what is going. A member that
		// reads another node too is ruled out (it would keep a dependency on a node that is gone), and so is a plain fact,
		// which the registry never lets go of. Ruled out from the largest set down, so members that read each other round a
		// loop go together. A member that already left its family goes whatever else it reads.
		const ruledOut = new Set<AtomRegistry.Node<unknown>>();
		const reach = (): Set<AtomRegistry.Node<unknown>> => {
			const reached = new Set<AtomRegistry.Node<unknown>>(start === undefined ? [] : [start]);
			for (const node of reached) {
				for (const child of node.children) {
					const found = byAtom.get(child.atom);
					if (ruledOut.has(child) || found?.kind !== "fact") continue;
					if (found.dropped || found.drop !== undefined) reached.add(child);
				}
			}
			return reached;
		};
		const membersOf = (
			nodes: Iterable<AtomRegistry.Node<unknown>>,
		): Array<readonly [AtomRegistry.Node<unknown>, FactRecord]> =>
			Array.from(nodes).flatMap((node) => {
				const found = byAtom.get(node.atom);
				return found?.kind === "fact" && !found.dropped ? [[node, found] as const] : [];
			});
		let going = reach();
		for (let settled = false; !settled; ) {
			settled = true;
			for (const [node] of membersOf(going)) {
				if ([...node.parents].every((parent) => going.has(parent))) continue;
				ruledOut.add(node);
				settled = false;
			}
			if (!settled) going = reach();
		}
		// Refused before anything is removed: a reader outside the set would be left on a node that goes.
		for (const node of going) {
			for (const child of node.children) {
				if (going.has(child)) continue;
				const found = byAtom.get(child.atom);
				usage(
					"source-in-use",
					`"${labelOf(record)}" cannot be removed: ${found === undefined ? "a node" : `"${labelOf(found)}"`} outside the family members that read only it still reads it`,
				);
			}
		}
		for (const [, member] of membersOf(going)) {
			member.removed = true;
			closers.delete(member);
			member.drop?.();
		}
		record.removed = true;
		moved(record);
		record.release();
		names.delete(labelOf(record));
		record.drop?.();
	};

	const graph: FactGraph = {
		source,
		fact,
		family,
		sourceFamily,
		commit,
		get,
		getUnsafe: <A>(node: Fact<A>): A => {
			const result = get(node);
			if (result._tag === "Failure") throw result.failure;
			return result.success;
		},
		current: <A>(node: Source<A>): A => {
			live();
			outsideCompute("current", "read the source through read");
			return registry.get(sourceOf(node).atom) as A;
		},
		revision: (node) => {
			live();
			outsideCompute("revision", "a revision read inside a compute records no dependency");
			return recordOf(node).revision;
		},
		snapshot,
		removeSource,
		takeLog: () => {
			live();
			outsideCompute("takeLog", "it would swap out the buffer of a running commit");
			const out = buffer;
			buffer = [];
			return out;
		},
		watch: (): Watch => {
			live();
			outsideCompute("watch", "what a watch notes is not a dependency");
			const pending = new Set<string>();
			watches.add(pending);
			return {
				take: () => {
					outsideCompute("take", "what a watch notes is not a dependency");
					const out = [...pending];
					pending.clear();
					return out;
				},
				close: () => {
					watches.delete(pending);
					pending.clear();
				},
			};
		},
		dispose: () => {
			if (disposed) return;
			if (committing) usage("nested-commit", "dispose was called while a commit was running");
			notInCompute("dispose");
			disposed = true;
			// The lists stay with their watches, which can still take them; nothing notes a disposed graph.
			watches.clear();
			registry.dispose();
		},
	};
	return { graph, walkStats: () => ({ walks, visits }) };
};
