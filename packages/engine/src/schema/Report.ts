// Pure functions of a `RunReport`: no IO, no Effect.

import type { ChangeRules } from "@effected/schemastore";
import { DriftPolicy } from "@effected/schemastore";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { RunReport } from "./RunReport.js";
import { VersionMismatch } from "./VersionCheck.js";

/**
 * What a front end needs of a {@link RunReport} beyond its fields: the JSON
 * document, and a schema's rules as one label.
 *
 * @remarks
 * Drawing the report for a person, a log or a step summary is the front end's.
 *
 * @public
 */
export class Report {
	private constructor() {}

	/**
	 * Rules as one short label: the preset's name when they equal one
	 * (`semantic`), else each action spelled out
	 * (`annotations write, removed refuse; contract bump`), with annotation
	 * edits named only where they differ from the rest.
	 */
	static rulesLabel(rules: ChangeRules): string {
		const preset = DriftPolicy.presetOf(rules);
		if (Option.isSome(preset)) {
			return preset.value;
		}
		const { added, changed, removed } = rules.annotations;
		const annotations =
			added === changed && changed === removed
				? `annotations ${added}`
				: `annotations added ${added}, changed ${changed}, removed ${removed}`;
		return `${annotations}; contract ${rules.contract}`;
	}

	/**
	 * One JSON document, stable key order: {@link RunReport.Json}'s encoding.
	 *
	 * @remarks
	 * A version mismatch the run went on past is not part of the report, so it is
	 * passed beside it and comes last, where `ValidateReport.Json` has it: an agent
	 * reading only stdout must see it. Without one the document is unchanged.
	 */
	static json(report: RunReport, versionMismatch?: VersionMismatch): string {
		const encoded = Schema.encodeSync(RunReport.Json)(report);
		return JSON.stringify(
			versionMismatch === undefined
				? encoded
				: { ...(encoded as object), versionMismatch: Schema.encodeSync(VersionMismatch)(versionMismatch) },
			null,
			"\t",
		);
	}
}
