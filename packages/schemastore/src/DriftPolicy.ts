/**
 * Decides what a build does with one target's change, under the
 * {@link DriftPolicy.ChangeRules} the target is held to.
 *
 * @remarks
 * Pure and synchronous, and the one place the rules are read: the tool's
 * drift table and the library's `drift: "enforce"` guard
 * both answer from {@link DriftPolicy.decide}, so the two cannot enforce
 * different policies. Gate failures (lint warnings, validator findings) are
 * not drift and are not this module's concern.
 *
 * @packageDocumentation
 */

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SchemaFile from "./SchemaFile.js";
import * as SchemaVersioning from "./SchemaVersioning.js";

/**
 * What a build does with one kind of change to a schema document.
 *
 * @remarks
 * - `"write"` — rewrite the document in place.
 * - `"bump"` — refuse, and suggest the next version label; moving the
 *   schema to a new label (a new file) clears it. A schema with no pinned
 *   version (unversioned, or a prerelease label) has nothing to bump, so
 *   `"bump"` acts as `"refuse"` there.
 * - `"refuse"` — refuse with no suggestion; only an explicit override (the
 *   tool's `--force` or `--allow`) writes it.
 *
 * @public
 */
export type ChangeAction = "write" | "bump" | "refuse";

/**
 * How an annotation keyword differs between the document on disk and the
 * generated one: present only in the new one, present in both with
 * different values, or present only in the old one.
 *
 * @public
 */
export type AnnotationEdit = "added" | "changed" | "removed";

/**
 * A named set of {@link DriftPolicy.ChangeRules}:
 *
 * - `"open"` — every change writes.
 * - `"semantic"` — annotations write; a contract change needs a bump.
 * - `"strict"` — every change needs a bump.
 *
 * @public
 */
export type DriftPreset = "open" | "semantic" | "strict";

/**
 * The rules one schema is held to, as a config spells them: any field left
 * out keeps the `"semantic"` preset's action. `annotations` is one action for
 * every edit, or one per edit.
 *
 * @public
 */
export interface ChangeRulesInput {
	/** What a documentation-only change does: one action, or one per {@link DriftPolicy.AnnotationEdit}. */
	readonly annotations?:
		| ChangeAction
		| {
				readonly added?: ChangeAction;
				readonly changed?: ChangeAction;
				readonly removed?: ChangeAction;
		  };
	/** What a change to anything a validator asserts does. */
	readonly contract?: ChangeAction;
}

/**
 * The drift rules a config declares for a schema: a {@link DriftPolicy.DriftPreset} name,
 * or the rules spelled out.
 *
 * @public
 */
export type DriftTolerance = DriftPreset | ChangeRulesInput;

/**
 * What a build does when a schema's rules refuse its change: refuse to write
 * anything, or write and warn.
 *
 * @public
 */
export type OnDrift = "error" | "warn";

/**
 * The drift settings a config gets when it says nothing.
 *
 * @public
 */
export interface DriftOptions {
	/** The rules every schema is held to. */
	readonly policy: DriftTolerance;
	/** What a build does when a schema's rules refuse its change. */
	readonly onDrift: OnDrift;
}

/**
 * The verdict for one target: write it, or hold it as drift. A target is
 * drift exactly when its {@link DriftPolicy.ChangeAction} is not `"write"`.
 *
 * @public
 */
export type DriftVerdict = "write" | "drift";

/**
 * The resolved rules one schema is held to: an action per annotation edit
 * and one for a contract change.
 *
 * @public
 */
export class ChangeRules extends Schema.Class<ChangeRules>("ChangeRules")({
	/** What each kind of documentation-only edit does. */
	annotations: Schema.Struct({
		added: Schema.Literals(["write", "bump", "refuse"]),
		changed: Schema.Literals(["write", "bump", "refuse"]),
		removed: Schema.Literals(["write", "bump", "refuse"]),
	}),
	/** What a change to anything a validator asserts does. */
	contract: Schema.Literals(["write", "bump", "refuse"]),
}) {}

/**
 * What {@link DriftPolicy.decide} answers for one target.
 *
 * @public
 */
export interface ChangeDecision {
	/** The strictest action any of the target's changes calls for, after the no-pinned-version fallback. */
	readonly action: ChangeAction;
	/** The label to move to, present exactly when `action` is `"bump"`. */
	readonly nextVersion?: SchemaVersioning.SchemaVersion;
}

const rank: Readonly<Record<ChangeAction, number>> = { write: 0, bump: 1, refuse: 2 };

const every = (action: ChangeAction): ChangeRules["annotations"] => ({
	added: action,
	changed: action,
	removed: action,
});

const SEMANTIC = ChangeRules.make({ annotations: every("write"), contract: "bump" });

/**
 * `{ policy: "semantic", onDrift: "error" }` — what a config gets when it says nothing.
 *
 * @public
 */
export const defaults: DriftOptions = { policy: "semantic", onDrift: "error" };

/**
 * The rules each {@link DriftPolicy.DriftPreset} names.
 *
 * @public
 */
export const presets: Readonly<Record<DriftPreset, ChangeRules>> = {
	open: ChangeRules.make({ annotations: every("write"), contract: "write" }),
	semantic: SEMANTIC,
	strict: ChangeRules.make({ annotations: every("bump"), contract: "bump" }),
};

/**
 * The rules a {@link DriftPolicy.DriftTolerance} spells, with every field it leaves out
 * taken from `base` (default: the `"semantic"` preset). Omitted entirely,
 * `base`. A config's per-schema `drift` resolves over the config's own, so
 * a schema that spells only `contract` keeps the config's annotation rules.
 *
 * @example
 * ```ts
 * import { DriftPolicy } from "@effected/schemastore";
 *
 * console.log(DriftPolicy.rules({ annotations: { removed: "refuse" } }).annotations);
 * // => { added: "write", changed: "write", removed: "refuse" }
 * ```
 *
 * @public
 */
export function rules(tolerance?: DriftTolerance, base: ChangeRules = SEMANTIC): ChangeRules {
	if (tolerance === undefined) {
		return base;
	}
	if (typeof tolerance === "string") {
		return presets[tolerance];
	}
	const annotations = tolerance.annotations;
	return ChangeRules.make({
		annotations:
			annotations === undefined
				? base.annotations
				: typeof annotations === "string"
					? every(annotations)
					: { ...base.annotations, ...annotations },
		contract: tolerance.contract ?? base.contract,
	});
}

/**
 * `rules` with every action of each named kind set to `"write"` — the
 * tool's `--allow` flag.
 *
 * @public
 */
export function allow(rules: ChangeRules, kinds: ReadonlyArray<"annotations" | "contract">): ChangeRules {
	if (kinds.length === 0) {
		return rules;
	}
	return ChangeRules.make({
		annotations: kinds.includes("annotations") ? every("write") : rules.annotations,
		contract: kinds.includes("contract") ? "write" : rules.contract,
	});
}

/**
 * The {@link DriftPolicy.DriftPreset} whose rules equal `rules`, if any — for a
 * report that names a preset rather than spelling the rules out.
 *
 * @public
 */
export function presetOf(rules: ChangeRules): Option.Option<DriftPreset> {
	for (const preset of ["semantic", "strict", "open"] as const) {
		const named = presets[preset];
		if (
			named.contract === rules.contract &&
			named.annotations.added === rules.annotations.added &&
			named.annotations.changed === rules.annotations.changed &&
			named.annotations.removed === rules.annotations.removed
		) {
			return Option.some(preset);
		}
	}
	return Option.none();
}

/**
 * Decide what a build does with one target's change.
 *
 * @remarks
 * The action is the strictest of the actions its changes call for: the
 * `contract` rule for a contract change, and the annotation rule of every
 * edit in `annotationEdits`. A contract change with no `annotationEdits`
 * reads the contract rule alone; an `"annotations"` change with none given
 * reads every annotation rule, since nothing says which edits it holds.
 * `"bump"` needs a pinned `version` ({@link SchemaVersioning.isPinned});
 * without one it is `"refuse"`.
 *
 * @example
 * ```ts
 * import { DriftPolicy, SchemaVersioning } from "@effected/schemastore";
 * import { Result } from "effect";
 *
 * const version = Result.getOrThrow(SchemaVersioning.parseResult("1.2"));
 * console.log(DriftPolicy.decide({ change: "contract", version }, DriftPolicy.rules("semantic")));
 * // => { action: "bump", nextVersion: "1.3" }
 * console.log(DriftPolicy.decide({ change: "contract" }, DriftPolicy.rules("semantic")));
 * // => { action: "refuse" }  (nothing to bump)
 * ```
 *
 * @public
 */
export function decide(
	input: {
		readonly change: SchemaFile.WriteChange;
		readonly version?: SchemaVersioning.SchemaVersion;
		readonly annotationEdits?: ReadonlyArray<AnnotationEdit>;
	},
	rules: ChangeRules,
): ChangeDecision {
	if (input.change === "none" || input.change === "created") {
		return { action: "write" };
	}
	const edits =
		input.annotationEdits ??
		(input.change === "annotations" ? (["added", "changed", "removed"] as const) : ([] as const));
	let action: ChangeAction = input.change === "contract" ? rules.contract : "write";
	for (const edit of edits) {
		const next = rules.annotations[edit];
		if (rank[next] > rank[action]) {
			action = next;
		}
	}
	if (action !== "bump") {
		return { action };
	}
	const version = input.version;
	return version !== undefined && SchemaVersioning.isPinned(version)
		? { action, nextVersion: SchemaVersioning.next(version, "contract") }
		: { action: "refuse" };
}

/**
 * `"drift"` when {@link DriftPolicy.decide} answers anything but
 * `"write"`, else `"write"`.
 *
 * @public
 */
export function classify(
	input: {
		readonly change: SchemaFile.WriteChange;
		readonly version?: SchemaVersioning.SchemaVersion;
		readonly annotationEdits?: ReadonlyArray<AnnotationEdit>;
	},
	rules: ChangeRules,
): DriftVerdict {
	return decide(input, rules).action === "write" ? "write" : "drift";
}
