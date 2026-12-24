import { assert, describe, it } from "@effect/vitest";
import { CommitMessage } from "../src/CommitMessage.js";

const parse = (text: string) => CommitMessage.parse(text);

const footerFields = (message: CommitMessage) =>
	message.footers.map(({ token, separator, value, line, endLine }) => ({ token, separator, value, line, endLine }));

describe("CommitMessage.parse — header", () => {
	it("reads type, scope, the breaking marker and the subject", () => {
		const header = parse("feat(parser)!: drop the old grammar").header;
		assert.strictEqual(header.type, "feat");
		assert.strictEqual(header.scope, "parser");
		assert.isTrue(header.breaking);
		assert.strictEqual(header.subject, "drop the old grammar");
		assert.strictEqual(header.line, 1);
		assert.isTrue(header.isConventional);
	});

	it("reads a header with no scope and no marker", () => {
		const header = parse("fix: handle CRLF").header;
		assert.strictEqual(header.type, "fix");
		assert.isFalse("scope" in header);
		assert.isFalse(header.breaking);
		assert.strictEqual(header.subject, "handle CRLF");
	});

	it("parses a header that is not conventional, with type, scope and subject absent", () => {
		for (const text of ["Update readme", "feat:no space", "feat(scope: unclosed", "feat add", ": empty"]) {
			const header = parse(text).header;
			assert.strictEqual(header.text, text);
			assert.isFalse("type" in header, text);
			assert.isFalse("scope" in header, text);
			assert.isFalse("subject" in header, text);
			assert.isFalse(header.breaking, text);
			assert.isFalse(header.isConventional, text);
		}
	});

	it("reads an empty type with a scope as commitlint does: scope and subject, no type", () => {
		const header = parse("(core): subject").header;
		assert.isFalse("type" in header);
		assert.strictEqual(header.scope, "core");
		assert.strictEqual(header.subject, "subject");
		assert.isFalse(header.isConventional);
	});

	it("keeps an empty scope and runs the scope to the first )", () => {
		assert.strictEqual(parse("feat(): x").header.scope, "");
		assert.isFalse("subject" in parse("feat(a)(b): x").header);
	});

	it("answers an empty header on line 1 for an empty or all-comment message", () => {
		for (const text of ["", "\n\n", "# only a comment\n", "   \n\t\n"]) {
			const message = parse(text);
			assert.isTrue(message.isEmpty, JSON.stringify(text));
			assert.strictEqual(message.header.text, "");
			assert.strictEqual(message.header.line, 1);
			assert.deepStrictEqual(message.footers, []);
			assert.isFalse("body" in message);
		}
	});
});

describe("CommitMessage.parse — cleanup", () => {
	it("drops comment lines and keeps raw line numbers", () => {
		const message = parse("# leading comment\nfeat: x\n# between\n\nbody line\n");
		assert.strictEqual(message.text, "feat: x\n\nbody line");
		assert.strictEqual(message.header.line, 2);
		assert.strictEqual(message.body?.line, 5);
		assert.deepStrictEqual(
			message.lines.map((entry) => entry.line),
			[2, 4, 5],
		);
	});

	it("cuts everything from the scissors line, the verbose diff included", () => {
		const text = [
			"fix: y",
			"",
			"body",
			"# ------------------------ >8 ------------------------",
			"# Do not modify or remove the line above.",
			"diff --git a/x b/x",
			"+Signed-off-by: Not A Trailer <x@y>",
		].join("\n");
		const message = parse(text);
		assert.strictEqual(message.text, "fix: y\n\nbody");
		assert.deepStrictEqual(message.footers, []);
	});

	it("only an exact scissors line cuts", () => {
		const message = parse("fix: y\n\n ------------------------ >8 ------------------------\nkept\n");
		assert.include(message.text, "kept");
	});

	it("strips trailing whitespace, leading and trailing blank lines, and collapses blank runs", () => {
		const message = parse("\n\n  \nfeat: x   \t\n\n\n\n# c\n\nbody  \n\n\n");
		assert.strictEqual(message.text, "feat: x\n\nbody");
		assert.strictEqual(message.header.line, 4);
		// The kept blank line is the first of its run.
		assert.strictEqual(message.lines[1]?.line, 5);
		assert.strictEqual(message.body?.line, 10);
	});

	it("reads CRLF line breaks as single breaks and cuts at a CRLF scissors line", () => {
		const message = parse("feat: x\r\n\r\nbody\r\n# ------------------------ >8 ------------------------\r\ndiff\r\n");
		assert.strictEqual(message.text, "feat: x\n\nbody");
		assert.strictEqual(message.header.subject, "x");
		assert.strictEqual(message.body?.line, 3);
	});

	it("keeps a lone CR inside a line and leading whitespace", () => {
		const message = parse("feat: a\rb\n\n  indented body");
		assert.strictEqual(message.header.subject, "a\rb");
		assert.strictEqual(message.body?.text, "  indented body");
	});

	it("honours a custom comment prefix, and an empty one keeps comments", () => {
		const custom = CommitMessage.parse(
			"; note\nfeat: x\n# kept\n; ------------------------ >8 ------------------------\ncut",
			{
				commentPrefix: ";",
			},
		);
		assert.strictEqual(custom.text, "feat: x\n# kept");
		const none = CommitMessage.parse("# heading\nfeat: x", { commentPrefix: "" });
		assert.strictEqual(none.header.text, "# heading");
	});
});

describe("CommitMessage.parse — body and footers", () => {
	it("splits body and footers, with continuation lines unfolded", () => {
		const text = [
			"feat(api): add endpoint",
			"",
			"First paragraph.",
			"",
			"Second paragraph.",
			"",
			"BREAKING CHANGE: the old endpoint",
			"  is gone",
			"Refs #123",
			"Signed-off-by: Ada Lovelace <ada@example.com>",
		].join("\n");
		const message = parse(text);
		assert.strictEqual(message.body?.text, "First paragraph.\n\nSecond paragraph.");
		assert.strictEqual(message.body?.line, 3);
		assert.strictEqual(message.body?.endLine, 5);
		assert.deepStrictEqual(footerFields(message), [
			{ token: "BREAKING CHANGE", separator: ":", value: "the old endpoint is gone", line: 7, endLine: 8 },
			{ token: "Refs", separator: "#", value: "123", line: 9, endLine: 9 },
			{ token: "Signed-off-by", separator: ":", value: "Ada Lovelace <ada@example.com>", line: 10, endLine: 10 },
		]);
		assert.isTrue(message.isBreaking);
		assert.isTrue(message.footers[0]?.isBreakingChange);
		assert.isFalse(message.footers[1]?.isBreakingChange);
	});

	it("recognizes BREAKING-CHANGE and the header's ! as breaking, and nothing else", () => {
		assert.isTrue(parse("feat: x\n\nBREAKING-CHANGE: y").isBreaking);
		assert.isTrue(parse("feat!: x").isBreaking);
		assert.isFalse(parse("feat: x\n\nbreaking change: y").isBreaking);
		assert.isFalse(parse("feat: x\n\nbody mentions BREAKING CHANGE: y\nand more").isBreaking);
	});

	it("reads a message with only a header and footers, and one with no body", () => {
		const message = parse("fix: x\n\nSigned-off-by: A <a@b>\n");
		assert.isFalse("body" in message);
		assert.strictEqual(message.footers.length, 1);
		const bare = parse("fix: x\n");
		assert.isFalse("body" in bare);
		assert.deepStrictEqual(bare.footers, []);
	});

	it("reads no trailers in the title paragraph", () => {
		const message = parse("fix: x\nSigned-off-by: A <a@b>");
		assert.deepStrictEqual(message.footers, []);
		assert.strictEqual(message.body?.text, "Signed-off-by: A <a@b>");
		assert.isFalse(message.isAfterBlank(2));
	});

	it("a last paragraph with an ordinary line and no git prefix is body", () => {
		const message = parse("fix: x\n\nCloses: 12\njust prose");
		assert.deepStrictEqual(message.footers, []);
		assert.strictEqual(message.body?.text, "Closes: 12\njust prose");
	});

	it("applies git's quarter rule when a Signed-off-by line is present", () => {
		const message = parse("fix: x\n\nSome prose.\nSigned-off-by: A <a@b>");
		assert.strictEqual(message.body?.text, "Some prose.");
		assert.strictEqual(message.footers[0]?.token, "Signed-off-by");
		assert.isFalse(message.isAfterBlank(message.footers[0]?.line ?? 0));
		// Four other lines to one trailer is under a quarter: no block.
		const over = parse("fix: x\n\na\nb\nc\nd\nSigned-off-by: A <a@b>");
		assert.deepStrictEqual(over.footers, []);
	});

	it("drops a non-trailer line inside the block from footers but keeps it in lines", () => {
		const message = parse("fix: x\n\nSigned-off-by: A <a@b>\n(cherry picked from commit abc)\n  stray continuation");
		assert.deepStrictEqual(
			message.footers.map((footer) => footer.token),
			["Signed-off-by"],
		);
		assert.strictEqual(message.footers[0]?.value, "A <a@b>");
		assert.isTrue(message.lines.some((entry) => entry.text.startsWith("(cherry")));
	});

	it("reads git's token grammar: letters, digits and -, optional space before the separator", () => {
		const message = parse("fix: x\n\nCo-authored-by: B <b@c>\nReviewed-by : C\nX-1: y\nFixes#3");
		assert.deepStrictEqual(
			message.footers.map((footer) => `${footer.token}|${footer.separator}|${footer.value}`),
			["Co-authored-by|:|B <b@c>", "Reviewed-by|:|C", "X-1|:|y", "Fixes|#|3"],
		);
	});

	it("does not read a line with a space inside the token as a trailer", () => {
		const message = parse("fix: x\n\nnot a token: y");
		assert.deepStrictEqual(message.footers, []);
	});

	// git 2.56's rule, asserted here too because the parity suite cannot assert it under an older git.
	it("does not read a line whose first separator opens `://`, with no space before it, as a trailer", () => {
		for (const line of ["https://example.com", "BREAKING-CHANGE://x"]) {
			const message = parse(`feat: x\n\n${line}`);
			assert.deepStrictEqual(message.footers, [], line);
			assert.strictEqual(message.body?.text, line);
		}
		for (const line of ["https ://example.com", "https\t://example.com", "https: //example.com"]) {
			assert.deepStrictEqual(
				parse(`feat: x\n\n${line}`).footers.map((footer) => `${footer.token}|${footer.value}`),
				["https|//example.com"],
				line,
			);
		}
	});

	it("counts a URL line in the block as any other line that is no trailer", () => {
		assert.deepStrictEqual(parse("feat: x\n\nhttps://example.com\nRefs: 1").footers, []);
		const signed = parse("feat: x\n\nhttps://example.com\nSigned-off-by: A <a@b>");
		assert.strictEqual(signed.body?.text, "https://example.com");
		assert.deepStrictEqual(
			signed.footers.map((footer) => footer.token),
			["Signed-off-by"],
		);
	});

	it("trims a footer's value of git's white space only", () => {
		for (const space of ["\v", "\f", "\u00a0"]) {
			const message = parse(`feat: x\n\nToken: \t ${space}a${space}\n ${space}b${space}`);
			assert.strictEqual(message.footers[0]?.value, `${space}a${space} ${space}b${space}`);
		}
	});

	it("matches footer tokens case-insensitively", () => {
		const message = parse("fix: x\n\nsigned-off-by: A <a@b>\nSIGNED-OFF-BY: B <b@c>");
		assert.deepStrictEqual(
			message.footersNamed("Signed-off-by").map((footer) => footer.value),
			["A <a@b>", "B <b@c>"],
		);
		assert.deepStrictEqual(message.footersNamed("Refs"), []);
	});

	it("answers lines between two raw line numbers and the blank-above check", () => {
		const message = parse("feat: x\n\nbody\n# c\nmore");
		assert.deepStrictEqual(
			message.linesBetween(3, 5).map((entry) => entry.text),
			["body", "more"],
		);
		assert.isTrue(message.isAfterBlank(3));
		assert.isFalse(message.isAfterBlank(5));
		assert.isFalse(message.isAfterBlank(1));
		assert.isFalse(message.isAfterBlank(99));
	});
});
