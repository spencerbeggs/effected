import { assert, describe, it } from "@effect/vitest";
import { UntrustedText } from "@effected/kit";
import { Schema } from "effect";
import { ToolFailure } from "../src/index.js";

describe("ToolFailure.message", () => {
	it("folds the hint and the suggested tool into one self-contained sentence run", () => {
		assert.strictEqual(
			ToolFailure.message('No concept "x".', { hint: "Check the id.", suggestedTool: "list_concepts" }),
			'No concept "x". Check the id. Try list_concepts.',
		);
	});

	it("omits the Try clause when no tool is suggested", () => {
		assert.strictEqual(ToolFailure.message("Config missing.", { hint: "Run init." }), "Config missing. Run init.");
	});

	it("never leaves a double space for an empty hint", () => {
		assert.strictEqual(ToolFailure.message("Boom.", { hint: "" }), "Boom.");
		assert.strictEqual(ToolFailure.message("Boom.", { hint: "", suggestedTool: "status" }), "Boom. Try status.");
	});
});

describe("ToolFailure.message punctuation", () => {
	it("ends a reason without terminal punctuation with a period before the remediation", () => {
		assert.strictEqual(
			ToolFailure.message("Already written: a, b", { hint: "Fix the cause." }),
			"Already written: a, b. Fix the cause.",
		);
		assert.strictEqual(
			ToolFailure.message("No run", { hint: "", suggestedTool: "list_runs" }),
			"No run. Try list_runs.",
		);
	});

	it("joins a reason that already ends a sentence with a single space", () => {
		for (const reason of [
			"Done.",
			"Stop!",
			"Why?",
			`${"a".repeat(3)}…`,
			'No run "x."',
			"(see above.)",
			"No run “x.”",
		]) {
			assert.strictEqual(ToolFailure.message(reason, { hint: "Retry." }), `${reason} Retry.`);
		}
	});

	it("ends a hint followed by the Try clause as a sentence too", () => {
		assert.strictEqual(
			ToolFailure.message("Busy.", { hint: "Retry later", suggestedTool: "status" }),
			"Busy. Retry later. Try status.",
		);
	});

	it("replaces a dangling colon, semicolon or comma with the period", () => {
		assert.strictEqual(ToolFailure.message("Already written:", { hint: "Fix it." }), "Already written. Fix it.");
		assert.strictEqual(ToolFailure.message("Busy ;", { hint: "Retry." }), "Busy. Retry.");
		assert.strictEqual(ToolFailure.message("one, two,", { hint: "Retry." }), "one, two. Retry.");
	});

	it("trims both parts, so trailing whitespace neither hides a period nor doubles a space", () => {
		assert.strictEqual(ToolFailure.message("  No run  \n", { hint: "  List runs.  " }), "No run. List runs.");
		assert.strictEqual(ToolFailure.message("Done.   ", { hint: "\tRetry." }), "Done. Retry.");
	});

	it("leaves the last part as given and drops an empty or blank hint", () => {
		assert.strictEqual(ToolFailure.message("No run", { hint: "" }), "No run");
		assert.strictEqual(ToolFailure.message("No run ", { hint: "   " }), "No run");
		assert.strictEqual(ToolFailure.message("No run.", { hint: "List runs first" }), "No run. List runs first");
	});
});

describe("ToolFailure.truncate", () => {
	it("returns a value at or under the limit unchanged", () => {
		const value = "a".repeat(200);
		assert.strictEqual(ToolFailure.truncate(value), value);
	});

	it("cuts a caller value at ECHO_LIMIT and marks the cut", () => {
		assert.strictEqual(ToolFailure.truncate("a".repeat(500)), `${"a".repeat(200)}…`);
		assert.strictEqual(ToolFailure.ECHO_LIMIT, 200);
	});

	it("takes the larger ENGINE_ECHO_LIMIT for engine-produced values", () => {
		assert.strictEqual(ToolFailure.ENGINE_ECHO_LIMIT, 2000);
		assert.strictEqual(ToolFailure.truncate("b".repeat(3000), ToolFailure.ENGINE_ECHO_LIMIT).length, 2001);
	});

	it("never splits a surrogate pair at the cut", () => {
		// 199 ASCII chars then an emoji (two code units) straddling index 199-200.
		assert.strictEqual(ToolFailure.truncate(`${"a".repeat(199)}😀b`), `${"a".repeat(199)}…`);
	});

	it("never cuts a <U+XXXX> marker in half, whichever of its characters the limit falls on", () => {
		for (const codePoint of [0x0b, 0x202e, 0xe0041]) {
			const marker = UntrustedText.marker(codePoint);
			const value = `ab${marker}cd`;
			for (let limit = 2; limit < 2 + marker.length; limit++) {
				assert.strictEqual(ToolFailure.truncate(value, limit), "ab…", `limit ${limit}`);
			}
			assert.strictEqual(ToolFailure.truncate(value, 2 + marker.length), `ab${marker}…`);
		}
	});

	it("cuts at the limit in text that only opens like a marker", () => {
		assert.strictEqual(ToolFailure.truncate("a<U+20zz>bcdef", 5), "a<U+2…");
	});

	it("is the ellipsis alone at a limit below one", () => {
		assert.strictEqual(ToolFailure.truncate("abc", 0), "…");
		assert.strictEqual(ToolFailure.truncate("abc", -1), "…");
	});
});

describe("ToolFailure.fields", () => {
	it("spreads into a consumer's TaggedError whose message is what reaches the wire", () => {
		class NotFound extends Schema.TaggedError<NotFound>()("NotFound", { ...ToolFailure.fields, id: Schema.String }) {}
		const remediation = { hint: "Check the id.", suggestedTool: "list_things" };
		const error = new NotFound({ id: "x", message: ToolFailure.message('No thing "x".', remediation), remediation });
		assert.instanceOf(error, Error);
		assert.strictEqual(error.message, 'No thing "x". Check the id. Try list_things.');
		assert.deepStrictEqual(error.remediation, remediation);
	});
});

describe("ToolFailure.line", () => {
	const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
	const BIDI_OR_TAG = (text: string): boolean =>
		[...text].some((char) => {
			const cp = char.codePointAt(0) as number;
			return (
				cp === 0x061c ||
				cp === 0x200e ||
				cp === 0x200f ||
				(cp >= 0x202a && cp <= 0x202e) ||
				(cp >= 0x2066 && cp <= 0x2069) ||
				(cp >= 0xe0000 && cp <= 0xe007f)
			);
		});
	// A description from another repository's config: a line break, a bidi override and ASCII spelled in TAGs.
	const hostile = `first line\n  second${c(0x202e)} line${c(0xe0049, 0xe0067, 0xe006e, 0xe006f, 0xe0072, 0xe0065)}`;

	it("is UntrustedText.line: one clean line, with no bidi control or TAG character", () => {
		assert.strictEqual(ToolFailure.line(hostile), "first line second line");
		assert.strictEqual(ToolFailure.line(hostile), UntrustedText.line(hostile, { limit: ToolFailure.ECHO_LIMIT }));
	});

	it("caps at ECHO_LIMIT by default, the ellipsis counted, unlike truncate", () => {
		const long = "x".repeat(1000);
		assert.strictEqual(ToolFailure.line(long).length, ToolFailure.ECHO_LIMIT);
		assert.strictEqual(ToolFailure.truncate(long).length, ToolFailure.ECHO_LIMIT + 1);
		assert.strictEqual(ToolFailure.line(long, ToolFailure.ENGINE_ECHO_LIMIT).length, 1000);
		assert.strictEqual(ToolFailure.line(long, 10), `${"x".repeat(9)}${c(0x2026)}`);
	});

	it("is opt-in: truncate and message leave the same text as it was given (control)", () => {
		assert.strictEqual(ToolFailure.truncate(hostile), hostile);
		const raw = ToolFailure.message(`Bad description: ${hostile}`, { hint: "Fix it." });
		assert.isTrue(BIDI_OR_TAG(JSON.stringify(raw)), "JSON.stringify does not escape them");
		assert.include(raw, "\n");
	});

	it("gives a refusal message and a structured field that carry neither, through JSON", () => {
		const message = ToolFailure.message(`Bad description: ${ToolFailure.line(hostile)}`, { hint: "Fix it." });
		assert.strictEqual(message, "Bad description: first line second line. Fix it.");
		const wire = JSON.stringify({ ok: false, error: { _tag: "Bad", message, description: ToolFailure.line(hostile) } });
		assert.isFalse(BIDI_OR_TAG(wire));
		assert.notInclude(wire, "\\n");
	});
});
