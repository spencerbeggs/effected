/**
 * A memoized derivation graph: named sources, facts computed from them, and commits that recompute only what a change
 * reaches.
 *
 * `FactGraph.make` makes a graph. A fact whose new result equals its old one stops the change there. A fact that
 * throws, reads a failed fact or sits on a cycle holds a {@link FactFailure}, and a misuse of the graph throws a
 * {@link FactGraphUsageError}.
 *
 * The graph is built on `effect/reactivity`, which Effect marks unstable.
 *
 * @packageDocumentation
 */

export { FactCycle, FactFailure } from "./FactFailure.js";
export {
	type Change,
	type CommitResult,
	type Compute,
	type Fact,
	FactGraph,
	type Family,
	type NodeOptions,
	type Read,
	type Recomputed,
	type SnapshotNode,
	type Source,
	type SourceFamily,
	type Watch,
} from "./FactGraph.js";
export { FactGraphUsageError, type UsageReason } from "./FactGraphUsageError.js";
