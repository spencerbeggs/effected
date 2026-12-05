import { assert, describe, it } from "@effect/vitest";
import { ConflictMarker } from "../src/ConflictMarker.js";
import { GitPatch } from "../src/GitPatch.js";

const A = "a".repeat(40);
const B = "b".repeat(40);
const ZERO = "0".repeat(40);

/** A patch as git 2.56 writes one with `--binary --full-index`, covering every header shape. */
const PATCH = [
	"diff --git a/b.bin b/b.bin",
	`index ${A}..${B} 100644`,
	"GIT binary patch",
	"literal 5",
	"McmZQzU|?VY0RRC6",
	"",
	"literal 4",
	"LcmZQzU|?VY",
	"",
	"diff --git a/del.txt b/del.txt",
	"deleted file mode 100644",
	`index ${A}..${ZERO}`,
	"--- a/del.txt",
	"+++ /dev/null",
	"@@ -1,2 +0,0 @@",
	"-a",
	"-diff --git a/not-a-header b/not-a-header",
	"diff --git a/empty.new b/empty.new",
	"new file mode 100644",
	`index ${ZERO}..${B}`,
	"diff --git a/link b/link",
	`index ${A}..${B} 120000`,
	"--- a/link",
	"+++ b/link",
	"@@ -1 +1 @@",
	"-del.txt",
	"\\ No newline at end of file",
	"+mode.sh",
	"\\ No newline at end of file",
	"diff --git a/mode.sh b/mode.sh",
	"old mode 100644",
	"new mode 100755",
	"diff --git a/pure.txt b/pure2.txt",
	"similarity index 100%",
	"rename from pure.txt",
	"rename to pure2.txt",
	"diff --git a/ren.txt b/ren two.txt",
	"similarity index 70%",
	"rename from ren.txt",
	"rename to ren two.txt",
	`index ${A}..${B} 100644`,
	"--- a/ren.txt",
	"+++ b/ren two.txt\t",
	"@@ -1 +1 @@",
	"-x",
	"+++ b/not-the-name",
	"diff --git a/sp ace.txt b/sp ace.txt",
	"old mode 100644",
	"new mode 100755",
	'diff --git "a/tab\\tq\\"uote.txt" "b/tab\\tq\\"uote.txt"',
	`index ${A}..${B} 100644`,
	'--- "a/tab\\tq\\"uote.txt"',
	'+++ "b/tab\\tq\\"uote.txt"',
	"@@ -1 +1 @@",
	"-u",
	"+U",
	'diff --git "a/\\303\\274n\\303\\257.txt" "b/\\303\\274n\\303\\257.txt"',
	"old mode 100644",
	"new mode 100755",
	"diff --git a/copy-src.txt b/copy-dst.txt",
	"similarity index 100%",
	"copy from copy-src.txt",
	"copy to copy-dst.txt",
	"",
].join("\n");

describe("GitPatch.entries", () => {
	it("reads each file's path, status, modes and blob ids from its header", () => {
		const entries = GitPatch.entries(PATCH);
		assert.deepStrictEqual(
			entries.map((entry) => ({ ...entry })),
			[
				{
					path: "b.bin",
					status: "modified",
					binary: true,
					mode: "100644",
					oldMode: "100644",
					preimage: A,
					postimage: B,
				},
				{ path: "del.txt", status: "deleted", binary: false, oldMode: "100644", preimage: A },
				{ path: "empty.new", status: "added", binary: false, mode: "100644", postimage: B },
				{
					path: "link",
					status: "modified",
					binary: false,
					mode: "120000",
					oldMode: "120000",
					preimage: A,
					postimage: B,
				},
				{ path: "mode.sh", status: "modified", binary: false, mode: "100755", oldMode: "100644" },
				{ path: "pure2.txt", status: "renamed", binary: false, oldPath: "pure.txt" },
				{
					path: "ren two.txt",
					status: "renamed",
					binary: false,
					oldPath: "ren.txt",
					mode: "100644",
					oldMode: "100644",
					preimage: A,
					postimage: B,
				},
				// A name with a space and no `---` / `+++` line: the header line alone names it.
				{ path: "sp ace.txt", status: "modified", binary: false, mode: "100755", oldMode: "100644" },
				{
					path: 'tab\tq"uote.txt',
					status: "modified",
					binary: false,
					mode: "100644",
					oldMode: "100644",
					preimage: A,
					postimage: B,
				},
				// Octal escapes are bytes: two UTF-8 sequences here.
				{ path: "ünï.txt", status: "modified", binary: false, mode: "100755", oldMode: "100644" },
				{ path: "copy-dst.txt", status: "copied", binary: false, oldPath: "copy-src.txt" },
			],
		);
	});

	it("reads bytes as it reads text, and a hunk line never opens a file", () => {
		const fromBytes = GitPatch.entries(new TextEncoder().encode(PATCH));
		assert.deepStrictEqual(fromBytes, GitPatch.entries(PATCH));
		assert.isFalse(fromBytes.some((entry) => entry.path.includes("not-")));
		// Bytes that are not UTF-8 inside a hunk do not disturb the headers around them.
		const latin = Uint8Array.from([
			...new TextEncoder().encode(
				`diff --git a/l.txt b/l.txt\nindex ${A}..${B} 100644\n--- a/l.txt\n+++ b/l.txt\n@@ -1 +1 @@\n-`,
			),
			0xe9,
			0x0a,
			...new TextEncoder().encode(`+x\ndiff --git a/m.txt b/m.txt\nnew file mode 100644\nindex ${ZERO}..${A}\n`),
		]);
		assert.deepStrictEqual(
			GitPatch.entries(latin).map((entry) => [entry.path, entry.postimage]),
			[
				["l.txt", B],
				["m.txt", A],
			],
		);
	});

	it("answers nothing for an empty patch or text that holds no file header", () => {
		assert.deepStrictEqual(GitPatch.entries(""), []);
		assert.deepStrictEqual(GitPatch.entries(new Uint8Array(0)), []);
		assert.deepStrictEqual(GitPatch.entries("not a patch\nindex abc..def 100644\n"), []);
		// A header whose quoted name never closes names no path, so its section is left out.
		assert.deepStrictEqual(GitPatch.entries('diff --git "a/x b/x\nold mode 100644\nnew mode 100755\n'), []);
	});

	it("keeps abbreviated ids as written, and reads a patch with no final newline", () => {
		const entries = GitPatch.entries("diff --git a/f b/f\nindex 1234567..89abcde 100644\n--- a/f\n+++ b/f");
		assert.deepStrictEqual(
			entries.map((entry) => [entry.path, entry.preimage, entry.postimage]),
			[["f", "1234567", "89abcde"]],
		);
	});
});

describe("ConflictMarker.scan", () => {
	it("reads git's marker rule: the character seven times, then whitespace or the end of the line", () => {
		const text = [
			"a",
			"<<<<<<< ours",
			"b",
			"||||||| base",
			"=======",
			"c",
			">>>>>>> theirs",
			"<<<<<<<<",
			"=======x",
			" <<<<<<< indented",
			"<<<<<<",
			"=======\r",
			">>>>>>>\tx",
			">>>>>>>",
		].join("\n");
		assert.deepStrictEqual(
			ConflictMarker.scan(text).map((marker) => `${marker.line}:${marker.kind}`),
			["2:ours", "4:base", "5:separator", "7:theirs", "12:separator", "13:theirs", "14:theirs"],
		);
	});

	it("answers nothing for a text with no marker, the empty text included", () => {
		assert.deepStrictEqual(ConflictMarker.scan(""), []);
		assert.deepStrictEqual(ConflictMarker.scan("Title\n======\n\n<<<<<< six\n"), []);
	});
});
