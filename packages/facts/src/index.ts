/**
 * A memoized derivation graph: named sources, facts computed from them, and commits that recompute only what a change
 * reaches.
 *
 * {@link FactGraph.make} makes a graph. A fact whose new result equals its old one stops the change there. A fact that
 * throws, reads a failed fact or sits on a cycle holds a {@link FactError.FactError}, and a misuse of the graph throws a
 * {@link FactGraph.FactGraphUsageError}.
 *
 * The graph is built on `effect/reactivity`, which Effect marks unstable.
 *
 * @packageDocumentation
 */

/** The errors of a failed fact: the failure it holds, and the cycle that causes one. */
export * as FactError from "./FactError.js";
/** Makes fact graphs and the changes they commit, and labels their nodes. */
export * as FactGraph from "./FactGraph.js";
