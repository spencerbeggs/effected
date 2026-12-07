import type { ImportCheckOutcome } from "./ActionBundle.js";

/**
 * A step of an action build that is not an entry's bundle.
 *
 * @public
 */
export type ActionStep = "validate" | "persist" | "check";

/**
 * Progress through one action build, as it happens.
 *
 * @remarks
 * `Planned` comes first and names only the steps this run takes: no `validate` with validation off, `check` in place
 * of `persist` under a check, and no `persist` when the build is not copied anywhere. `Entries` follows validation,
 * once the entries are known. Each entry's `EntryDone` covers its bundle and its load check, and a `persist`
 * step's `detail` is the directory the build was copied to, relative to the action.
 *
 * @public
 */
export type ActionProgress =
	| { readonly _tag: "Planned"; readonly steps: ReadonlyArray<ActionStep> }
	| { readonly _tag: "StepStarted"; readonly step: ActionStep }
	| { readonly _tag: "StepDone"; readonly step: ActionStep; readonly ok: boolean; readonly detail?: string }
	| {
			readonly _tag: "Entries";
			readonly entries: ReadonlyArray<string>;
			/** The entries whose load check will run after they bundle, in build order. */
			readonly importChecked?: ReadonlyArray<string>;
	  }
	| { readonly _tag: "EntryStarted"; readonly entry: string }
	| {
			readonly _tag: "EntryDone";
			readonly entry: string;
			readonly ms: number;
			readonly bytes: number;
			readonly gzip: number;
			readonly ok: boolean;
			/** What the entry's load check found. Absent when the entry failed to bundle. */
			readonly importCheck?: ImportCheckOutcome;
	  };
