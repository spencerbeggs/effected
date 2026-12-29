import * as Data from "effect/Data";

/**
 * A fact whose compute function threw, or that read a fact that had failed.
 *
 * @remarks
 * `FactGraph.get` returns it on the failure side of its `Result`; it is never thrown at a caller. A fact that reads a
 * failed fact fails with that same object, so `fact` and `key` always name the root.
 *
 * @public
 */
export class FactError extends Data.TaggedError("FactError")<{
	/**
	 * The fact whose compute threw: the root, not the fact that was asked for. For a cycle it is a fact that closed the
	 * loop, which depends on where the read started. A family member is named by its family, and `key` tells it apart.
	 */
	readonly fact: string;
	/** The family key of the fact, or `undefined` for a plain fact. */
	readonly key: string | undefined;
	/** What was thrown, unchanged. For a cycle, a {@link FactError.FactCycleError}. */
	readonly cause: unknown;
}> {
	/** Names the fact that failed. The reason is in `cause`. */
	override get message(): string {
		return `the fact "${this.key === undefined ? this.fact : `${this.fact}[${this.key}]`}" failed`;
	}
}

/**
 * A fact that reads itself, directly or through other facts: the `cause` of the {@link FactError.FactError} it leads to.
 *
 * @remarks
 * A fact stopped by the recompute bound fails with this too, with its own label as the whole path.
 *
 * Any two cycle failures compare equal. The path, and the `fact` of the failure around it, therefore name a loop the
 * fact was found in, possibly an earlier one. Show them to a person, and do not branch on them.
 *
 * @public
 */
export class FactCycleError extends Data.TaggedError("FactCycleError")<{
	/**
	 * Fact labels from the first repeated fact back to itself, such as `["a", "b", "a"]`. A family member is
	 * `name[key]`, as in `["m[1]", "m[2]", "m[1]"]`.
	 */
	readonly path: ReadonlyArray<string>;
}> {
	/** The path, joined with arrows. */
	override get message(): string {
		return `facts read each other in a cycle: ${this.path.join(" -> ")}`;
	}
}
