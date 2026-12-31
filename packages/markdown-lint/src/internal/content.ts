// What a fix must not lose, and the guard that holds `MarkdownLint.fixReport` to it. Rules change a document's
// structure on purpose (a heading's style, a list's markers, a line that becomes a heading), so the tree is not
// compared: only the words a reader sees, what kind of text they are, and where the links go.

import type * as MarkdownNode from "@effected/markdown/MarkdownNode";
import * as Mdast from "@effected/markdown/Mdast";
import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as SourceEdit from "@effected/source/SourceEdit";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import type { LintDiagnostic } from "../LintDiagnostic.js";
import { applyFixes } from "./apply-fixes.js";
import type { ParseSettings } from "./host.js";
import { readSource } from "./host.js";
import { frontMatterLineCount } from "./reading.js";

interface Content {
	/** The front matter's lines, then the words as runs of one kind of text, in reading order. */
	readonly words: string;
	/** Every resolved link and image destination, in reading order. */
	readonly destinations: ReadonlyArray<string>;
}

type TextKind = "prose" | "inlineCode" | "code" | "html";

// Between words: white space, punctuation and the ASCII symbols, which hold every markdown marker. So `emph*strong`
// is two words while its `*` is text and one once a fix makes emphasis of it, and that fix is withheld: the price of
// catching MD037 joining `words* with asterisks*` into `words*with asterisks*`.
const BETWEEN_WORDS = /[\s\p{P}$+<=>^`|~]+/gu;

// Case is not compared: MD044 corrects it.
const wordsOf = (text: string): string => text.toLowerCase().replace(BETWEEN_WORDS, " ").trim();

// The inline containers a reader sees through: their text joins the text beside it, where any other node ends a word.
const JOINED: ReadonlySet<string> = new Set(["emphasis", "strong", "delete", "link", "linkReference"]);

/** Where a link goes and its title, read once however many references share them. */
interface Target {
	readonly destination: string;
	/** The words of a link text that already shows the destination: the URL, or an autolink's without its scheme. */
	readonly shownBy: ReadonlySet<string>;
	readonly url: string;
	readonly title: string;
}

/** A text's stand-in: itself, or a short name when it is long. */
type Abbreviate = (text: string) => string;

// A definition is read once for each reference to it, so 10,000 references to one 10,000-character URL would spell out
// 100 million characters. A text longer than the cap is named by a private-use character and a number, one per text,
// in a table every reading of one call shares.
const abbreviator = (): Abbreviate => {
	const names = new Map<string, string>();
	return (text) => {
		if (text.length <= 64) return text;
		const name = names.get(text) ?? `\uE000${names.size}`;
		names.set(text, name);
		return name;
	};
};

const targetOf = (
	{ url, title }: { readonly url: string; readonly title?: string },
	abbreviate: Abbreviate,
): Target => ({
	// MD051 corrects a fragment's case.
	destination: abbreviate(url.replace(/#.*$/s, (fragment) => fragment.toLowerCase())),
	// An autolink, a bare URL, or either written out as an inline link.
	shownBy: new Set([wordsOf(url), wordsOf(url.replace(/^(?:mailto:|http:\/\/)/i, ""))]),
	url: abbreviate(wordsOf(url)),
	title: abbreviate(wordsOf(title ?? "")),
});

/** The content of `source` as the linter reads it, its comments as written; none when the parser refuses it. */
const contentOf = (source: string, settings: ParseSettings, abbreviate: Abbreviate): Option.Option<Content> => {
	const text = ByteOrderMark.strip(source);
	const read = readSource(text, frontMatterLineCount(source), settings);
	if (Result.isFailure(read)) return Option.none();
	const { document, frontmatter } = read.success;

	// The first definition of a label is the one that counts. A definition nothing uses is not read by anyone.
	const definitions = new Map<string, Target>();
	for (const definition of document.findAll("definition")) {
		if (!definitions.has(definition.identifier))
			definitions.set(definition.identifier, targetOf(definition, abbreviate));
	}
	const footnotes = new Set(document.findAll("footnoteReference").map((reference) => reference.identifier));

	const runs: Array<{ readonly kind: TextKind; readonly pieces: Array<string> }> = [];
	const emit = (kind: TextKind, piece: string): void => {
		const last = runs.at(-1);
		if (last?.kind === kind) last.pieces.push(piece);
		else runs.push({ kind, pieces: [piece] });
	};
	const destinations: Array<string> = [];
	// A destination is read as prose after the link's own text, so `(text)[url]` and the link MD011 makes of it read
	// the same. One the text already shows is read once.
	const emitTarget = (kind: "link" | "image", target: Target | undefined, text: string): void => {
		if (target === undefined) return;
		destinations.push(`${kind} ${target.destination}`);
		if (!target.shownBy.has(wordsOf(text))) emit("prose", ` ${target.url} `);
		emit("prose", ` ${target.title} `);
	};

	const visit = (node: MarkdownNode.MarkdownNode): void => {
		if (node.type === "text") emit("prose", node.value);
		else if (node.type === "inlineCode" || node.type === "html") emit(node.type, node.value);
		else if (node.type === "code") emit("code", ` ${node.lang ?? ""} ${node.meta ?? ""} ${node.value} `);
		else if (node.type === "footnoteReference") emit("prose", ` ${node.identifier} `);
		else if (node.type === "image" || node.type === "imageReference") {
			const alt = node.alt ?? "";
			emit("prose", alt);
			emitTarget("image", node.type === "image" ? targetOf(node, abbreviate) : definitions.get(node.identifier), alt);
		} else if (node.type !== "footnoteDefinition" || footnotes.has(node.identifier)) {
			if ("children" in node) for (const child of node.children) visit(child);
			if (node.type === "link") emitTarget("link", targetOf(node, abbreviate), Mdast.toText(node));
			else if (node.type === "linkReference") emitTarget("link", definitions.get(node.identifier), Mdast.toText(node));
			if (!JOINED.has(node.type)) emit("prose", " ");
		}
	};
	visit(document.root);

	// A run with no word in it does not part the runs around it.
	const words: Array<[kind: TextKind, words: string]> = [];
	for (const { kind, pieces } of runs) {
		const text = wordsOf(pieces.join(""));
		if (text === "") continue;
		const last = words.at(-1);
		if (last?.[0] === kind) last[1] += ` ${text}`;
		else words.push([kind, text]);
	}
	// markdownlint counts the blank lines after the closing fence as front matter, and a rule may add or remove those.
	const front = Option.match(frontmatter, { onNone: () => "", onSome: ({ lines }) => lines.join("\n").trimEnd() });
	return Option.some({ words: JSON.stringify([front, words]), destinations });
};

// Every destination of `before` is in `after`, in order. One more is allowed: MD011 and MD034 make links.
const preserves = (before: Content, after: Content): boolean => {
	if (before.words !== after.words) return false;
	let found = 0;
	for (const destination of after.destinations) if (destination === before.destinations[found]) found++;
	return found === before.destinations.length;
};

/**
 * The most trial parses one call spends deciding which fixes to keep, as `YamlLint.fixReportResult` bounds its own: past it,
 * the fixes not yet checked are left out as unverified.
 */
const MAX_FIX_TRIALS = 128;

/** What became of one finding's fix; a finding that carries none is `"applied"`. @internal */
export type FixVerdict = "applied" | "content-change" | "unverified";

/**
 * Decide which of `findings`' fixes to apply so the text keeps its content, one verdict per finding. One trial
 * applies every fix; when that loses content the set is halved and each half tried on top of what is already kept,
 * down to the single fixes that lose it. Every trial applies a subset to the original source, under markdownlint's
 * policy, and the kept set is always one a trial verified.
 *
 * `@effected/yaml` holds the other copy of this search (`src/internal/settle-edits.ts`), which this package's root may not reach.
 * `__test__/settle-fixes-copies.test.ts` at the workspace root holds the two to one behaviour: change both. @internal
 */
export const settleFixes = (
	source: string,
	findings: ReadonlyArray<LintDiagnostic>,
	settings: ParseSettings,
): ReadonlyArray<FixVerdict> => {
	// In source order, so a half is a stretch of the text.
	const verdicts: Array<FixVerdict> = findings.map(() => "applied");
	const fixes = findings
		.flatMap((finding, index) => {
			if (Option.isNone(finding.edit)) return [];
			// A fix that reaches outside the text takes no trial: it is never applied.
			if (!SourceEdit.isInside(source, finding.edit.value)) {
				verdicts[index] = "content-change";
				return [];
			}
			return [{ finding, index, offset: finding.edit.value.offset }];
		})
		.sort((a, b) => a.offset - b.offset);
	if (fixes.length === 0) return verdicts;
	for (const { index } of fixes) verdicts[index] = "unverified";
	const abbreviate = abbreviator();
	const original = contentOf(source, settings, abbreviate);
	if (Option.isNone(original)) return verdicts;
	let trials = 0;
	const mark = (from: number, to: number, verdict: FixVerdict): void => {
		for (const { index } of fixes.slice(from, to)) verdicts[index] = verdict;
	};
	// Answers whether the whole block was kept. `knownUnsafe` skips the trial for a block already known to lose content
	// on top of what is kept.
	const settle = (from: number, to: number, knownUnsafe: boolean): boolean => {
		if (!knownUnsafe) {
			if (trials >= MAX_FIX_TRIALS) return false;
			trials++;
			mark(from, to, "applied");
			// Filtered from `findings` as given: the policy breaks a tie by their order.
			const fixed = applyFixes(
				source,
				findings.filter((_, index) => verdicts[index] === "applied"),
			);
			if (Option.exists(contentOf(fixed, settings, abbreviate), (content) => preserves(original.value, content)))
				return true;
			mark(from, to, "unverified");
		}
		if (to - from === 1) {
			mark(from, to, "content-change");
			return false;
		}
		const middle = (from + to) >>> 1;
		// With the left half kept whole, what is kept plus the right half is the very set that just failed.
		settle(middle, to, settle(from, middle, false));
		return false;
	};
	settle(0, fixes.length, false);
	return verdicts;
};
