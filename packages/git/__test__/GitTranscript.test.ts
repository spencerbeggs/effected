import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Effect, Layer, Logger, PlatformError, References } from "effect";
import { Git } from "../src/Git.js";
import { Attr } from "../src/internal/telemetry.js";
import type { ScriptResult } from "./fixtures.js";
import { GitOverMemory, scripted } from "./fixtures.js";

const cwd = "/repo";

interface Entry {
	readonly level: string;
	readonly text: string;
	readonly annotations: Record<string, unknown>;
}

/** Runs `program` with a capturing logger; `level` undefined keeps the default minimum level. */
const capture = <A, E>(
	program: Effect.Effect<A, E, Git>,
	script: (args: ReadonlyArray<string>) => ScriptResult,
	level?: "Debug",
) => {
	const entries: Array<Entry> = [];
	const logger = Logger.make((options) => {
		const message = Array.isArray(options.message) ? options.message : [options.message];
		entries.push({
			level: options.logLevel,
			text: message.map(String).join("\n"),
			annotations: options.fiber.getRef(References.CurrentLogAnnotations),
		});
	});
	const layer = Layer.mergeAll(GitOverMemory.pipe(Layer.provide(scripted(script))), Logger.layer([logger]));
	const withLevel = level === undefined ? program : Effect.provideService(program, References.MinimumLogLevel, level);
	return withLevel.pipe(
		Effect.provide(layer),
		Effect.exit,
		Effect.map((exit) => ({ exit, entries })),
	);
};

describe("Git transcript", () => {
	it.effect("a span carries registry keys and never the url", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.flatMap(Git, (git) => git.remoteAdd(cwd, "origin", "https://u:tok@h/o/r")),
			).pipe(Effect.provide(GitOverMemory.pipe(Layer.provide(scripted(() => ({}))))));
			const span = spans.find((s) => s.name === "effected.git.Git.remoteAdd");
			assert.strictEqual(span?.attributes.get(Attr.remoteName), "origin");
			assert.isFalse(span?.attributes.has("effected.git.cwd"), "the working directory is never recorded");
			assert.notInclude([...(span?.attributes.values() ?? [])], cwd);
			assert.isFalse(span?.attributes.has("cwd"), "the old bare key is gone");
			assert.notInclude(JSON.stringify([...(span?.attributes ?? [])]), "tok");
		}),
	);

	it.effect("no span records a filesystem location: the clone target, a worktree or a config file", () =>
		Effect.gen(function* () {
			const location = "/Users/someone/private";
			const { spans } = yield* SpanCapture.run(
				Effect.flatMap(Git, (git) =>
					Effect.all([
						git.clone(cwd, { url: "https://h/o/r", directory: `${location}/clone` }),
						git.worktreeAdd(cwd, `${location}/worktree`),
						git.worktreeRemove(cwd, `${location}/worktree`),
						git.configSet(cwd, "user.name", "someone", { file: `${location}/gitconfig` }),
					]),
				),
			).pipe(Effect.provide(GitOverMemory.pipe(Layer.provide(scripted(() => ({}))))));
			const names = spans.map((span) => span.name);
			for (const name of ["clone", "worktreeAdd", "worktreeRemove", "configSet"]) {
				assert.include(names, `effected.git.Git.${name}`, "control: the span ran");
			}
			for (const span of spans) {
				for (const key of ["cwd", "clone_directory", "worktree_path", "config_file"]) {
					assert.isFalse(span.attributes.has(`effected.git.${key}`), `${span.name} records effected.git.${key}`);
				}
				assert.notInclude(JSON.stringify([...span.attributes]), location, span.name);
			}
		}),
	);

	it.effect("hashFile and mv record a relative path and drop an absolute one", () =>
		Effect.gen(function* () {
			const location = "/Users/someone/private";
			const { spans } = yield* SpanCapture.run(
				Effect.flatMap(Git, (git) =>
					Effect.all([
						Effect.exit(git.hashFile(cwd, `${location}/file.txt`)),
						Effect.exit(git.hashFile(cwd, "src/file.txt")),
						git.mv(cwd, `${location}/a.txt`, "b.txt"),
					]),
				),
			).pipe(Effect.provide(GitOverMemory.pipe(Layer.provide(scripted(() => ({}))))));
			const hashes = spans.filter((span) => span.name === "effected.git.Git.hashFile");
			assert.lengthOf(hashes, 2, "control: both hashFile spans ran");
			assert.deepStrictEqual(
				hashes.map((span) => span.attributes.get(Attr.path)),
				[undefined, "src/file.txt"],
			);
			const mv = spans.find((span) => span.name === "effected.git.Git.mv");
			assert.isFalse(mv?.attributes.has(Attr.sourcePath));
			assert.strictEqual(mv?.attributes.get(Attr.destinationPath), "b.txt");
			for (const span of spans) assert.notInclude(JSON.stringify([...span.attributes]), location, span.name);
		}),
	);

	it.effect("config key and section spans never carry a url credential", () =>
		Effect.gen(function* () {
			const key = "url.https://u:tok@h/.insteadOf";
			const { spans } = yield* SpanCapture.run(
				Effect.flatMap(Git, (git) =>
					Effect.andThen(git.configGet(cwd, key), git.configRemoveSection(cwd, "url.https://u:tok@h/")),
				),
			).pipe(Effect.provide(GitOverMemory.pipe(Layer.provide(scripted(() => ({}))))));
			const get = spans.find((s) => s.name === "effected.git.Git.configGet");
			const section = spans.find((s) => s.name === "effected.git.Git.configRemoveSection");
			assert.isDefined(get);
			assert.isDefined(section);
			assert.include(String(get?.attributes.get(Attr.configKey)), ".insteadOf");
			assert.include(String(section?.attributes.get(Attr.configSection)), "h/");
			assert.notInclude(JSON.stringify([...(get?.attributes ?? []), ...(section?.attributes ?? [])]), "tok");
		}),
	);

	it.effect("a credential with a space in its userinfo is masked whole, in the span and in the error args", () =>
		Effect.gen(function* () {
			const key = "url.https://user:hunter two@h/.insteadOf";
			const section = "url.https://user:hunter two@h/";
			const { spans } = yield* SpanCapture.run(
				Effect.flatMap(Git, (git) =>
					Effect.andThen(git.configGet(cwd, key), git.configRenameSection(cwd, section, section)),
				),
			).pipe(Effect.provide(GitOverMemory.pipe(Layer.provide(scripted(() => ({}))))));
			const attributes = JSON.stringify(
				spans
					.filter((s) => s.name === "effected.git.Git.configGet" || s.name === "effected.git.Git.configRenameSection")
					.flatMap((s) => [...s.attributes]),
			);
			assert.include(attributes, ".insteadOf");
			assert.include(attributes, "h/");
			assert.notInclude(attributes, "hunter");
			assert.notInclude(attributes, "two");

			const layer = GitOverMemory.pipe(Layer.provide(scripted(() => ({ exit: 128, stderr: "fatal: bad config" }))));
			const errors = yield* Effect.all([
				Effect.flip(Effect.flatMap(Git, (git) => git.configUnset(cwd, key))),
				Effect.flip(Effect.flatMap(Git, (git) => git.configRemoveSection(cwd, section))),
			]).pipe(Effect.provide(layer));
			for (const error of errors) {
				assert.strictEqual(error._tag, "GitCommandError");
				const args = (error as { args: ReadonlyArray<string> }).args.join("\n");
				assert.include(args, "url.");
				assert.notInclude(args, "hunter");
				assert.notInclude(args, "two");
			}
		}),
	);

	it.effect("the Debug transcript never carries a url credential from a config key", () =>
		Effect.gen(function* () {
			const { entries } = yield* capture(
				Effect.flatMap(Git, (git) => git.configGet(cwd, "url.https://u:tok@h/.insteadOf")),
				() => ({}),
				"Debug",
			);
			assert.notInclude(JSON.stringify(entries), "tok");
		}),
	);

	it.effect("a failed config operation never carries a url credential from its key or section in the error", () =>
		Effect.gen(function* () {
			const key = "url.https://u:tok@h/.insteadOf";
			const section = "url.https://u:tok@h/";
			const stderr = `fatal: bad config ${key}`;
			const layer = GitOverMemory.pipe(Layer.provide(scripted(() => ({ exit: 128, stderr }))));
			const errors = yield* Effect.all([
				Effect.flip(Effect.flatMap(Git, (git) => git.configUnset(cwd, key))),
				Effect.flip(Effect.flatMap(Git, (git) => git.configRemoveSection(cwd, section))),
				Effect.flip(Effect.flatMap(Git, (git) => git.configRenameSection(cwd, section, "other"))),
				Effect.flip(Effect.flatMap(Git, (git) => git.configSet(cwd, key, "v"))),
			]).pipe(Effect.provide(layer));
			assert.strictEqual(errors.length, 4);
			for (const error of errors) {
				assert.strictEqual(error._tag, "GitCommandError");
				const rendered = [
					JSON.stringify(error),
					String(error),
					error.message,
					...(error as { args: ReadonlyArray<string> }).args,
				].join("\n");
				assert.notInclude(rendered, "tok");
				assert.include(rendered, "url.");
			}
		}),
	);

	it.effect("each invocation logs its redacted argv at Debug", () =>
		Effect.gen(function* () {
			const { entries } = yield* capture(
				Effect.flatMap(Git, (git) => git.remoteAdd(cwd, "origin", "https://u:tok@h/o/r")),
				() => ({}),
				"Debug",
			);
			const debug = entries.filter((e) => e.level === "Debug");
			assert.strictEqual(debug.length, 1);
			assert.include(debug[0]?.text, "<redacted>");
			assert.notInclude(debug[0]?.text, "tok");
			assert.isTrue(debug[0]?.text.startsWith("git ") ?? false);
			assert.isFalse("effected.git.cwd" in (debug[0]?.annotations ?? {}), "the working directory is never annotated");
			assert.notInclude(Object.values(debug[0]?.annotations ?? {}), cwd);
			assert.strictEqual(debug[0]?.annotations[Attr.exitCode], 0);
			assert.isNumber(debug[0]?.annotations[Attr.durationMs]);
		}),
	);

	it.effect("stderr in the transcript is its size, never its text", () =>
		Effect.gen(function* () {
			const stderr = "fatal: https://u:tok@h/o/r not found";
			const { entries } = yield* capture(
				Effect.flatMap(Git, (git) => git.remoteAdd(cwd, "origin", "https://u:tok@h/o/r")),
				() => ({ exit: 128, stderr }),
				"Debug",
			);
			assert.strictEqual(entries.length, 1);
			assert.include(entries[0]?.text, `stderr: <${stderr.length} bytes, 1 line>`);
			assert.notInclude(entries[0]?.text, "not found");
			assert.notInclude(entries[0]?.text, "tok");
			assert.strictEqual(entries[0]?.annotations[Attr.exitCode], 128);
		}),
	);

	it.effect("config reads log a byte count, not stdout", () =>
		Effect.gen(function* () {
			const stdout = "AUTHORIZATION: basic c2VjcmV0\n";
			const key = "http.https://github.com/.extraheader";
			const reads: ReadonlyArray<Effect.Effect<unknown, unknown, Git>> = [
				Effect.flatMap(Git, (git) => git.configGet(cwd, key)),
				Effect.flatMap(Git, (git) => git.configGetAll(cwd, key)),
				Effect.flatMap(Git, (git) => git.configList(cwd)),
			];
			for (const read of reads) {
				const { entries } = yield* capture(read, () => ({ stdout }), "Debug");
				assert.strictEqual(entries.length, 1);
				assert.include(entries[0]?.text, `stdout: <${new TextEncoder().encode(stdout).length} bytes, 1 line>`);
				assert.notInclude(entries[0]?.text, "c2VjcmV0");
			}
		}),
	);

	it.effect("a config invocation outside the read flags still logs a byte count", () =>
		Effect.gen(function* () {
			// A write shape carries none of --get/--get-all/--list; fail-closed means its stdout is withheld too.
			const stdout = "AUTHORIZATION: basic c2VjcmV0\n";
			const { entries } = yield* capture(
				Effect.flatMap(Git, (git) => git.configSet(cwd, "http.extraheader", "x")),
				() => ({ stdout }),
				"Debug",
			);
			assert.strictEqual(entries.length, 1);
			assert.include(entries[0]?.text, `stdout: <${new TextEncoder().encode(stdout).length} bytes, 1 line>`);
			assert.notInclude(entries[0]?.text, "c2VjcmV0");
		}),
	);

	it.effect("ordinary stdout is logged as its size, never its text", () =>
		Effect.gen(function* () {
			const stdout = "added https://u:tok@h/o/r\n";
			const { entries } = yield* capture(
				Effect.flatMap(Git, (git) => git.remoteAdd(cwd, "origin", "https://u:tok@h/o/r")),
				() => ({ stdout }),
				"Debug",
			);
			assert.strictEqual(entries.length, 1);
			assert.include(entries[0]?.text, `stdout: <${stdout.length} bytes, 1 line>`);
			assert.notInclude(entries[0]?.text, "added");
			assert.notInclude(entries[0]?.text, "tok");
		}),
	);

	it.effect("a stream's size counts its bytes and its lines, an unterminated last line included", () =>
		Effect.gen(function* () {
			const sizes: Array<string | undefined> = [];
			for (const stdout of ["x".repeat(10_000), "a\nb\nc", "a\nb\n", "\u00e9\n"]) {
				const { entries } = yield* capture(
					Effect.flatMap(Git, (git) => git.revParse(cwd, "HEAD")),
					() => ({ stdout }),
					"Debug",
				);
				sizes.push(entries[0]?.text.split("\n")[1]);
			}
			assert.deepStrictEqual(sizes, [
				"stdout: <10000 bytes, 1 line>",
				"stdout: <5 bytes, 3 lines>",
				"stdout: <4 bytes, 2 lines>",
				"stdout: <3 bytes, 1 line>",
			]);
		}),
	);

	it.effect("a spawn failure is logged as spawn-failed", () =>
		Effect.gen(function* () {
			const { entries } = yield* capture(
				Effect.flatMap(Git, (git) => git.revParse(cwd, "HEAD")),
				() =>
					PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn", description: "x" }),
				"Debug",
			);
			assert.strictEqual(entries.length, 1);
			assert.strictEqual(entries[0]?.annotations[Attr.exitCode], "spawn-failed");
		}),
	);

	it.effect("nothing is logged at the default level", () =>
		Effect.gen(function* () {
			const { entries } = yield* capture(
				Effect.flatMap(Git, (git) => git.revParse(cwd, "HEAD")),
				() => ({ stdout: "abc\n" }),
			);
			assert.strictEqual(entries.length, 0);
		}),
	);
});
