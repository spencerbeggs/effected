import { ActionBuildResult, GroupSize } from "@effected/bundler";
import * as Schema from "effect/Schema";

/**
 * One action build's answer: the verdict a front end maps to an exit code or returns as data, and what the build did.
 *
 * @public
 */
export class ActionRunResult extends Schema.Class<ActionRunResult>("ActionRunResult")({
	/** `failed` when validation stopped the build or an entry failed to bundle or load. */
	verdict: Schema.Literals(["ok", "failed"]),
	/**
	 * What validation found, how bundling went and whether the build was persisted.
	 *
	 * @remarks
	 * When validation stops the build before bundling, `build` has no entries and `success: false`.
	 */
	result: ActionBuildResult,
	/** The package's name. */
	package: Schema.optionalKey(Schema.String),
	/** When the build started, as an ISO timestamp. */
	at: Schema.optionalKey(Schema.String),
	/** How long the run took, in milliseconds. */
	wallMs: Schema.optionalKey(Schema.Number),
	/** Each entry's bundle size in the package's last successful action build. Absent when there was none. */
	previous: Schema.optionalKey(Schema.Array(GroupSize)),
}) {}
