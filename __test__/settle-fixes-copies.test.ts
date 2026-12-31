import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Option, Result } from "effect";
import { assert, describe, it } from "vitest";

/**
 * One search decides which fixes a lint may apply, and it is written twice: `settleEdits` in
 * `packages/yaml/src/internal/settle-edits.ts` and `settleFixes` in `packages/markdown/src/internal/lint/content.ts`. One trial applies every fix;
 * when that damages the document the set is halved, down to the fixes responsible, within a budget of trials.
 * `markdown`'s root may reach no format engine, so the two have no shared home that is not new public API.
 *
 * What the copies check a trial with is each package's own, so they are compared by what they do: one plan of fixes is
 * written out as YAML and as markdown, and the public fix report of each must reach the same verdicts. A plan longer
 * than the budget shows the order the trials ran in, since the fixes left unverified are the ones not reached.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A package's source module, loaded by path: the root program lists no package source (TS6307). */
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(join(ROOT, file)).href)) as T;

type Line = readonly [text: string, ...fixes: ReadonlyArray<readonly [at: number, length: number, content: string]>];

interface Edit {
	readonly offset: number;
	readonly length: number;
	readonly content: string;
}
interface Made<A> {
	readonly make: (fields: Record<string, unknown>) => A;
}
interface Report<A> {
	readonly text: string;
	readonly withheld: ReadonlyArray<{ readonly diagnostic: A; readonly reason: string }>;
}

const { YamlEdit, YamlLint } = await load<{
	readonly YamlEdit: { readonly YamlEdit: Made<Edit> };
	readonly YamlLint: {
		readonly fixReportResult: (
			text: string,
			rules: ReadonlyArray<{ readonly id: string; readonly check: () => Iterable<object> }>,
			config: unknown,
		) => Result.Result<Report<object>, unknown>;
		readonly Config: Made<unknown>;
		readonly Diagnostic: Made<object>;
	};
}>("packages/yaml/src/index.ts");
const {
	LintDiagnostic: { LintDiagnostic },
	MarkdownEdit,
	MarkdownLint: { MarkdownLint },
} = await load<{
	readonly LintDiagnostic: { readonly LintDiagnostic: Made<object> };
	readonly MarkdownEdit: { readonly MarkdownEdit: Made<Edit> };
	readonly MarkdownLint: {
		readonly MarkdownLint: {
			readonly fixReport: (source: string, findings: ReadonlyArray<object>) => Report<object>;
		};
	};
}>("packages/markdown/src/index.ts");

/**
 * A plan is one letter per line of the document. Each line is a list item, which both languages read, and carries the
 * fixes its letter names: `s` one that is safe, `x` one that damages the text, `p` two that are each safe and damage it
 * together, `t` two that each damage it and are safe together.
 */
const LINES: Readonly<Record<string, { readonly yaml: Line; readonly markdown: Line }>> = {
	s: { yaml: ["-  word", [2, 1, ""]], markdown: ["-  word", [2, 1, ""]] },
	x: { yaml: ["- word", [2, 1, "x"]], markdown: ["- word", [2, 1, "x"]] },
	// Two spaces part a YAML marker from its value, and two markdown words. One is enough.
	p: { yaml: ["-  word", [1, 1, ""], [2, 1, ""]], markdown: ["- a  b", [3, 1, ""], [4, 1, ""]] },
	// The first letter is moved past the one beside it, which is the same letter.
	t: { yaml: ["- aa", [2, 1, ""], [4, 0, "a"]], markdown: ["- aa", [2, 1, ""], [4, 0, "a"]] },
};

const written = (plan: string, language: "yaml" | "markdown") => {
	let text = "";
	const edits: Array<Edit & { readonly line: number; readonly at: number }> = [];
	[...plan].forEach((letter, line) => {
		const [source, ...fixes] = LINES[letter]?.[language] ?? [""];
		for (const [at, length, content] of fixes) edits.push({ offset: text.length + at, length, content, line, at });
		text += `${source}\n`;
	});
	return { text, edits };
};

/** One letter per fix, in source order: `a` applied, `d` found to do damage, `u` unverified. */
const spelled = <A>(findings: ReadonlyArray<A>, withheld: Report<A>["withheld"]): string => {
	const letters: Readonly<Record<string, string>> = { "value-change": "d", "content-change": "d", unverified: "u" };
	const reasons = new Map(withheld.map(({ diagnostic, reason }) => [diagnostic, letters[reason] ?? reason]));
	return findings.map((finding) => reasons.get(finding) ?? "a").join("");
};

const yaml = (plan: string): string => {
	const { text, edits } = written(plan, "yaml");
	const findings = edits.map(({ offset, length, content, line, at }) =>
		YamlLint.Diagnostic.make({
			rule: "plan",
			severity: "error",
			message: "planned",
			offset,
			length,
			line,
			character: at,
			fix: YamlEdit.YamlEdit.make({ offset, length, content }),
		}),
	);
	const report = YamlLint.fixReportResult(
		text,
		[{ id: "plan", check: () => findings }],
		YamlLint.Config.make({ rules: { plan: "error" } }),
	);
	return spelled(findings, Result.getOrThrow(report).withheld);
};

const markdown = (plan: string): string => {
	const { text, edits } = written(plan, "markdown");
	const findings = edits.map(({ offset, length, content, line, at }) =>
		LintDiagnostic.make({
			ruleNames: ["plan"],
			lineNumber: line + 1,
			column: at + 1,
			severity: "error",
			detail: Option.none(),
			context: Option.none(),
			range: Option.none(),
			fixInfo: Option.none(),
			edit: Option.some(MarkdownEdit.MarkdownEdit.make({ offset, length, content })),
		}),
	);
	return spelled(findings, MarkdownLint.fixReport(text, findings).withheld);
};

/** Each plan with the verdicts both copies must reach. */
const PLANS: Readonly<Record<string, string>> = {
	s: "a",
	x: "d",
	ssss: "aaaa",
	xxxx: "dddd",
	sxsssxs: "adaaada",
	// The earlier half is kept first, so it is the later fix of the two that is withheld.
	p: "ad",
	spsxs: "aadada",
	// Kept when one trial holds both, and lost when a halving parts them.
	t: "aa",
	xsst: "daaaa",
	xts: "ddda",
};

describe("the fix search's two copies", () => {
	for (const [plan, verdicts] of Object.entries(PLANS)) {
		it(`reach the same verdicts for ${plan}`, () => {
			assert.strictEqual(yaml(plan), verdicts);
			assert.strictEqual(markdown(plan), verdicts);
		});
	}

	for (const plan of ["x".repeat(300), "sx".repeat(150), "xsspst".repeat(60), `${"s".repeat(200)}${"x".repeat(100)}`]) {
		it(`stop at the same fix of ${plan.length} lines of ${plan.slice(0, 6)}`, () => {
			const verdicts = yaml(plan);
			for (const letter of "du") assert.include(verdicts, letter);
			assert.strictEqual(markdown(plan), verdicts);
		});
	}
});
