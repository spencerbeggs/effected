import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * A kit library logs at debug or trace and reports a failure through its typed error channel; only an application
 * chooses to log at info and above. A warning is allowed: it reports misuse the caller can fix. So library source
 * calls none of `Effect.logInfo`, `Effect.logError`, `Effect.logFatal`, a bare `Effect.log`, or `Effect.logWithLevel`
 * at a level above debug.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The tool packages and the carriers that own an entry point: they are applications for this rule. */
const APPLICATION_PACKAGES = ["cli", "engine", "mcp", "plugin", "cli-kit", "mcp-kit", "github-actions"];

/**
 * `packages/testing` is the private test kit, never published and not a library, so it is skipped with the
 * applications. Every other exemption is a file with its reason.
 */
const SKIPPED_PACKAGES = [...APPLICATION_PACKAGES, "testing"];

const ALLOWED: ReadonlyArray<{ readonly file: string; readonly reason: string }> = [
	{
		file: "packages/lsp/src/LspStdio.ts",
		reason:
			"LspStdio.launch is the Language Server entry point's own failure report: it logs the cause once on stderr and fails with an error runMain does not report again, so this log is the only report.",
	},
	{
		file: "packages/kit/src/StdoutDivert.ts",
		reason:
			"StdoutDivert.scoped re-emits the text a program wrote to the diverted stdout, at the level the caller passes (default Info); the level is the documented, caller-chosen contract.",
	},
];

/**
 * A call that logs above debug. Whitespace-tolerant between `Effect`, `.` and the method, so a formatter splitting a
 * call across lines does not evade it. `logWithLevel` is matched unless its first argument is a literal Debug or Trace.
 */
const ABOVE_DEBUG =
	/\bEffect\s*\.\s*(?:log(?:Info|Error|Fatal)?\s*\(|logWithLevel\s*\((?!\s*["'](?:Debug|Trace)["']))/g;

/** The 1-based lines of `text` that call a log function above debug, comments skipped. */
function offendingLines(text: string): readonly number[] {
	// Blank out comments with same-length spaces, keeping newlines, so line numbers hold.
	const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));
	const hits: number[] = [];
	for (const match of code.matchAll(ABOVE_DEBUG)) {
		hits.push(code.slice(0, match.index).split("\n").length);
	}
	return hits;
}

/** Tracked library source files. */
function libraryFiles(): readonly string[] {
	const out = execFileSync("git", ["ls-files", "-z", "--", ":(glob)packages/*/src/**"], {
		cwd: ROOT,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	return out
		.split("\0")
		.filter(Boolean)
		.filter((file) => /\.(?:ts|tsx|mts)$/.test(file));
}

describe("library source logs at debug or trace", () => {
	it("catches the levels above debug and a call a formatter split across lines (positive control)", () => {
		assert.deepEqual(offendingLines("yield* Effect.logInfo('a');"), [1]);
		assert.deepEqual(offendingLines("yield* Effect.logError(cause);"), [1]);
		assert.deepEqual(offendingLines("yield* Effect.logFatal(cause);"), [1]);
		assert.deepEqual(offendingLines("yield* Effect.log('a');"), [1]);
		// The reported line is where the call starts, `Effect`.
		assert.deepEqual(offendingLines("yield* Effect\n\t.logInfo('a');"), [1]);
		assert.deepEqual(offendingLines("yield* Effect.\n\tlogError(c);"), [1]);
		assert.deepEqual(offendingLines("Effect.logWithLevel(level)(text)"), [1]);
	});

	it("ignores comments, debug, trace and warning", () => {
		assert.deepEqual(offendingLines("// Effect.logInfo('a')"), []);
		assert.deepEqual(offendingLines("/**\n * Effect\n * .logError(x)\n */"), []);
		assert.deepEqual(offendingLines("Effect.logDebug('a'); Effect.logTrace('a');"), []);
		assert.deepEqual(offendingLines("Effect.logWarning('a');"), []);
		assert.deepEqual(offendingLines("Effect.logWithLevel('Debug')(text)"), []);
		assert.deepEqual(offendingLines("Effect.logWithLevel('Trace')(text)"), []);
	});

	it("finds no log above debug in library source outside the allowed files", () => {
		const files = libraryFiles();
		assert.isAbove(files.length, 500, "the scan must reach the tree it guards");
		const allowed = new Set(ALLOWED.map((entry) => entry.file));
		const offences = files
			.filter((file) => !SKIPPED_PACKAGES.some((pkg) => file.startsWith(`packages/${pkg}/src/`)))
			.filter((file) => !allowed.has(file))
			.flatMap((file) => offendingLines(readFileSync(join(ROOT, file), "utf8")).map((line) => `${file}:${line}`));
		assert.deepEqual(offences, []);
	});

	it("keeps every allowed file real and still in need of its entry", () => {
		const files = new Set(libraryFiles());
		for (const entry of ALLOWED) {
			assert.isTrue(files.has(entry.file), `${entry.file} is not a tracked library source file`);
			assert.isAbove(
				offendingLines(readFileSync(join(ROOT, entry.file), "utf8")).length,
				0,
				`${entry.file} no longer logs above debug; drop its ALLOWED entry`,
			);
		}
	});
});
