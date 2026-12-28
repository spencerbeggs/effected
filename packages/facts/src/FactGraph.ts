import type * as Graph from "effect/Graph";
import type * as Option from "effect/Option";
import type * as Result from "effect/Result";
import type { FactFailure } from "./FactFailure.js";
import { labelOf, makeGraph, nodeIdOf, set } from "./internal/graph.js";

/**
 * A named input of a {@link (FactGraph:interface)}. An opaque handle: pass it to the graph that issued it.
 *
 * @public
 */
export interface Source<A> {
	/** Tells a source from a {@link Fact}. */
	readonly kind: "source";
	/** The name the source was declared under; for a family member, the family's name. */
	readonly name: string;
	/** The key of a family member, or `undefined` for a plain source. */
	readonly key: string | undefined;
	/** Never set; keeps `A` in the type. */
	readonly phantom?: A;
}

/**
 * A named derived value of a {@link (FactGraph:interface)}. An opaque handle: pass it to the graph that issued it.
 *
 * @public
 */
export interface Fact<A> {
	/** Tells a fact from a {@link Source}. */
	readonly kind: "fact";
	/** The name the fact was declared under; for a family member, the family's name. */
	readonly name: string;
	/** The key of a family member, or `undefined` for a plain fact. */
	readonly key: string | undefined;
	/** Never set; keeps `A` in the type. */
	readonly phantom?: A;
}

/**
 * Reads a node from inside a fact's compute function and records the dependency.
 *
 * @remarks
 * It works only while the compute function it was passed to is running. Called later, such as after an `await`, or
 * inside another fact's compute function, it throws a `read-outside-compute` `FactGraphUsageError`: the dependency
 * would be lost, or recorded on the wrong fact.
 *
 * @public
 */
export type Read = <A>(node: Source<A> | Fact<A>) => A;

/**
 * A fact's compute function: synchronous, and reading the graph only through `read`.
 *
 * @remarks
 * Keep it free of side effects. One commit can run it more than once, and an early run can see some inputs before they
 * are brought up to date. The last run sees them all, and only its result stays.
 *
 * @public
 */
export type Compute<A> = (read: Read) => A;

/**
 * Options of a source, a fact or a family.
 *
 * @public
 */
export interface NodeOptions<A> {
	/**
	 * Replaces `Equal.equals` as the test that a new value is the old one. It must not throw: a throw counts as "not
	 * equal", so the new value propagates, and the error itself is dropped.
	 */
	readonly equals?: (previous: A, next: A) => boolean;
}

/**
 * One source set to one value, for `commit`. Opaque; built only by {@link (FactGraph:variable)}'s `set`.
 *
 * @public
 */
export interface Change {
	/** The source that is set. */
	readonly source: Source<unknown>;
}

/**
 * One run of a compute function, named by the fact and its family key.
 *
 * @public
 */
export interface Recomputed {
	/** The fact's name; for a family member, the family's name. */
	readonly name: string;
	/** The key of a family member, or `undefined` for a plain fact. */
	readonly key: string | undefined;
}

/**
 * What a commit did.
 *
 * @public
 */
export interface CommitResult {
	/** The sources whose revision moved, in the order given: each its name, or `name[key]` for a family member. */
	readonly changed: ReadonlyArray<string>;
	/** Every compute function the commit ran, in order. A fact that ran twice is listed twice. */
	readonly recomputed: ReadonlyArray<Recomputed>;
}

/**
 * Facts of one shape, one per key, each created on first use and removed explicitly.
 *
 * @public
 */
export interface Family<A> {
	/** The name the family was declared under. */
	readonly name: string;
	/**
	 * The fact for `key`, created and computed on first use. Allowed inside a compute function of the same graph;
	 * refused (`get-inside-compute`) inside one of another graph.
	 */
	readonly get: (key: string) => Fact<A>;
	/**
	 * The fact for `key` when the family holds one. It creates nothing and does not call the family's `build`.
	 *
	 * @remarks
	 * Refused inside a compute function (`get-inside-compute`): a miss records no dependency, so the fact would keep a
	 * stale answer. Membership a fact needs must come from a source.
	 */
	readonly peek: (key: string) => Option.Option<Fact<A>>;
	/**
	 * Drops the fact for `key`, and answers `false` when there was none. Refused inside a compute function
	 * (`nested-commit`). A fact that still reads the dropped one keeps it until that fact next recomputes without it.
	 *
	 * @remarks
	 * It never throws `source-in-use`. A member that reads a source and another node has to be removed here before that
	 * source can be.
	 */
	readonly remove: (key: string) => boolean;
	/**
	 * The keys of the members held now, in creation order. Refused inside a compute function (`get-inside-compute`), for
	 * the same reason as `peek`.
	 */
	readonly keys: () => ReadonlyArray<string>;
}

/**
 * Sources of one shape, one per key, each created on first use and removed explicitly. A member takes the name
 * `name[key]` in its graph.
 *
 * @public
 */
export interface SourceFamily<A> {
	/** The name the family was declared under. */
	readonly name: string;
	/**
	 * The source for `key`, created on first use with `initial(key)`.
	 *
	 * @remarks
	 * Getting a member that exists is allowed inside a compute function of the same graph, where `read` then records the
	 * dependency. Creating one there is refused (`get-inside-compute`), and so is any call inside a compute function of
	 * another graph. A throw from `initial` escapes and creates nothing.
	 */
	readonly get: (key: string) => Source<A>;
	/**
	 * The source for `key` when the family holds one. It creates nothing, claims no name and does not call `initial`.
	 *
	 * @remarks
	 * Refused inside a compute function (`get-inside-compute`): a miss records no dependency, so the fact would keep a
	 * stale answer. Membership a fact needs must come from a source.
	 */
	readonly peek: (key: string) => Option.Option<Source<A>>;
	/**
	 * The current value of the source for `key` when the family holds one: `peek`, then the graph's `current`, in one
	 * call. It creates nothing and does not call `initial`. Refused inside a compute function (`get-inside-compute`), for
	 * the same reason as `peek`.
	 */
	readonly current: (key: string) => Option.Option<A>;
	/**
	 * Releases the source for `key` the way `removeSource` does, with the same refusals. Answers `false` when there was no
	 * member.
	 */
	readonly remove: (key: string) => boolean;
	/**
	 * The keys of the members held now, in creation order. Refused inside a compute function (`get-inside-compute`), for
	 * the same reason as `peek`.
	 */
	readonly keys: () => ReadonlyArray<string>;
}

/**
 * One node of a graph's snapshot.
 *
 * @public
 */
export interface SnapshotNode {
	/** Whether the node is a source or a fact. */
	readonly kind: "source" | "fact";
	/** The node's name; for a family member, the family's name. */
	readonly name: string;
	/** The key of a family member, or `undefined` for a plain source and a plain fact. */
	readonly key: string | undefined;
	/** The node's revision, as `revision` gives it. */
	readonly revision: number;
}

/**
 * What a graph's `watch` noted since it was last taken.
 *
 * @public
 */
export interface Watch {
	/**
	 * The ids noted since the last `take`, or since the watch opened: each once, in the order first noted. Clears the
	 * list. Refused inside a compute function (`get-inside-compute`).
	 */
	readonly take: () => ReadonlyArray<string>;
	/** Stops the watch noting anything and clears its list. A second call does nothing. */
	readonly close: () => void;
}

/**
 * A graph of named sources and memoized facts. A change recomputes only the facts it reaches, and stops at a fact whose
 * new result equals its old one.
 *
 * @remarks
 * Every call is synchronous and every value is held in memory. Treat a value as immutable once the graph holds it: the
 * graph compares values and cannot see one changed in place.
 *
 * `FactGraph` is also a value, with `make` and `set`. `import { FactGraph }` gives both, and `import type` this type
 * alone.
 *
 * Names are unique across the sources, facts and families of one graph.
 *
 * The compute stack and the commit flag are shared by every graph in the process, because the batch underneath is. A
 * compute function of one graph cannot commit to, or `get` from, another.
 *
 * Do not call `commit` inside an `Atom.batch` of your own: the recompute then waits for that batch to end, and reads
 * until then can be stale.
 *
 * @public
 */
export interface FactGraph {
	/** Declares a source that starts at `initial`. */
	readonly source: <A>(name: string, initial: A, options?: NodeOptions<A>) => Source<A>;
	/** Declares a fact. It is computed on its first read and memoized for the life of the graph. */
	readonly fact: <A>(name: string, compute: Compute<A>, options?: NodeOptions<A>) => Fact<A>;
	/**
	 * Declares a family of facts whose member for each key is computed by `build(key)`.
	 *
	 * @remarks
	 * `build` is called once per member. A throw from it does not escape the family's `get`: the member is created and
	 * fails with that throw as its `FactFailure`, until `remove(key)` drops it and the next `get` builds it afresh.
	 */
	readonly family: <A>(name: string, build: (key: string) => Compute<A>, options?: NodeOptions<A>) => Family<A>;
	/** Declares a family of sources whose member for each key starts at `initial(key)`. */
	readonly sourceFamily: <A>(name: string, initial: (key: string) => A, options?: NodeOptions<A>) => SourceFamily<A>;
	/**
	 * Sets sources in one batch, and recomputes every computed fact the changes reach. The last change to a source wins.
	 *
	 * @remarks
	 * It never throws because a compute function or an `equals` did: the fact that failed holds the failure.
	 *
	 * A loop is a `FactCycle` failure, whether facts read each other on their first computation or a commit makes facts
	 * that are already memoized read each other. A later commit that breaks the loop recovers every fact on it. A fact
	 * that closed a loop is computed again once the rest has settled, so it can be listed two or three times in
	 * `recomputed`.
	 *
	 * A commit that makes a fact read another for the first time can walk that fact's dependencies to look for a loop.
	 * That cost is internal: nothing reports it, and no option turns it off.
	 *
	 * Facts are recomputed in the order the changes reach them. A fact that reads nodes at different distances from one
	 * changed source can therefore run more than once. One that reads a long chain from its far end runs about once per
	 * link, so read the near end first.
	 *
	 * A fact runs its compute function at most 64 times in one call. Past that it fails with a `FactCycle` whose path is
	 * its own label, and is computed once more when the rest has settled. This ends a loop that detection missed.
	 */
	readonly commit: (changes: ReadonlyArray<Change>) => CommitResult;
	/**
	 * The fact's value, computed on first use.
	 *
	 * @remarks
	 * A compute function that threw, a failed dependency and a cycle all arrive as the failure side of the result. A
	 * failed dependency gives its own failure, not a new one. Refused inside a compute function (`get-inside-compute`):
	 * use `read` there.
	 */
	readonly get: <A>(fact: Fact<A>) => Result.Result<A, FactFailure>;
	/**
	 * The fact's value, computed on first use, for a caller that treats a failed fact as a defect.
	 *
	 * @remarks
	 * `get`, with the failure thrown: the `FactFailure` itself, unwrapped, so its `fact`, `key` and `cause` are there to
	 * read. Refused inside a compute function (`get-inside-compute`): use `read` there, which already fails the fact that
	 * reads a failed one.
	 *
	 * The throw comes after the computes have run, so their entries are already in the log `takeLog` gives. A caller
	 * that drains the log after each read takes it in a `finally`, or the failed read's entries stay for the next one.
	 *
	 * @throws The fact's `FactFailure`, when the fact holds one.
	 */
	readonly getOrThrow: <A>(fact: Fact<A>) => A;
	/** The source's current value. Refused inside a compute function (`get-inside-compute`): use `read` there. */
	readonly current: <A>(source: Source<A>) => A;
	/**
	 * When the node last changed, as a number from one counter for the whole graph.
	 *
	 * @remarks
	 * It is `0` until the node first changes. A source's moves with each write that changes its value, and a fact's
	 * with each computation whose result is not equal to the one before. A later change always has the larger number.
	 * It is an order, not a count of changes. Refused inside a compute function (`get-inside-compute`).
	 */
	readonly revision: (node: Source<unknown> | Fact<unknown>) => number;
	/**
	 * The compute functions run outside a commit, such as by a first `get`, since the last call. Clears the log.
	 *
	 * @remarks
	 * The log grows by one small entry for each such run until it is taken. A long-lived graph that keeps creating
	 * members should take it from time to time. Refused inside a compute function (`get-inside-compute`).
	 */
	readonly takeLog: () => ReadonlyArray<Recomputed>;
	/**
	 * Opens a watch: from now on it notes every node whose revision moves, and every node that is released.
	 *
	 * @remarks
	 * A revision moves when a source is set to a different value, when a fact gets its first result, and when a fact is
	 * computed to a result unequal to the one before, a failure included. A recompute that gives an equal result is not
	 * noted, and neither is declaring a source. A release is a family's `remove`, `removeSource` and each member that goes
	 * with the source, so a consumer can drop what it kept for the node.
	 *
	 * A node is told by its {@link (FactGraph:variable)} `nodeId`. A member released and built again under the same key
	 * has the same id, and is noted again at its first result.
	 *
	 * Each watch has its own list and sees only what happens after it opened. The list grows until it is taken, so close
	 * a watch that is no longer read. A graph with no open watch pays nothing for this. Refused inside a compute function
	 * (`get-inside-compute`).
	 */
	readonly watch: () => Watch;
	/**
	 * A copy of the live graph as an Effect `Graph`, for inspection and Mermaid output.
	 *
	 * @remarks
	 * It holds every declared source and every fact computed and not yet dropped. An edge runs from what is read to the
	 * fact that reads it. A removed node can still appear until the next scheduler turn.
	 */
	readonly snapshot: () => Graph.DirectedGraph<SnapshotNode, "feeds">;
	/**
	 * Releases a source, and every family member that reads only it, directly or through other members released with it.
	 *
	 * @remarks
	 * The source's name is free to declare again at once. The nodes leave memory on the next scheduler turn.
	 *
	 * A fact that is not a family member, or that reads another node besides, cannot go with the source. That refuses the
	 * call (`source-in-use`), with a message that names the reader, and removes nothing. So release the readers first:
	 * commit the change that makes plain facts stop reading the members, then `remove` each member that reads another
	 * node too from its family, then remove the source. The call is also refused (`nested-commit`) inside a compute function
	 * and a running commit.
	 *
	 * Any later use of the source, or of a member released with it, throws a `removed` `FactGraphUsageError` that names
	 * it.
	 */
	readonly removeSource: (source: Source<unknown>) => void;
	/**
	 * Releases everything the graph holds. Every other call then throws a `disposed` `FactGraphUsageError`. Refused
	 * (`nested-commit`) inside a compute function and a running commit.
	 */
	readonly dispose: () => void;
}

/**
 * Makes fact graphs and the changes they commit, and labels their nodes.
 *
 * @example
 * ```ts
 * import { FactGraph } from "@effected/facts";
 * import { Result } from "effect";
 *
 * const graph = FactGraph.make();
 * const text = graph.source("text", "# Title");
 * const title = graph.fact("title", (read) => read(text).split("\n")[0]);
 * const slug = graph.fact("slug", (read) => read(title)?.slice(2).toLowerCase());
 *
 * console.log(Result.getOrThrow(graph.get(slug)));
 * // => title
 *
 * // The body changed and the title did not: "title" is computed again, "slug" is not.
 * console.log(graph.commit([FactGraph.set(text, "# Title\nA body.")]).recomputed);
 * // => [ { name: 'title', key: undefined } ]
 * ```
 *
 * @public
 */
export const FactGraph: {
	/** Makes an empty graph. */
	readonly make: () => FactGraph;
	/** Sets a source to a value, for `commit`. */
	readonly set: <A>(source: Source<A>, value: A) => Change;
	/**
	 * How the graph writes a node in `changed`, in messages and in cycle paths: its name, followed by its key in brackets
	 * for a family member (`title[a.md]`).
	 *
	 * @remarks
	 * Takes a handle, a {@link SnapshotNode} or a {@link Recomputed}. The label is text for a person or a test. It is not
	 * an identity: a plain node may be named `title[a.md]` too.
	 */
	readonly label: (node: { readonly name: string; readonly key?: string | undefined }) => string;
	/**
	 * The id a {@link Watch} tells a node by. Takes a handle or a {@link SnapshotNode}.
	 *
	 * @remarks
	 * A source's id is its label: its name, or `name[key]` for a source family's member, which no other node of the graph
	 * can be named. A plain fact's id is its name. A family's fact is `name`, a NUL character (`\0`) and `key`, because its
	 * label can be a plain fact's name too. Two nodes of one graph share an id only when a name, or a source family's key,
	 * itself holds a NUL.
	 *
	 * An id names a name and a key, not one handle. A family member that was removed and asked for again has its first
	 * handle's id, so a caller that keeps results by id replaces what it held for that key. Its `revision` does not
	 * start over: the counter is one for the whole graph, so the member built again has a revision larger than any the
	 * removed one had, and a caller that keys by id and judges staleness by revision is safe.
	 */
	readonly nodeId: (node: {
		readonly kind: "source" | "fact";
		readonly name: string;
		readonly key?: string | undefined;
	}) => string;
} = {
	make: () => makeGraph().graph,
	set,
	label: labelOf,
	nodeId: nodeIdOf,
};
