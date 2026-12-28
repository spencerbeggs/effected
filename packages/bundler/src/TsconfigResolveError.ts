import * as Schema from "effect/Schema";

/**
 * A `tsconfig.json` that exists could not be resolved: its JSON is malformed, or an `extends` cannot be located.
 *
 * @remarks
 * An absent config is not this error: the build falls back to defaults there. `cause` is what the tsconfig loader
 * failed with.
 *
 * @public
 */
export class TsconfigResolveError extends Schema.TaggedError<TsconfigResolveError>()("TsconfigResolveError", {
	/** The config that would not resolve. */
	path: Schema.String,
	/** What the loader said was wrong with it. */
	reason: Schema.String,
	/** The loader's failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Cannot resolve tsconfig at ${this.path}: ${this.reason}`;
	}

	/** Wraps what the tsconfig loader failed with. */
	static from(path: string, cause: unknown): TsconfigResolveError {
		return new TsconfigResolveError({ path, reason: cause instanceof Error ? cause.message : String(cause), cause });
	}
}
