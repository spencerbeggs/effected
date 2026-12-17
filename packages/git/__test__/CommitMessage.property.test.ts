// @module-tag property
import { describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Schema } from "effect";
import { CommitMessage } from "../src/CommitMessage.js";
import { CommitRules } from "../src/CommitRules.js";

// Pieces dense in everything the cleanup, the header grammar and the trailer scan branch on, so random messages hit
// comments, scissors, CRLF, blank runs, trailers, continuations and the quarter rule often.
const PIECES = [
	"\n",
	"\n",
	"\r\n",
	"\r",
	" ",
	"\t",
	"#",
	"# c\n",
	"# ------------------------ >8 ------------------------\n",
	"feat",
	"fix(x)",
	"!",
	": ",
	":",
	"(",
	")",
	"a",
	"Z",
	".",
	"-",
	"Signed-off-by: A <a@b>",
	"Refs #1",
	"BREAKING CHANGE: y",
	"(cherry picked from commit 1)",
	"  cont",
	"é",
	"😀",
];

const messages = Arbitrary.array(Arbitrary.schema(Schema.Literals(PIECES)), { maxLength: 60 }).pipe(
	Arbitrary.map((pieces) => pieces.join("")),
);

const RUNS = Depth.pick({ sample: 2_000, full: 20_000 });

/** Every structural promise the parse makes, written from the documented rules rather than the implementation. */
const holds = (raw: string): boolean => {
	const message = CommitMessage.parse(raw);
	const rawLines = raw.split("\n").length;
	const within = (line: number) => Number.isInteger(line) && line >= 1 && line <= Math.max(1, rawLines);
	const lines = message.lines;
	// Raw line numbers are in bounds and strictly increasing.
	if (
		!lines.every((entry, index) => within(entry.line) && (index === 0 || entry.line > (lines[index - 1]?.line ?? 0)))
	) {
		return false;
	}
	// git's strip: no trailing whitespace, no comment line, no leading or trailing blank, no two blanks in a row.
	for (const [index, entry] of lines.entries()) {
		if (/[ \t\r]$/u.test(entry.text) || entry.text.startsWith("#")) return false;
		if (entry.text === "" && (index === 0 || index === lines.length - 1 || lines[index - 1]?.text === "")) return false;
	}
	if (message.text !== lines.map((entry) => entry.text).join("\n")) return false;
	if (!within(message.header.line) || message.header.text !== (lines[0]?.text ?? "")) return false;
	if (message.body !== undefined) {
		const { line, endLine } = message.body;
		if (!within(line) || !within(endLine) || line > endLine || line <= message.header.line) return false;
	}
	let previous = message.body?.endLine ?? message.header.line;
	for (const footer of message.footers) {
		if (!within(footer.line) || !within(footer.endLine) || footer.line > footer.endLine || footer.line <= previous) {
			return false;
		}
		previous = footer.endLine;
	}
	// The runner is total too, and every finding points at a line of the raw text.
	const report = CommitRules.run(CommitRules.conventional({ signedOffBy: true }), message);
	return report.findings.every((finding) => within(finding.line)) && report.valid === (report.errorCount === 0);
};

describe("CommitMessage properties", () => {
	it.prop(
		"parse and run are total, and every line number is a line of the raw text",
		[messages],
		([raw]) => holds(raw),
		{
			arbitrary: { runs: RUNS },
		},
	);

	it.prop("parse is total over arbitrary strings", [Arbitrary.schema(Schema.String)], ([raw]) => holds(raw), {
		arbitrary: { runs: RUNS, size: 200 },
	});
});
