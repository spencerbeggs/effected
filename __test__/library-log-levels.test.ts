import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import { sourceFiles } from "../lib/scripts/span-index.js";

/**
 * A kit library logs at debug or trace and reports a failure through its typed error channel; only an application
 * chooses to log at info and above. A warning is allowed: it reports misuse the caller can fix. So library source
 * calls none of `Effect.logInfo`, `Effect.logError`, `Effect.logFatal`, a bare `Effect.log`, or `Effect.logWithLevel`
 * at a level above debug, and does not reach them another way: a reference passed along, a bracket access, an aliased
 * `Effect` namespace, or a named import or destructuring of the member.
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
	{
		file: "packages/kit/src/ProcessTelemetry.ts",
		reason:
			"ProcessTelemetry.beforeExit runs as a crashing server's last act, under the crash guard: a flush that fails is logged once at Error on stderr because no caller remains to receive a typed failure.",
	},
];

/** The `Effect` members that log above debug whatever their arguments. */
const ABOVE_DEBUG_MEMBERS = ["log", "logInfo", "logError", "logFatal"];

/**
 * The `Effect` members the rule reads after a namespace, in member or bracket access. Whitespace-tolerant between the
 * namespace, `.` and the member, so a formatter splitting a call across lines does not evade it. A member is matched
 * where it is called and where it is only referenced (`const log = Effect.logError`), since a reference is a call
 * made elsewhere. `logWithLevel` is matched unless it is called with a literal Debug or Trace first argument.
 */
const memberPattern = (namespace: string): RegExp =>
	new RegExp(
		`(?<![\\w$])${namespace}\\s*(?:\\.\\s*(log(?:Info|Error|Fatal)?|logWithLevel)(?![\\w$])|\\[\\s*(["'\`])(log(?:Info|Error|Fatal)?|logWithLevel)\\2\\s*\\])`,
		"g",
	);

/** `text` as a pattern that matches it literally: every regular-expression metacharacter, the backslash included, escaped. */
const escapeRegExp = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

/** A `logWithLevel` call whose first argument is a literal Debug or Trace. */
const DEBUG_LEVEL = /^\s*\(\s*(["'`])(?:Debug|Trace)\1/;

/**
 * `text` with every comment blanked to spaces, newlines kept, and with `blankStrings` every quoted string's contents
 * too, its quotes kept. Both keep every offset, so a match in one is at the same place in the other.
 */
function blank(text: string, blankStrings: boolean): string {
	return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => {
		if (m.startsWith("/")) return m.replace(/[^\n]/g, " ");
		return blankStrings ? `${m[0]}${" ".repeat(m.length - 2)}${m[0]}` : m;
	});
}

/** The names a text binds the `Effect` module to, and the local names of its logging members imported or destructured. */
function effectBindings(code: string): { namespaces: Set<string>; members: Array<{ local: string; index: number }> } {
	const namespaces = new Set(["Effect"]);
	const members: Array<{ local: string; index: number }> = [];
	const logging = (name: string) => ABOVE_DEBUG_MEMBERS.includes(name) || name === "logWithLevel";
	for (const match of code.matchAll(/\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
		if (match[1] !== undefined) continue;
		for (const raw of (match[2] as string).split(",")) {
			const spec = /^\s*(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(raw);
			if (spec === null || spec[1] !== undefined) continue;
			const imported = spec[2] as string;
			const local = (spec[3] ?? imported) as string;
			if (match[3] === "effect" && imported === "Effect") namespaces.add(local);
			if (match[3] === "effect/Effect" && logging(imported)) members.push({ local, index: match.index });
		}
	}
	for (const match of code.matchAll(/\bimport\s+\*\s+as\s+([\w$]+)\s+from\s*["']effect\/Effect["']/g))
		namespaces.add(match[1] as string);
	for (const match of code.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*([\w$]+)\s*[;\n]/g)) {
		if (!namespaces.has(match[2] as string)) continue;
		for (const raw of (match[1] as string).split(",")) {
			const spec = /^\s*([\w$]+)\s*(?::\s*[\w$]+)?\s*$/.exec(raw);
			if (spec !== null && logging(spec[1] as string)) members.push({ local: spec[1] as string, index: match.index });
		}
	}
	return { namespaces, members };
}

/**
 * The 1-based lines of `text` that log above debug, comments and string contents skipped: a call or a reference to
 * `Effect.logInfo`, `Effect.logError`, `Effect.logFatal`, a bare `Effect.log` or a `logWithLevel` not called with a
 * literal Debug or Trace, through member or bracket access, under any name the file imports `Effect` as, and a named
 * import or destructuring of one of those members (reported at the import, since every use goes through it).
 */
function offendingLines(text: string): readonly number[] {
	// `code` keeps string contents (a bracket access and an import source are strings); `bare` blanks them, so a match
	// whose namespace is blank in `bare` sits inside a string and is not code.
	const code = blank(text, false);
	const bare = blank(text, true);
	const lineOf = (index: number) => code.slice(0, index).split("\n").length;
	const hits: number[] = [];
	const { namespaces, members } = effectBindings(code);
	for (const namespace of namespaces) {
		for (const match of code.matchAll(memberPattern(escapeRegExp(namespace)))) {
			const member = match[1] ?? match[3];
			if (bare.slice(match.index, match.index + namespace.length) !== namespace) continue;
			if (member === "logWithLevel" && DEBUG_LEVEL.test(code.slice(match.index + match[0].length))) continue;
			hits.push(lineOf(match.index));
		}
	}
	for (const { index } of members) hits.push(lineOf(index));
	return [...new Set(hits)].sort((a, b) => a - b);
}

/** Library source files on disk, tracked or untracked and not ignored: the files the span scanner reads. */
function libraryFiles(): readonly string[] {
	return sourceFiles(ROOT).filter((file) => /\.(?:ts|tsx|mts)$/.test(file));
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

	it("catches a reference, a bracket access, an aliased namespace and a named import (positive control)", () => {
		assert.deepEqual(offendingLines("const log = Effect.logError;"), [1]);
		assert.deepEqual(offendingLines("pipe(x, Effect.tapError(Effect.logInfo));"), [1]);
		assert.deepEqual(offendingLines("const log = Effect.logWithLevel;"), [1]);
		assert.deepEqual(offendingLines('yield* Effect["logInfo"]("a");'), [1]);
		assert.deepEqual(offendingLines("yield* Effect[ 'logFatal' ](c);"), [1]);
		assert.deepEqual(offendingLines('import { Effect as E } from "effect";\nyield* E.logError(c);'), [2]);
		assert.deepEqual(offendingLines('import * as Fx from "effect/Effect";\nyield* Fx.log("a");'), [2]);
		assert.deepEqual(offendingLines('import { logError } from "effect/Effect";\nyield* logError(c);'), [1]);
		assert.deepEqual(offendingLines('import { map, logInfo as info } from "effect/Effect";'), [1]);
		assert.deepEqual(offendingLines("const { logFatal } = Effect;"), [1]);
	});

	it("ignores comments, debug, trace and warning", () => {
		assert.deepEqual(offendingLines("// Effect.logInfo('a')"), []);
		assert.deepEqual(offendingLines("/**\n * Effect\n * .logError(x)\n */"), []);
		assert.deepEqual(offendingLines("Effect.logDebug('a'); Effect.logTrace('a');"), []);
		assert.deepEqual(offendingLines("Effect.logWarning('a');"), []);
		assert.deepEqual(offendingLines("Effect.logWithLevel('Debug')(text)"), []);
		assert.deepEqual(offendingLines("Effect.logWithLevel('Trace')(text)"), []);
	});

	it("ignores a string, a longer name, a debug member referenced, and imports that log nothing above debug", () => {
		assert.deepEqual(offendingLines('const s = "Effect.logInfo(x)";'), []);
		assert.deepEqual(offendingLines("const s = 'see Effect[\"logError\"]';"), []);
		assert.deepEqual(offendingLines("MyEffect.logInfo('a'); Effect.logInfoish;"), []);
		assert.deepEqual(offendingLines("const log = Effect.logDebug; Effect['logTrace']('a');"), []);
		assert.deepEqual(offendingLines('import { logDebug, logWarning } from "effect/Effect";'), []);
		assert.deepEqual(offendingLines('import type { logError } from "effect/Effect";'), []);
		assert.deepEqual(offendingLines('import { logError } from "./mine.js";'), []);
		assert.deepEqual(offendingLines('import { Effect as E } from "effect";\nE.logDebug("a");'), []);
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
