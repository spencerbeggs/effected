// `schema validate` as a run view: a finding per issue, and the verdict.

import { Fmt } from "@effected/cli-kit";
import type { ValidateReport } from "@effected/engine/schema";
import type { Issue, RunView } from "../RunView.js";

const shown = (cwd: string, file: string): string => (file.startsWith(`${cwd}/`) ? file.slice(cwd.length + 1) : file);
const onDisk = (cwd: string, file: string): string =>
	file.startsWith("/") || /^[A-Za-z]:[\\/]/.test(file) ? file : `${cwd}/${file}`;

/**
 * A finished `schema validate` as a view.
 *
 * @remarks
 * There is no row: one payload is checked against one document. Each finding is an error where it sits in the
 * payload, when the engine could place it, with the failing keyword as its code.
 *
 * @param report - the engine's answer
 * @param options - `cwd`, which paths are shown relative to and linked under
 */
export const fromValidate = (report: ValidateReport, options: { readonly cwd: string }): RunView => {
	const { cwd } = options;
	return {
		command: "effected schema validate",
		subject: shown(cwd, report.payload),
		subjectLink: { file: onDisk(cwd, report.payload) },
		notices: [],
		groups: [],
		blocks: [],
		issues: report.findings.map((finding): Issue => {
			const at = finding.location;
			return {
				level: "error",
				source: "schema",
				...(finding.keyword !== undefined ? { code: finding.keyword } : {}),
				...(at !== undefined
					? {
							file: shown(cwd, at.file),
							line: at.line,
							column: at.column,
							link: { file: onDisk(cwd, at.file), line: at.line, col: at.column },
						}
					: {}),
				text: `${finding.path === "" ? "(root)" : finding.path}: ${finding.message}`,
			};
		}),
		suppressed: [],
		diffs: [],
		hints: [],
		verdict: report.valid
			? { tone: "success", label: "valid", counts: `conforms to ${shown(cwd, report.source)}` }
			: {
					tone: "error",
					label: "invalid",
					counts: `${Fmt.plural(report.findings.length, "finding")}, does not conform to ${report.$ref}`,
				},
	};
};
