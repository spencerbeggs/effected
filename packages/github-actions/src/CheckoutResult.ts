import * as Schema from "effect/Schema";

/**
 * What a checkout resolved to.
 *
 * @remarks
 * `ref` is the resolved ref, as the `ref` output of the stock checkout action
 * is: `""` for a bare commit.
 *
 * @public
 */
export class CheckoutResult extends Schema.Class<CheckoutResult>("CheckoutResult")({
	/** The resolved ref, or `""` for a bare commit. */
	ref: Schema.String,
	/** The commit now checked out. */
	commit: Schema.String,
	/** The directory checked out into. */
	path: Schema.String,
	/** The repository checked out. */
	repository: Schema.Struct({ owner: Schema.String, name: Schema.String }),
}) {}
