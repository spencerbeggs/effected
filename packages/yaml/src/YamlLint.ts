// The lint engine: the rule-aware config schema and the `YamlLint`
// facade (`run`, `fix`, `builtins`). The rule model (`YamlLintContext`,
// `YamlRule`, `YamlLintDiagnostic`) is declared in `internal/lintRule.ts` — see
// the cycle-firewall note there — and re-exported here by name.
//
// The governing constraint: this is the pure half only. No file discovery, no
// config-file loading, no IO, no CLI — strings in, diagnostics or a fixed
// string out. The runner is someone else's tier.

import * as LineIndex from "@effected/source/LineIndex";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { composeAllDocuments, composeFirstDocument, nestsTooDeep } from "./internal/composer/document.js";
import type { RawDiagnostic } from "./internal/diagnostics.js";
import { isFatalCode } from "./internal/diagnostics.js";
import { YamlEdit } from "./internal/edit.js";
import type { LintLine, StyleObservation, YamlLintContext, YamlLintSeverity, YamlRule } from "./internal/lintRule.js";
import { YamlLintDiagnostic } from "./internal/lintRule.js";
import type { YamlNode } from "./internal/node.js";
import { YamlAlias, YamlMap, YamlScalar } from "./internal/node.js";
import { builtinOptionsSchemas, builtinRules } from "./internal/rules/catalog.js";
import { endsWithLineBreak } from "./internal/rules/util.js";
import { tokensOf } from "./internal/yamlToken.js";
import { YamlParseError } from "./Yaml.js";
import { documentFromRaw } from "./YamlDocument.js";

export type { LintLine, StyleObservation, YamlLintContext, YamlRule } from "./internal/lintRule.js";
export { StyleFloor, StyleVote, YamlLintDiagnostic, YamlLintSeverity } from "./internal/lintRule.js";

/** NUL, built at run time: a bundler may print a `\0` escape as a raw byte, which makes git read a bundle as binary. */
const NUL = String.fromCodePoint(0);

// ── Config ──────────────────────────────────────────────────────────────────

/**
 * One entry of the config `rules` map: a bare severity literal (the common
 * case), `"off"` to disable, or a typed per-rule options object (the tuning
 * case; may carry its own `severity`).
 *
 * @public
 */
export const YamlLintRuleSetting = Schema.Union([
	Schema.Literals(["error", "warning", "off"]),
	Schema.Record(Schema.String, Schema.Unknown),
]);

/**
 * The union type of one `rules`-map entry.
 *
 * @public
 */
export type YamlLintRuleSetting = typeof YamlLintRuleSetting.Type;

/** Rule-aware validation of the config `rules` map (undefined = valid). */
const validateRulesMap = (rules: { readonly [id: string]: YamlLintRuleSetting }): string | undefined => {
	for (const [id, entry] of Object.entries(rules)) {
		if (id === "parse-validity") {
			// Always-on rule #1: it cannot be demoted, disabled or configured.
			// Failing loud beats silently ignoring an entry that looks like it
			// does something.
			if (entry === "off" || entry === "warning") {
				return `Rule "parse-validity" is always-on and cannot be set to "${entry}"`;
			}
			if (typeof entry === "object") {
				return `Rule "parse-validity" accepts no options`;
			}
			continue;
		}
		if (typeof entry === "object") {
			const optionsSchema = builtinOptionsSchemas.get(id);
			// Custom rule ids carry opaque options the custom rule validates
			// itself; built-in options are validated against the rule's own
			// exported schema so a typo'd option fails here, typed, instead of
			// travelling as `unknown` into the rule.
			if (optionsSchema !== undefined) {
				// onExcessProperty: "error" — a typo'd option KEY fails loudly with
				// an UnexpectedKey issue naming the key, instead of decoding to {}
				// (v4 Structs strip unknown keys by default).
				const decoded = Schema.decodeUnknownResult(optionsSchema as Schema.Codec<unknown, unknown>, {
					onExcessProperty: "error",
				})(entry);
				if (Result.isFailure(decoded)) {
					return `Invalid options for rule "${id}": ${String(decoded.failure)}`;
				}
			}
		}
	}
	return undefined;
};

/**
 * The lint configuration: a `rules` map keying rule ids (built-in or custom)
 * to a severity literal or a typed per-rule options object.
 *
 * Validation is rule-aware for the built-in catalog — a mistyped option on a
 * built-in rule fails schema validation with a typed error naming the rule,
 * and any attempt to demote or disable the always-on `parse-validity` rule
 * is rejected. Custom rule ids are accepted with a bare severity or an
 * opaque options object the custom rule validates itself.
 *
 * Presets ship as the statics {@link YamlLintConfig.default} and
 * {@link YamlLintConfig.relaxed} — composing one is object spread over a
 * static, not an `extends` string resolution step (this package owns no
 * config-file loader).
 *
 * @public
 */
export class YamlLintConfig extends Schema.Class<YamlLintConfig>("YamlLintConfig")({
	rules: Schema.Record(Schema.String, YamlLintRuleSetting).pipe(Schema.check(Schema.makeFilter(validateRulesMap))),
}) {
	/**
	 * The default preset: the built-in rules at their default settings. The
	 * `quoted-strings` rule defaults to DOUBLE quotes here.
	 */
	static readonly default: YamlLintConfig = YamlLintConfig.make({
		rules: {
			"line-length": "error",
			"trailing-spaces": "error",
			"empty-lines": "error",
			"eof-newline": "error",
			"key-duplicates": "error",
			"quoted-strings": { quoteType: "double" },
			truthy: "error",
			"comments-spacing": "error",
			"colon-spacing": "error",
			"hyphen-spacing": "error",
			indentation: "error",
		},
	});

	/** The relaxed preset: style rules demoted to warnings. */
	static readonly relaxed: YamlLintConfig = YamlLintConfig.make({
		rules: {
			"line-length": "warning",
			"trailing-spaces": "warning",
			"empty-lines": "warning",
			"eof-newline": "warning",
			"key-duplicates": "error",
			"quoted-strings": { quoteType: "double", severity: "warning" },
			truthy: "warning",
			"comments-spacing": "warning",
			"colon-spacing": "warning",
			"hyphen-spacing": "warning",
			indentation: "warning",
		},
	});
}

// ── Context construction ────────────────────────────────────────────────────

/**
 * Split the indexed text into positioned lines: one per `LineIndex` line,
 * under the same `\n` / `\r\n` / bare `\r` rule the tokens and
 * diagnostics use, so a rule may index `ctx.lines` by any token's or
 * diagnostic's `line`. Line text excludes the terminator whole — for CRLF
 * input the `\r` is part of the terminator and is stripped too, so every rule
 * sees the same line content regardless of line-ending style. The final empty
 * segment after a trailing line break is not a line, and empty input has no lines:
 * rules that count blank lines must not see a phantom line.
 */
const buildLines = (index: LineIndex.LineIndex): ReadonlyArray<LintLine> => {
	if (index.text === "") return [];
	const count = endsWithLineBreak(index.text) ? index.lineCount - 1 : index.lineCount;
	const lines: Array<LintLine> = [];
	for (let number = 0; number < count; number++) {
		lines.push({ text: index.lineText(number), offset: index.lineStart(number), number });
	}
	return lines;
};

/**
 * Build the eager lint context: index the text once, tokenize once, compose
 * once (through the RECOVERED path, so the context exists for malformed
 * input too — the `parse-validity` rule reports what went wrong).
 */
const buildContext = (text: string): YamlLintContext => {
	const index = LineIndex.make(text);
	return {
		text,
		lines: buildLines(index),
		tokens: tokensOf(index),
		// uniqueKeys: false — duplicate-key POLICY belongs to the configurable
		// `key-duplicates` rule, so the engine's own duplicate warnings are
		// switched off here and `parse-validity` never double-reports them.
		document: documentFromRaw(composeFirstDocument(text, { uniqueKeys: false }), () => index),
	};
};

// ── Style evidence ───────────────────────────────────────────────────

/**
 * An accumulated tally of one {@link StyleVote} spelling: how many times a
 * `value` was voted for a `(rule, dimension)` pair, and the position of the
 * FIRST occurrence seen (merging keeps the left operand's position, so on a
 * multi-file merge the first file that exhibited the spelling names it).
 *
 * @public
 */
export class StyleVoteTally extends Schema.Class<StyleVoteTally>("StyleVoteTally")({
	rule: Schema.String,
	dimension: Schema.String,
	value: Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
	count: Schema.Number,
	offset: Schema.Number,
	length: Schema.Number,
	line: Schema.Number,
	character: Schema.Number,
}) {}

/**
 * An accumulated {@link StyleFloor} for a `(rule, dimension)` pair: the
 * largest value the observed sources prove the limit is AT LEAST. Merging
 * takes the maximum. Floors are informational — never resolved into config
 * options (see {@link StyleFloor}).
 *
 * @public
 */
export class StyleFloorTally extends Schema.Class<StyleFloorTally>("StyleFloorTally")({
	rule: Schema.String,
	dimension: Schema.String,
	value: Schema.Number,
}) {}

/** Canonical histogram key for a vote value — type-discriminating (`"2"` ≠ `2`, `"true"` ≠ `true`). */
const valueKey = (value: string | number | boolean): string => `${typeof value}:${String(value)}`;

const byTallyOrder = (
	a: { readonly rule: string; readonly dimension: string },
	b: { readonly rule: string; readonly dimension: string },
	aKey: string,
	bKey: string,
): number =>
	a.rule < b.rule
		? -1
		: a.rule > b.rule
			? 1
			: a.dimension < b.dimension
				? -1
				: a.dimension > b.dimension
					? 1
					: aKey < bKey
						? -1
						: aKey > bKey
							? 1
							: 0;

/**
 * Per-dimension style evidence: what the observed sources say about
 * each inferable `(rule, dimension)` — vote histograms with first-seen
 * positions, and measured floors.
 *
 * Evidence is a MONOID: {@link StyleEvidence.empty} is the identity and
 * {@link StyleEvidence.combine} is associative, so multi-file inference is
 * observe-per-file, merge, resolve — and the N-file loop stays the caller's
 * (no IO enters the package). `combine` normalizes: counts of the same
 * `(rule, dimension, value)` add, the left operand's first-seen position
 * wins, floors take the maximum, and the result is canonically sorted — so
 * every value `observe`/`combine`/`fromObservations` produces is canonical
 * and the monoid laws hold structurally over them.
 *
 * @public
 */
export class StyleEvidence extends Schema.Class<StyleEvidence>("StyleEvidence")({
	votes: Schema.Array(StyleVoteTally),
	floors: Schema.Array(StyleFloorTally),
}) {
	/** The monoid identity: no observations. */
	static readonly empty: StyleEvidence = StyleEvidence.make({ votes: [], floors: [] });

	/**
	 * Merge two bodies of evidence (associative; {@link StyleEvidence.empty}
	 * is the identity). Vote counts add, the left operand's first-seen
	 * position wins per spelling, floors take the maximum.
	 */
	static combine(a: StyleEvidence, b: StyleEvidence): StyleEvidence {
		const votes = new Map<string, StyleVoteTally>();
		for (const tally of [...a.votes, ...b.votes]) {
			const key = `${tally.rule}${NUL}${tally.dimension}${NUL}${valueKey(tally.value)}`;
			const seen = votes.get(key);
			votes.set(key, seen === undefined ? tally : StyleVoteTally.make({ ...seen, count: seen.count + tally.count }));
		}
		const floors = new Map<string, StyleFloorTally>();
		for (const floor of [...a.floors, ...b.floors]) {
			const key = `${floor.rule}${NUL}${floor.dimension}`;
			const seen = floors.get(key);
			floors.set(key, seen === undefined || floor.value > seen.value ? floor : seen);
		}
		return StyleEvidence.make({
			votes: [...votes.values()].sort((x, y) => byTallyOrder(x, y, valueKey(x.value), valueKey(y.value))),
			floors: [...floors.values()].sort((x, y) => byTallyOrder(x, y, "", "")),
		});
	}

	/**
	 * Build canonical evidence from one rule's raw observations — the
	 * homomorphism from observation lists into the monoid
	 * (`fromObservations(r, [...a, ...b])` equals
	 * `combine(fromObservations(r, a), fromObservations(r, b))`). `observe`
	 * uses it per rule; it is public so custom tooling can construct evidence
	 * without a {@link YamlLintContext}.
	 */
	static fromObservations(rule: string, observations: Iterable<StyleObservation>): StyleEvidence {
		let acc = StyleEvidence.empty;
		for (const observation of observations) {
			// Branch on the `_tag` discriminator, never `instanceof`: class
			// instances are structurally assignable, so a custom rule may yield a
			// PLAIN OBJECT shaped like a vote, and it must still tally as one.
			acc = StyleEvidence.combine(
				acc,
				observation._tag === "StyleVote"
					? StyleEvidence.make({
							votes: [
								StyleVoteTally.make({
									rule,
									count: 1,
									dimension: observation.dimension,
									value: observation.value,
									offset: observation.offset,
									length: observation.length,
									line: observation.line,
									character: observation.character,
								}),
							],
							floors: [],
						})
					: StyleEvidence.make({
							votes: [],
							floors: [StyleFloorTally.make({ rule, dimension: observation.dimension, value: observation.value })],
						}),
			);
		}
		return acc;
	}
}

/**
 * One strict-resolution conflict: a `(rule, dimension)` whose observed
 * spellings disagree. `candidates` carries every spelling with its count and
 * first-seen position, ordered by count descending (dominant first).
 *
 * @public
 */
export class StyleConflict extends Schema.Class<StyleConflict>("StyleConflict")({
	rule: Schema.String,
	dimension: Schema.String,
	candidates: Schema.Array(StyleVoteTally),
}) {}

/**
 * Raised by strict config inference when observed evidence is not unanimous:
 * carries every conflicting `(rule, dimension)` as a structured
 * {@link StyleConflict} — dimension, all spellings, counts and positions —
 * never a collapsed `reason` string (the structure-preserving-errors house
 * rule). Unobserved dimensions never conflict: they fall back to the base
 * config's defaults.
 *
 * @remarks
 * The `message` renders each candidate's first-seen position 1-based
 * (`line + 1:character + 1`) for human readers; the structured
 * {@link StyleVoteTally} `line`/`character` fields stay 0-based.
 *
 * @public
 */
export class YamlStyleConflictError extends Schema.TaggedError<YamlStyleConflictError>()("YamlStyleConflictError", {
	conflicts: Schema.Array(StyleConflict),
}) {
	override get message(): string {
		return this.conflicts
			.map(
				(conflict) =>
					`Conflicting style for ${conflict.rule}.${conflict.dimension}: ${conflict.candidates
						.map((c) => `${JSON.stringify(c.value)} (${c.count}×, first at ${c.line + 1}:${c.character + 1})`)
						.join(" vs ")}`,
			)
			.join("; ");
	}
}

/** Group canonical vote tallies by rule, then dimension (order-preserving). */
const groupVotes = (evidence: StyleEvidence): Map<string, Map<string, Array<StyleVoteTally>>> => {
	const byRule = new Map<string, Map<string, Array<StyleVoteTally>>>();
	for (const tally of evidence.votes) {
		const dims = byRule.get(tally.rule) ?? new Map<string, Array<StyleVoteTally>>();
		const tallies = dims.get(tally.dimension) ?? [];
		tallies.push(tally);
		dims.set(tally.dimension, tallies);
		byRule.set(tally.rule, dims);
	}
	return byRule;
};

/**
 * Overlay resolved option picks onto the base config. A base entry keeps its
 * severity (a bare `"warning"` becomes `{ severity: "warning", ...picks }`);
 * an explicit `"off"` outranks inference and is left untouched; a rule the
 * base does not mention is added as a plain options entry.
 */
const overlayConfig = (
	base: YamlLintConfig,
	picks: Map<string, Map<string, string | number | boolean>>,
): YamlLintConfig => {
	const rules: Record<string, YamlLintRuleSetting> = { ...base.rules };
	for (const [ruleId, dims] of picks) {
		const entry = rules[ruleId];
		if (entry === "off") continue;
		const merged: Record<string, unknown> = {};
		if (typeof entry === "object") Object.assign(merged, entry);
		else if (entry === "warning") merged.severity = "warning";
		for (const [dimension, value] of dims) merged[dimension] = value;
		rules[ruleId] = merged as YamlLintRuleSetting;
	}
	return YamlLintConfig.make({ rules });
};

/** The observation loop shared by `observe` and the infer conveniences. */
const observeContext = (ctx: YamlLintContext, rules: ReadonlyArray<YamlRule>): StyleEvidence => {
	let evidence = StyleEvidence.empty;
	for (const rule of rules) {
		if (rule.infer === undefined) continue;
		evidence = StyleEvidence.combine(evidence, StyleEvidence.fromObservations(rule.id, rule.infer(ctx)));
	}
	return evidence;
};

const resolveStrictEvidence = (
	evidence: StyleEvidence,
	base: YamlLintConfig,
): Result.Result<YamlLintConfig, YamlStyleConflictError> => {
	const conflicts: Array<StyleConflict> = [];
	const picks = new Map<string, Map<string, string | number | boolean>>();
	for (const [ruleId, dims] of groupVotes(evidence)) {
		for (const [dimension, tallies] of dims) {
			if (tallies.length > 1) {
				conflicts.push(
					StyleConflict.make({
						rule: ruleId,
						dimension,
						candidates: [...tallies].sort((a, b) => b.count - a.count),
					}),
				);
				continue;
			}
			const only = tallies[0] as StyleVoteTally;
			const dimPicks = picks.get(ruleId) ?? new Map<string, string | number | boolean>();
			dimPicks.set(dimension, only.value);
			picks.set(ruleId, dimPicks);
		}
	}
	if (conflicts.length > 0) return Result.fail(new YamlStyleConflictError({ conflicts }));
	return Result.succeed(overlayConfig(base, picks));
};

const resolveLenientEvidence = (evidence: StyleEvidence, base: YamlLintConfig): YamlLintConfig => {
	const picks = new Map<string, Map<string, string | number | boolean>>();
	for (const [ruleId, dims] of groupVotes(evidence)) {
		for (const [dimension, tallies] of dims) {
			// Dominant = plurality: highest count wins; a tie breaks to the first
			// tally in canonical (value-key) order, so the pick is deterministic.
			let dominant = tallies[0] as StyleVoteTally;
			for (const tally of tallies) {
				if (tally.count > dominant.count) dominant = tally;
			}
			const dimPicks = picks.get(ruleId) ?? new Map<string, string | number | boolean>();
			dimPicks.set(dimension, dominant.value);
			picks.set(ruleId, dimPicks);
		}
	}
	return overlayConfig(base, picks);
};

/**
 * A lenient inference report: the inferred config plus the residual — the
 * diagnostics that config still produces on the observed text ("here is your
 * config, and the places that do not match it").
 *
 * @public
 */
export interface YamlLintInference {
	readonly config: YamlLintConfig;
	readonly residual: ReadonlyArray<YamlLintDiagnostic>;
}

/**
 * Why {@link YamlLint.fixReport} left a fix out. `"overlap"`: it overlaps, or
 * starts at the same offset as, a fix earlier in {@link YamlLint.run} order.
 * `"value-change"`: applying it on top of the fixes already kept changes what
 * the text composes to. `"unverified"`: the re-parse budget ran out before it
 * could be checked.
 *
 * @public
 */
export type YamlLintWithheldReason = "overlap" | "value-change" | "unverified";

/**
 * A fix {@link YamlLint.fixReport} did not apply: the finding that carries it
 * (still reported by {@link YamlLint.run}) and the reason.
 *
 * @public
 */
export interface YamlLintWithheldFix {
	readonly diagnostic: YamlLintDiagnostic;
	readonly reason: YamlLintWithheldReason;
}

/**
 * What {@link YamlLint.fixReport} did: the fixed `text`, the findings whose
 * fix was `applied`, and the fixes it `withheld`, each in
 * {@link YamlLint.run} order.
 *
 * @public
 */
export interface YamlLintFixReport {
	readonly text: string;
	readonly applied: ReadonlyArray<YamlLintDiagnostic>;
	readonly withheld: ReadonlyArray<YamlLintWithheldFix>;
}

// ── Fix guard ───────────────────────────────────────────────────────────────

/**
 * The most trial compositions one `fix` call spends deciding which fixes to
 * keep. It bounds the work on input built to make every fix change the
 * value: past it, the fixes not yet checked are withheld as `"unverified"`.
 */
const MAX_FIX_TRIALS = 128;

/**
 * A node as the composer read it, without positions, comments or source
 * style: kind, anchor, tag and content. A scalar keeps its type beside its
 * text, so `1` and `"1"`, and `0` and `-0`, stay apart.
 */
const nodeShape = (node: YamlNode | null): unknown => {
	if (node === null) return null;
	if (node instanceof YamlAlias) return ["alias", node.name];
	const anchor = node.anchor ?? null;
	const tag = node.tag ?? null;
	if (node instanceof YamlScalar) {
		const value = node.value;
		return ["scalar", anchor, tag, typeof value, Object.is(value, -0) ? "-0" : String(value)];
	}
	if (node instanceof YamlMap) {
		return ["map", anchor, tag, node.items.map((pair) => [nodeShape(pair.key), nodeShape(pair.value)])];
	}
	return ["seq", anchor, tag, node.items.map(nodeShape)];
};

/**
 * What `text` composes to, as one comparable string: every document of the
 * stream in order, each as its {@link nodeShape} beside the diagnostics that
 * make `Yaml.parseAll` fail (fatal codes and duplicate keys). Two texts with
 * the same composition give `Yaml.parseAll` the same answer: the same
 * values, or a failure both times.
 */
const compositionOf = (text: string): string => {
	const { documents, streamErrors } = composeAllDocuments(text, {});
	const fatalCodes = (records: ReadonlyArray<RawDiagnostic>): ReadonlyArray<string> =>
		records.filter((record) => isFatalCode(record.code)).map((record) => record.code);
	// Reading stops at a document that nests past the limit, so no change in it
	// or after it would show: the text itself stands for what was not read.
	const last = documents.at(-1);
	if (last !== undefined && nestsTooDeep(last)) return text;
	return JSON.stringify([
		fatalCodes(streamErrors),
		documents.map((document) => [
			fatalCodes(document.errors),
			document.warnings.filter((warning) => warning.code === "DuplicateKey").length,
			nodeShape(document.contents),
		]),
	]);
};

/**
 * Decide which of `edits` (non-overlapping, in offset order, positioned
 * against `text`) to keep so the result composes as `text` does. One trial
 * applies every edit; when that changes the composition the set is halved
 * and each half tried on top of what is already kept, down to the single
 * edits that change it. Every trial applies a subset to the ORIGINAL text,
 * so no position is ever re-derived, and the kept set is always one a trial
 * verified.
 *
 * Trials are at most `min(2n - 1, MAX_FIX_TRIALS)` for `n` edits, and about
 * `1 + 2 * d * log2(n)` when `d` of them change the value.
 *
 * `@effected/markdown-lint` holds a copy of this search
 * (`src/internal/content.ts`), because its root may not reach this package.
 * `__test__/settle-fixes-copies.test.ts` at the workspace root holds the two
 * to one behaviour: change both.
 */
const settleFixes = (
	text: string,
	edits: ReadonlyArray<YamlEdit>,
): { readonly kept: ReadonlyArray<YamlEdit>; readonly verdicts: ReadonlyArray<YamlLintWithheldReason | "applied"> } => {
	const verdicts: Array<YamlLintWithheldReason | "applied"> = edits.map(() => "unverified");
	const original = compositionOf(text);
	const kept: Array<YamlEdit> = [];
	let trials = 0;
	// Answers whether the whole block was kept. `knownUnsafe` skips the trial
	// for a block already known to change the composition on top of `kept`.
	const settle = (from: number, to: number, knownUnsafe: boolean): boolean => {
		if (!knownUnsafe) {
			if (trials >= MAX_FIX_TRIALS) return false;
			trials++;
			const block = edits.slice(from, to);
			if (compositionOf(YamlEdit.applyAll(text, [...kept, ...block])) === original) {
				for (let index = from; index < to; index++) {
					kept.push(edits[index] as YamlEdit);
					verdicts[index] = "applied";
				}
				return true;
			}
		}
		if (to - from === 1) {
			verdicts[from] = "value-change";
			return false;
		}
		const middle = (from + to) >>> 1;
		// With the left half kept whole, `kept` plus the right half is the very
		// set that just failed, so the right half needs no trial of its own.
		settle(middle, to, settle(from, middle, false));
		return false;
	};
	settle(0, edits.length, false);
	return { kept, verdicts };
};

// ── Facade ──────────────────────────────────────────────────────────────────

/** Resolve the effective severity of a configured entry. */
const resolveSeverity = (entry: YamlLintRuleSetting): YamlLintSeverity => {
	if (entry === "error" || entry === "warning") return entry;
	if (typeof entry === "object" && (entry.severity === "error" || entry.severity === "warning")) {
		return entry.severity;
	}
	return "error";
};

const byPosition = (a: YamlLintDiagnostic, b: YamlLintDiagnostic): number =>
	a.offset - b.offset || a.length - b.length || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0);

/**
 * The rule loop shared by `run` and `fix` over one already-built context —
 * `fix` must not tokenize and compose the same input twice.
 */
const runRules = (
	ctx: YamlLintContext,
	rules: ReadonlyArray<YamlRule>,
	config: YamlLintConfig,
): ReadonlyArray<YamlLintDiagnostic> => {
	const out: Array<YamlLintDiagnostic> = [];
	for (const rule of rules) {
		const alwaysOn = rule.id === "parse-validity";
		const entry = alwaysOn ? "error" : config.rules[rule.id];
		if (entry === undefined || entry === "off") continue;
		const severity = resolveSeverity(entry);
		const options = typeof entry === "object" ? entry : undefined;
		for (const diagnostic of rule.check(ctx, options)) {
			out.push(
				alwaysOn || diagnostic.severity === severity ? diagnostic : new YamlLintDiagnostic({ ...diagnostic, severity }),
			);
		}
	}
	return out.sort(byPosition);
};

/**
 * Lints YAML text against a rule set, applies the rules' non-overlapping
 * fixes, and infers a lint config from the style a corpus already follows.
 * Not instantiable.
 *
 * @example
 * ```ts
 * import { YamlLint, YamlLintConfig } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * const text = "a:   1\nb: 2   \n";
 *
 * const diagnostics = YamlLint.run(text, YamlLint.builtins, YamlLintConfig.default);
 * // => a colon-spacing finding on line 0 and a trailing-spaces finding on line 1 (zero-based)
 *
 * const fixed = YamlLint.fix(text, YamlLint.builtins, YamlLintConfig.default);
 * if (Result.isSuccess(fixed)) {
 *   fixed.success; // "a: 1\nb: 2\n"
 * }
 * ```
 *
 * @remarks
 * Pure and synchronous throughout — the lint engine is the pure half only:
 * strings in, diagnostics or a fixed string out. File discovery, config-file
 * loading and autofix-to-disk belong to a consumer's tier, not here.
 *
 * @public
 */
export class YamlLint {
	private constructor() {}

	/**
	 * The built-in rule catalog. Custom usage is array concatenation:
	 * `YamlLint.run(text, [...YamlLint.builtins, myRule], config)`.
	 */
	static readonly builtins: ReadonlyArray<YamlRule> = builtinRules;

	/**
	 * Run `rules` over `text` under `config`, returning every finding sorted
	 * by position.
	 *
	 * Document-driven rules see the FIRST document of the stream (split the
	 * stream to lint every document; `Yaml.parse` refuses a stream of several
	 * and the linter does not), while token- and line-driven rules cover the full source —
	 * see {@link YamlLintContext}.
	 *
	 * A rule runs when its config entry is a severity or an options object;
	 * `"off"` and absent entries skip it — except `parse-validity`, which is
	 * always-on. The resolved severity (explicit-in-options, else the bare
	 * literal, else `"error"`) overrides what the rule emitted, again except
	 * for `parse-validity`, whose bridged engine diagnostics keep the
	 * engine's own grading.
	 *
	 * @param text - The YAML source to lint.
	 * @param rules - The rules to run, e.g. {@link YamlLint.builtins}.
	 * @param config - The {@link YamlLintConfig} choosing each rule's severity
	 *   and options.
	 * @returns Every finding, sorted by position.
	 */
	static run(text: string, rules: ReadonlyArray<YamlRule>, config: YamlLintConfig): ReadonlyArray<YamlLintDiagnostic> {
		return runRules(buildContext(text), rules, config);
	}

	/**
	 * Run `rules` and apply their surgical fixes, returning the fixed text.
	 * {@link YamlLint.fixReport} without the report: use that to learn which
	 * fixes were applied and which were withheld.
	 *
	 * A fix never changes what the text composes to. The result gives
	 * `Yaml.parseAll` the answer the input gives it (the same values in the
	 * same documents, or a failure both times), with every anchor, alias and
	 * tag unchanged. A fix that would change it is withheld and its finding
	 * stays reported by {@link YamlLint.run}.
	 *
	 * @param text - The YAML source to fix.
	 * @param rules - The rules to run, e.g. {@link YamlLint.builtins}.
	 * @param config - The {@link YamlLintConfig} choosing each rule's severity
	 *   and options.
	 * @returns A `Result` succeeding with the fixed text, or failing with
	 *   {@link YamlParseError}.
	 */
	static fix(
		text: string,
		rules: ReadonlyArray<YamlRule>,
		config: YamlLintConfig,
	): Result.Result<string, YamlParseError> {
		return Result.map(YamlLint.fixReport(text, rules, config), (report) => report.text);
	}

	/**
	 * Run `rules`, apply their surgical fixes, and report what was done: the
	 * fixed text, the findings whose fix was applied, and each fix withheld
	 * with its reason.
	 *
	 * Fails with {@link YamlParseError} when the FIRST document of the stream
	 * has a fatal parse error — a document the engine cannot compose is not
	 * safely fixable. A stream of several documents is accepted, unlike by
	 * `Yaml.parse`: the later ones are not composed for the rules (split the
	 * stream to lint every document), though token- and
	 * line-driven fixes still cover the full source.
	 *
	 * Fixes route exclusively through `YamlEdit.applyAll` (never a reformat),
	 * so applying them is comment-safe by construction. Three things withhold
	 * a fix, and a withheld fix's finding stays reported by
	 * {@link YamlLint.run}:
	 *
	 * - `"overlap"`: two fixes overlap, or start at the same offset, and the
	 *   earlier one in {@link YamlLint.run} order (position, then rule id)
	 *   wins.
	 * - `"value-change"`: the fixed text is composed again and compared with
	 *   the input, over every document of the stream: node kinds, scalar
	 *   values, anchors, aliases and tags, and the diagnostics that make
	 *   `Yaml.parseAll` fail. Comments, positions and quoting style are not
	 *   compared. When the fixes together change that, the set is halved until
	 *   the fixes responsible are found, and only those are withheld. So the
	 *   result always gives `Yaml.parseAll` the answer the input gives it,
	 *   whatever a rule's own checks missed.
	 * - `"unverified"`: finding the fixes responsible is bounded. `n` fixes
	 *   cost at most `min(2n - 1, 128)` trial compositions, one when no fix
	 *   changes the value, and a fix not reached within the bound is withheld.
	 *
	 * @param text - The YAML source to fix.
	 * @param rules - The rules to run, e.g. {@link YamlLint.builtins}.
	 * @param config - The {@link YamlLintConfig} choosing each rule's severity
	 *   and options.
	 * @returns A `Result` succeeding with a {@link YamlLintFixReport}, or
	 *   failing with {@link YamlParseError}.
	 */
	static fixReport(
		text: string,
		rules: ReadonlyArray<YamlRule>,
		config: YamlLintConfig,
	): Result.Result<YamlLintFixReport, YamlParseError> {
		// One context serves both the fatal-parse gate and the rule loop —
		// tokenize once, compose once. DuplicateKey is not a fatal code, so the
		// context's uniqueKeys-disabled compose sees the same fatal set the
		// default compose would.
		const ctx = buildContext(text);
		const fatal = ctx.document.errors.filter((e) => isFatalCode(e.code));
		if (fatal.length > 0) {
			return Result.fail(new YamlParseError({ diagnostics: fatal, input: text }));
		}
		const candidates: Array<YamlLintDiagnostic> = [];
		const edits: Array<YamlEdit> = [];
		const withheld: Array<YamlLintWithheldFix> = [];
		let lastEnd = -1;
		let lastOffset = -1;
		for (const diagnostic of runRules(ctx, rules, config)) {
			const fix = diagnostic.fix;
			if (fix === undefined) continue;
			// Overlapping — and same-offset (two zero-length insertions at one
			// position would apply in arbitrary order) — earlier fix wins.
			if (fix.offset < lastEnd || fix.offset === lastOffset) {
				withheld.push({ diagnostic, reason: "overlap" });
				continue;
			}
			candidates.push(diagnostic);
			edits.push(fix);
			lastEnd = fix.offset + fix.length;
			lastOffset = fix.offset;
		}
		if (edits.length === 0) return Result.succeed({ text, applied: [], withheld });
		// The rules' own checks keep a fix off content in the common case; the
		// re-composition here is what makes it a guarantee.
		const { kept, verdicts } = settleFixes(text, edits);
		const applied: Array<YamlLintDiagnostic> = [];
		candidates.forEach((diagnostic, index) => {
			const verdict = verdicts[index] as YamlLintWithheldReason | "applied";
			if (verdict === "applied") applied.push(diagnostic);
			else withheld.push({ diagnostic, reason: verdict });
		});
		return Result.succeed({
			text: YamlEdit.applyAll(text, kept),
			applied,
			withheld: withheld.sort((a, b) => byPosition(a.diagnostic, b.diagnostic)),
		});
	}

	/**
	 * Observe the style `text` already follows: run every rule's
	 * optional `infer` hook over one eagerly-built context and merge the
	 * observations into canonical {@link StyleEvidence}. Pure and total —
	 * strings in, evidence out; observing N files is N `observe` calls merged
	 * with {@link StyleEvidence.combine}, and the N-file loop stays the
	 * caller's (no IO enters the package).
	 */
	static observe(text: string, rules: ReadonlyArray<YamlRule>): StyleEvidence {
		return observeContext(buildContext(text), rules);
	}

	/**
	 * Strict resolution: every OBSERVED dimension must be unanimous, and the
	 * unanimous picks overlay `base` (default {@link YamlLintConfig.default})
	 * into an exact config. Conflicting evidence fails with
	 * {@link YamlStyleConflictError} naming every conflicting dimension, all
	 * spellings, counts and first-seen positions. Unobserved is NOT
	 * conflicting: a corpus with no comments says nothing about
	 * `comments-spacing`, so that dimension falls back to `base` rather than
	 * failing. A rule `base` sets to `"off"` stays off — an explicit disable
	 * outranks inference.
	 */
	static resolveStrict(
		evidence: StyleEvidence,
		base: YamlLintConfig = YamlLintConfig.default,
	): Result.Result<YamlLintConfig, YamlStyleConflictError> {
		return resolveStrictEvidence(evidence, base);
	}

	/**
	 * Lenient resolution: the dominant (plurality) spelling per observed
	 * dimension overlays `base` (default {@link YamlLintConfig.default}); a
	 * tie breaks deterministically to the first candidate in canonical
	 * value order. Total — lenient resolution cannot fail; the places that do
	 * not match the inferred config surface as the residual report (run the
	 * lint with the inferred config, or use {@link YamlLint.inferLenient}).
	 */
	static resolveLenient(evidence: StyleEvidence, base: YamlLintConfig = YamlLintConfig.default): YamlLintConfig {
		return resolveLenientEvidence(evidence, base);
	}

	/**
	 * Single-text strict inference: `observe` then {@link YamlLint.resolveStrict}
	 * in one step. Multi-file callers observe each file and merge with
	 * {@link StyleEvidence.combine} before resolving.
	 */
	static inferStrict(
		text: string,
		rules: ReadonlyArray<YamlRule>,
		base: YamlLintConfig = YamlLintConfig.default,
	): Result.Result<YamlLintConfig, YamlStyleConflictError> {
		return resolveStrictEvidence(YamlLint.observe(text, rules), base);
	}

	/**
	 * Single-text lenient inference: `observe`, resolve dominant picks over
	 * `base`, then run the lint with the inferred config — returning the
	 * config AND the residual diagnostics it still produces ("here is your
	 * config, and the places that do not match it"). One context serves both
	 * the observation and the residual run. Multi-file callers compose the
	 * primitives instead: observe each file, {@link StyleEvidence.combine},
	 * {@link YamlLint.resolveLenient}, then {@link YamlLint.run} per file.
	 */
	static inferLenient(
		text: string,
		rules: ReadonlyArray<YamlRule>,
		base: YamlLintConfig = YamlLintConfig.default,
	): YamlLintInference {
		const ctx = buildContext(text);
		const config = resolveLenientEvidence(observeContext(ctx, rules), base);
		return { config, residual: runRules(ctx, rules, config) };
	}
}
