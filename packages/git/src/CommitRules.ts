// Commit-message rules as values, a runner over a ruleset, and the
// Conventional Commits baseline `@commitlint/config-conventional` enforces.

import { EditDistance } from "@effected/source";
import { Schema } from "effect";
import { CommitMessage } from "./CommitMessage.js";

/**
 * How much a finding matters: an `"error"` makes a report invalid, a `"warning"` does not. The same pair
 * `@effected/markdown-lint` and `@effected/yaml` lint with.
 *
 * @public
 */
export const CommitSeverity = Schema.Literals(["error", "warning"]);

/**
 * The union of {@link (CommitSeverity:variable)} literals.
 *
 * @public
 */
export type CommitSeverity = typeof CommitSeverity.Type;

/**
 * What a rule's `check` reports: what is wrong, where, and optionally what to write instead. The runner adds the
 * rule's name and severity.
 *
 * @remarks
 * `line` and `suggestion` accept an explicit `undefined`, so a rule can pass an optional value straight through:
 * `{ line: message.body?.line }` points at the body when there is one and at the header otherwise.
 *
 * @example
 * ```ts
 * import type { CommitRule } from "@effected/git/commit";
 *
 * const bodyRequired: CommitRule = {
 * 	name: "body-required",
 * 	severity: "warning",
 * 	*check(message) {
 * 		if ((message.body?.text.length ?? 0) < 20) {
 * 			yield { message: "explain the change in a body of at least 20 characters", line: message.body?.line };
 * 		}
 * 	},
 * };
 * ```
 *
 * @public
 */
export interface CommitRuleReport {
	/** One line saying what is wrong, such as `subject may not end with full stop`. */
	readonly message: string;
	/** The 1-based raw line number. Left out or `undefined`, the finding points at the header's line. */
	readonly line?: number | undefined;
	/** What to write instead, such as a corrected header. Left out or `undefined`, there is none. */
	readonly suggestion?: string | undefined;
}

/**
 * A commit-message rule: a name, a severity, and a `check` that reads a parsed message and reports what it breaks.
 *
 * @remarks
 * A rule is a plain object, so a house rule is a literal. `check` returns any iterable of reports, so an array or a
 * generator both work, and reporting nothing is `[]`. `check` is pure and must not throw: an exception it raises
 * propagates out of {@link CommitRules.run}.
 *
 * @example
 * ```ts
 * import type { CommitRule } from "@effected/git/commit";
 *
 * const noWip: CommitRule = {
 *   name: "no-wip",
 *   severity: "error",
 *   check: (message) =>
 *     /\bwip\b/i.test(message.header.text) ? [{ message: "header may not say WIP" }] : [],
 * };
 * ```
 *
 * @public
 */
export interface CommitRule {
	/** The rule's name, as findings and {@link CommitRules.configure} name it, such as `type-enum`. */
	readonly name: string;
	/** The severity its findings carry. */
	readonly severity: CommitSeverity;
	/** Reads a message and reports each problem. */
	readonly check: (message: CommitMessage) => Iterable<CommitRuleReport>;
}

/**
 * A rule's severity override for {@link CommitRules.configure}: a new severity, or `"off"` to drop the rule.
 *
 * @public
 */
export type CommitRuleSetting = CommitSeverity | "off";

/**
 * One problem a rule found in a commit message.
 *
 * @public
 */
export class CommitFinding extends Schema.Class<CommitFinding>("CommitFinding")({
	/** The name of the rule that reported it. */
	rule: Schema.String,
	/** The rule's severity. */
	severity: CommitSeverity,
	/** The 1-based raw line number it points at. */
	line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	/** What is wrong. */
	message: Schema.String,
	/** What to write instead. Absent when the rule has no suggestion. */
	suggestion: Schema.optionalKey(Schema.String),
}) {}

/**
 * A role in a formatted report, for a {@link CommitReportFormatOptions.paint} function to style.
 *
 * @public
 */
export type CommitReportRole = "error" | "warning" | "rule" | "location" | "suggestion" | "summary";

/**
 * Options for {@link CommitReport.format}.
 *
 * @public
 */
export interface CommitReportFormatOptions {
	/**
	 * Styles one piece of text by its role. Left out, the text is plain. {@link CommitReport.ansi} paints with ANSI
	 * colours; an application on `@effected/cli-kit` passes a function over its own theme.
	 */
	readonly paint?: (role: CommitReportRole, text: string) => string;
}

const SGR: Record<CommitReportRole, readonly [string, string]> = {
	error: ["\u001b[31m", "\u001b[39m"],
	warning: ["\u001b[33m", "\u001b[39m"],
	rule: ["\u001b[2m", "\u001b[22m"],
	location: ["\u001b[2m", "\u001b[22m"],
	suggestion: ["\u001b[36m", "\u001b[39m"],
	summary: ["\u001b[1m", "\u001b[22m"],
};

// C0 and C1 controls, DEL, the line and paragraph separators and the bidirectional controls: a finding quotes the
// commit message, which is untrusted, so none of them may reach a terminal or a check-run summary as itself.
const isUnsafe = (code: number): boolean =>
	code <= 0x1f ||
	(code >= 0x7f && code <= 0x9f) ||
	code === 0x2028 ||
	code === 0x2029 ||
	(code >= 0x202a && code <= 0x202e) ||
	(code >= 0x2066 && code <= 0x2069);

const neutralize = (text: string): string => {
	let out = "";
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0;
		out += isUnsafe(code) ? `\\u{${code.toString(16)}}` : char;
	}
	return out;
};

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * What {@link CommitRules.run} found: every finding in ruleset order, and whether the message passes.
 *
 * @public
 */
export class CommitReport extends Schema.Class<CommitReport>("CommitReport")({
	/** Every finding, rule by rule in ruleset order, each rule's in the order it reported them. */
	findings: Schema.Array(CommitFinding),
}) {
	/** A painter for {@link CommitReport.format} that styles with ANSI SGR colours. */
	static readonly ansi: (role: CommitReportRole, text: string) => string = (role, text) => {
		const [open, close] = SGR[role];
		return `${open}${text}${close}`;
	};

	/** Whether the message passes: no finding is an error. Warnings do not count. */
	get valid(): boolean {
		return !this.findings.some((finding) => finding.severity === "error");
	}

	/** How many findings are errors. */
	get errorCount(): number {
		return this.findings.filter((finding) => finding.severity === "error").length;
	}

	/** How many findings are warnings. */
	get warningCount(): number {
		return this.findings.filter((finding) => finding.severity === "warning").length;
	}

	/**
	 * Renders the report as text: one line per finding, a suggestion line under it when there is one, and a summary
	 * line. Plain by default, for a log or a check-run summary; pass `paint` for colour.
	 *
	 * @remarks
	 * Every control character, line separator and bidirectional control in a finding's text is written as an escape,
	 * a backslash, `u` and its code point in hex inside braces, since findings quote the untrusted message. A report
	 * with no finding renders as one line.
	 *
	 * ```text
	 * ✖ line 1  subject may not end with full stop  [subject-full-stop]
	 *   suggestion: feat: add a thing
	 * ⚠ line 2  body must have leading blank line  [body-leading-blank]
	 *
	 * ✖ 1 error, 1 warning
	 * ```
	 *
	 * @param options - the painter
	 */
	format(options?: CommitReportFormatOptions): string {
		const paint = options?.paint ?? ((_role: CommitReportRole, text: string) => text);
		if (this.findings.length === 0) return paint("summary", "✔ no problems found");
		const out: Array<string> = [];
		for (const finding of this.findings) {
			const mark = finding.severity === "error" ? paint("error", "✖") : paint("warning", "⚠");
			out.push(
				`${mark} ${paint("location", `line ${finding.line}`)}  ${neutralize(finding.message)}  ${paint("rule", `[${neutralize(finding.rule)}]`)}`,
			);
			if (finding.suggestion !== undefined) {
				out.push(`  ${paint("suggestion", `suggestion: ${neutralize(finding.suggestion)}`)}`);
			}
		}
		const errors = this.errorCount;
		const summary = `${errors > 0 ? "✖" : "⚠"} ${plural(errors, "error")}, ${plural(this.warningCount, "warning")}`;
		out.push("", paint(errors > 0 ? "error" : "warning", paint("summary", summary)));
		return out.join("\n");
	}
}

/**
 * Options for {@link CommitRules.signedOffBy}.
 *
 * @public
 */
export interface CommitSignedOffByOptions {
	/**
	 * The identity, or identities, one `Signed-off-by` footer must name, such as `"Ada Lovelace <ada@example.com>"`
	 * for the commit's author. Compared case-insensitively with runs of whitespace read as one space. Left out, any
	 * `Signed-off-by` footer passes.
	 */
	readonly identity?: string | ReadonlyArray<string>;
}

/**
 * Options for {@link CommitRules.conventional}. Every default is `@commitlint/config-conventional`'s.
 *
 * @public
 */
export interface CommitConventionalOptions {
	/** The allowed types. {@link CommitRules.conventionalTypes} by default. */
	readonly types?: ReadonlyArray<string>;
	/** The longest header, in code points. 100 by default. */
	readonly headerMaxLength?: number;
	/** The longest body line, in code points. 100 by default. */
	readonly bodyMaxLineLength?: number;
	/** The longest footer line, in code points. 100 by default. */
	readonly footerMaxLineLength?: number;
	/**
	 * Adds the `signed-off-by` rule, which config-conventional does not have: `true`, or its options. Off by default.
	 */
	readonly signedOffBy?: boolean | CommitSignedOffByOptions;
}

const lengthOf = (text: string): number => {
	let count = 0;
	for (const _ of text) count++;
	return count;
};

// commitlint's line-length exemptions (`@commitlint/ensure`'s `max-line-length`), same expressions and flags: a URL
// cannot be wrapped, and neither can a trailer naming a person, such as `Co-authored-by`.
const URL_IN_LINE = /\bhttps?:\/\/\S+/;
const TRAILER_WITH_EMAIL = /^[\w-]+:\s.*<[^<>\s@]+@[^<>\s@]+>\s*$/;

const isExemptFromLineLength = (line: string): boolean => URL_IN_LINE.test(line) || TRAILER_WITH_EMAIL.test(line);

const normalizeIdentity = (text: string): string => text.trim().replace(/\s+/gu, " ").toLowerCase();

const assertLimit = (rule: string, max: number): void => {
	if (!Number.isInteger(max) || max < 1) {
		throw new RangeError(`CommitRules.${rule}: the limit must be a positive integer, received ${max}`);
	}
};

const CONVENTIONAL_TYPES: ReadonlyArray<string> = [
	"build",
	"chore",
	"ci",
	"docs",
	"feat",
	"fix",
	"perf",
	"refactor",
	"revert",
	"style",
	"test",
];

const typeEnum = (types: ReadonlyArray<string> = CONVENTIONAL_TYPES): CommitRule => ({
	name: "type-enum",
	severity: "error",
	check: (message) => {
		const type = message.header.type;
		if (type === undefined || types.includes(type)) return [];
		const near = EditDistance.suggest(type, types);
		const first = near[0];
		return [
			{
				message: `type must be one of [${types.join(", ")}]`,
				...(first === undefined ? {} : { suggestion: message.header.text.replace(type, first) }),
			},
		];
	},
});

const typeEmpty = (): CommitRule => ({
	name: "type-empty",
	severity: "error",
	check: (message) => (message.header.type === undefined ? [{ message: "type may not be empty" }] : []),
});

const subjectEmpty = (): CommitRule => ({
	name: "subject-empty",
	severity: "error",
	check: (message) =>
		message.header.subject === undefined || message.header.subject.trim() === ""
			? [{ message: "subject may not be empty" }]
			: [],
});

const subjectFullStop = (): CommitRule => ({
	name: "subject-full-stop",
	severity: "error",
	check: (message) => {
		const subject = message.header.subject;
		if (subject === undefined || !subject.endsWith(".")) return [];
		let end = message.header.text.length;
		while (end > 0 && message.header.text[end - 1] === ".") end--;
		return [{ message: "subject may not end with full stop", suggestion: message.header.text.slice(0, end) }];
	},
});

const headerMaxLength = (max = 100): CommitRule => {
	assertLimit("headerMaxLength", max);
	return {
		name: "header-max-length",
		severity: "error",
		check: (message) => {
			const length = lengthOf(message.header.text);
			return length > max
				? [{ message: `header must not be longer than ${max} characters, current length is ${length}` }]
				: [];
		},
	};
};

const bodyLeadingBlank = (): CommitRule => ({
	name: "body-leading-blank",
	severity: "warning",
	check: (message) =>
		message.body !== undefined && !message.isAfterBlank(message.body.line)
			? [{ message: "body must have leading blank line", line: message.body.line }]
			: [],
});

const bodyMaxLineLength = (max = 100): CommitRule => {
	assertLimit("bodyMaxLineLength", max);
	return {
		name: "body-max-line-length",
		severity: "error",
		check: function* (message) {
			if (message.body === undefined) return;
			for (const entry of message.linesBetween(message.body.line, message.body.endLine)) {
				const length = lengthOf(entry.text);
				if (length > max && !isExemptFromLineLength(entry.text)) {
					yield {
						message: `body's lines must not be longer than ${max} characters, current length is ${length}`,
						line: entry.line,
					};
				}
			}
		},
	};
};

const footerLeadingBlank = (): CommitRule => ({
	name: "footer-leading-blank",
	severity: "warning",
	check: (message) => {
		const first = message.footers[0];
		return first !== undefined && !message.isAfterBlank(first.line)
			? [{ message: "footer must have leading blank line", line: first.line }]
			: [];
	},
});

const footerMaxLineLength = (max = 100): CommitRule => {
	assertLimit("footerMaxLineLength", max);
	return {
		name: "footer-max-line-length",
		severity: "error",
		check: function* (message) {
			// One pass over the lines with a cursor over the footers, both in raw-line order: a scan per footer would
			// be quadratic in a message of many footers.
			let at = 0;
			for (const entry of message.lines) {
				while (at < message.footers.length && (message.footers[at]?.endLine ?? 0) < entry.line) at++;
				const footer = message.footers[at];
				if (footer === undefined) return;
				if (entry.line < footer.line) continue;
				const length = lengthOf(entry.text);
				if (length > max && !isExemptFromLineLength(entry.text)) {
					yield {
						message: `footer's lines must not be longer than ${max} characters, current length is ${length}`,
						line: entry.line,
					};
				}
			}
		},
	};
};

const signedOffBy = (options?: CommitSignedOffByOptions): CommitRule => {
	const identities =
		options?.identity === undefined ? [] : typeof options.identity === "string" ? [options.identity] : options.identity;
	const wanted = identities.map(normalizeIdentity);
	return {
		name: "signed-off-by",
		severity: "error",
		check: (message) => {
			const footers = message.footersNamed("Signed-off-by");
			const last = message.lines[message.lines.length - 1]?.line ?? message.header.line;
			const expected = identities[0];
			const suggestion = expected === undefined ? {} : { suggestion: `Signed-off-by: ${expected}` };
			if (footers.length === 0) {
				return [{ message: "message must be signed off: add a Signed-off-by trailer", line: last, ...suggestion }];
			}
			if (wanted.length === 0 || footers.some((footer) => wanted.includes(normalizeIdentity(footer.value)))) {
				return [];
			}
			return [
				{
					message: `message must be signed off by ${identities.length === 1 ? expected : `one of ${identities.join(", ")}`}`,
					line: footers[0]?.line ?? last,
					...suggestion,
				},
			];
		},
	};
};

const conventional = (options?: CommitConventionalOptions): ReadonlyArray<CommitRule> => {
	const signed = options?.signedOffBy;
	return [
		typeEnum(options?.types),
		typeEmpty(),
		subjectEmpty(),
		subjectFullStop(),
		headerMaxLength(options?.headerMaxLength),
		bodyLeadingBlank(),
		bodyMaxLineLength(options?.bodyMaxLineLength),
		footerLeadingBlank(),
		footerMaxLineLength(options?.footerMaxLineLength),
		...(signed === undefined || signed === false ? [] : [signedOffBy(signed === true ? undefined : signed)]),
	];
};

/**
 * Commit-message rules as values and the runner over them: the commitlint workflow with no IO, for a hook, a CLI or
 * a Cloudflare Worker validating a pull request's squash commit.
 *
 * @remarks
 * A ruleset is a plain array of {@link CommitRule}s, so a house rule is appended and a built-in one is dropped or
 * re-graded with {@link CommitRules.configure}. The built-in rules carry commitlint's names and messages, and
 * {@link CommitRules.conventional} is `@commitlint/config-conventional`'s set at its severities: `type-enum`,
 * `type-empty`, `subject-empty`, `subject-full-stop`, `header-max-length` (100), `body-max-line-length` (100) and
 * `footer-max-line-length` (100) are errors, `body-leading-blank` and `footer-leading-blank` warnings. Lengths count
 * code points. As in commitlint, `body-max-line-length` and `footer-max-line-length` skip, however long, a line
 * holding an `http://` or `https://` URL and a `Token: Name <email>` trailer line. Not ported: `subject-case`,
 * `type-case`, `header-trim` and commitlint's default ignores (merge, revert, `fixup!` and `squash!` headers).
 *
 * Served from `@effected/git/commit`, which imports `effect` and `@effected/source` and no `node:` module.
 *
 * @example
 * ```ts
 * import { CommitRules, type CommitRule } from "@effected/git/commit";
 *
 * const scopeRequired: CommitRule = {
 *   name: "scope-required",
 *   severity: "error",
 *   check: (message) => (message.header.scope === undefined ? [{ message: "scope may not be empty" }] : []),
 * };
 *
 * const rules = [...CommitRules.conventional({ signedOffBy: true }), scopeRequired];
 * const report = CommitRules.run(rules, "feat: add a thing\n\nSigned-off-by: Ada <ada@example.com>\n");
 * report.valid; // => false: scope-required
 * console.log(report.format());
 * ```
 *
 * @public
 */
export class CommitRules {
	private constructor() {}

	/** config-conventional's types: build, chore, ci, docs, feat, fix, perf, refactor, revert, style and test. */
	static readonly conventionalTypes: ReadonlyArray<string> = CONVENTIONAL_TYPES;

	/**
	 * Runs every rule over a message and collects the findings. A string is parsed with {@link CommitMessage.parse}
	 * first. A report with a line left out points at the header's line.
	 *
	 * @param ruleset - the rules, in the order their findings are listed
	 * @param message - a parsed message, or the raw text
	 */
	static run(ruleset: ReadonlyArray<CommitRule>, message: CommitMessage | string): CommitReport {
		const parsed = typeof message === "string" ? CommitMessage.parse(message) : message;
		const findings: Array<CommitFinding> = [];
		for (const rule of ruleset) {
			for (const report of rule.check(parsed)) {
				findings.push(
					CommitFinding.make({
						rule: rule.name,
						severity: rule.severity,
						line: report.line ?? parsed.header.line,
						message: report.message,
						...(report.suggestion === undefined ? {} : { suggestion: report.suggestion }),
					}),
				);
			}
		}
		return CommitReport.make({ findings });
	}

	/**
	 * A ruleset with severities changed or rules dropped by name, each setting a severity or `"off"`, such as
	 * `"header-max-length": "warning"`. Every rule of a name is changed. A name that matches no rule is a
	 * programming mistake and throws a `RangeError` naming it, with the nearest rule name when there is one.
	 *
	 * @param ruleset - the rules
	 * @param settings - each rule name's new severity, or `"off"`
	 */
	static configure(
		ruleset: ReadonlyArray<CommitRule>,
		settings: Readonly<Record<string, CommitRuleSetting>>,
	): ReadonlyArray<CommitRule> {
		const names = ruleset.map((rule) => rule.name);
		for (const name of Object.keys(settings)) {
			if (!names.includes(name)) {
				const near = EditDistance.suggest(name, names)[0];
				throw new RangeError(
					`CommitRules.configure: no rule is named "${name}"${near === undefined ? "" : `; did you mean "${near}"?`}`,
				);
			}
		}
		const out: Array<CommitRule> = [];
		for (const rule of ruleset) {
			const setting = Object.hasOwn(settings, rule.name) ? settings[rule.name] : undefined;
			if (setting === "off") continue;
			out.push(setting === undefined || setting === rule.severity ? rule : { ...rule, severity: setting });
		}
		return out;
	}

	/**
	 * `type-enum` (error): a conventional header's type is one of `types`. The suggestion swaps in the nearest
	 * allowed type when one is two edits away or less. A header with no type passes; `type-empty` reports it.
	 */
	static readonly typeEnum: (types?: ReadonlyArray<string>) => CommitRule = typeEnum;

	/** `type-empty` (error): the header has a conventional type, so a header that is not conventional fails. */
	static readonly typeEmpty: () => CommitRule = typeEmpty;

	/** `subject-empty` (error): the header has a subject after `: `, so a header that is not conventional fails. */
	static readonly subjectEmpty: () => CommitRule = subjectEmpty;

	/** `subject-full-stop` (error): the subject does not end with `.`. The suggestion drops the full stops. */
	static readonly subjectFullStop: () => CommitRule = subjectFullStop;

	/** `header-max-length` (error): the header is at most `max` code points, 100 by default. */
	static readonly headerMaxLength: (max?: number) => CommitRule = headerMaxLength;

	/** `body-leading-blank` (warning): a blank line separates the body from the header. */
	static readonly bodyLeadingBlank: () => CommitRule = bodyLeadingBlank;

	/**
	 * `body-max-line-length` (error): every body line is at most `max` code points, 100 by default. A line holding
	 * an `http://` or `https://` URL is exempt, as is a `Token: Name <email>` trailer line.
	 */
	static readonly bodyMaxLineLength: (max?: number) => CommitRule = bodyMaxLineLength;

	/** `footer-leading-blank` (warning): a blank line comes before the first footer. */
	static readonly footerLeadingBlank: () => CommitRule = footerLeadingBlank;

	/**
	 * `footer-max-line-length` (error): every footer line, continuations included, is at most `max` code points. A
	 * line holding an `http://` or `https://` URL is exempt, as is a `Token: Name <email>` trailer line.
	 */
	static readonly footerMaxLineLength: (max?: number) => CommitRule = footerMaxLineLength;

	/**
	 * `signed-off-by` (error): a `Signed-off-by` footer is present, its token matched case-insensitively, naming one
	 * of `identity` when that is given. A missing sign-off points at the message's last line.
	 */
	static readonly signedOffBy: (options?: CommitSignedOffByOptions) => CommitRule = signedOffBy;

	/** `@commitlint/config-conventional`'s rules at its severities, plus `signed-off-by` on request. */
	static readonly conventional: (options?: CommitConventionalOptions) => ReadonlyArray<CommitRule> = conventional;
}
