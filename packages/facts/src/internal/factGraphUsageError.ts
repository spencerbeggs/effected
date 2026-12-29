import * as Data from "effect/Data";

/**
 * Why a caller broke the fact graph's contract.
 *
 * @remarks
 * - `"duplicate-name"`: a node of that name is already declared.
 * - `"nested-commit"`: a call that changes the graph was made inside a compute function or a running commit.
 * - `"get-inside-compute"`: a call that records no dependency was made inside a compute function.
 * - `"read-outside-compute"`: a compute function's `read` was called after the function returned, or inside another
 *   fact's compute function.
 * - `"foreign-node"`: the handle was not issued by this graph, or is the wrong kind of node.
 * - `"disposed"`: the graph was disposed.
 * - `"removed"`: the source was removed, or the fact was released with the source it read.
 * - `"source-in-use"`: the source cannot be removed while a fact that stays still reads it: a plain fact, or a family
 *   member that reads another node too. Remove that member from its family first.
 *
 * @public
 */
export type UsageReason =
	| "duplicate-name"
	| "nested-commit"
	| "get-inside-compute"
	| "read-outside-compute"
	| "foreign-node"
	| "disposed"
	| "removed"
	| "source-in-use";

/**
 * The caller broke the fact graph's contract.
 *
 * @remarks
 * It is thrown: a defect of the program that uses the graph, not a failure to recover from. Raised inside a compute
 * function, it is that fact's failure as well, even when the function catches it.
 *
 * @public
 */
export class FactGraphUsageError extends Data.TaggedError("FactGraphUsageError")<{
	/** Which rule was broken. */
	readonly reason: UsageReason;
	/** What was called, on which node, and what to do instead where there is one answer. */
	readonly detail: string;
	/** `reason: detail`. */
	readonly message: string;
}> {}
