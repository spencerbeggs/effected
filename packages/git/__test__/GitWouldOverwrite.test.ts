// Git.wouldOverwrite over a scripted spawner and a seeded memfs volume: how the listings git answers and what the
// filesystem holds combine into OverwriteEntry values, including the folding and unreadable cases a real host can
// only show some of.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemOptions, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { ConfigProvider, Effect, Layer, Path, PlatformError } from "effect";
import { Git, GitCommandError, OverwriteEntry } from "../src/Git.js";
import { configBoolAnswer, scripted } from "./fixtures.js";

const TOP = "/repo";

/** What the scripted git answers: the two trees as `mode type oid path` rows, and each listing. */
interface Repo {
	readonly head?: ReadonlyArray<string> | undefined;
	readonly target: ReadonlyArray<string>;
	readonly staged?: ReadonlyArray<string>;
	readonly unstaged?: ReadonlyArray<string>;
	/** What the unstaged listing adds when it descends into submodules (`--ignore-submodules=none`). */
	readonly submodules?: ReadonlyArray<string>;
	readonly untracked?: ReadonlyArray<string>;
	readonly ignored?: ReadonlyArray<string>;
	/** `core.precomposeunicode` as written in the config file: `null` is a bare key, left out is unset. */
	readonly precompose?: string | null;
}

const blob = (path: string, oid = "a".repeat(40)) => `100644 blob ${oid}\t${path}`;
const link = (path: string) => `120000 blob ${"c".repeat(40)}\t${path}`;
const gitlink = (path: string) => `160000 commit ${"d".repeat(40)}\t${path}`;
const nul = (items: ReadonlyArray<string>) => items.map((item) => `${item}\0`).join("");

const answer = (repo: Repo, seen: Array<ReadonlyArray<string>>) => (args: ReadonlyArray<string>) => {
	seen.push([...args]);
	const [command] = args;
	if (command === "rev-parse") return { stdout: `${TOP}\n`, exit: 0 };
	if (command === "cat-file") {
		return repo.head === undefined ? { stderr: "fatal: Not a valid object name HEAD\n", exit: 128 } : { exit: 0 };
	}
	if (command === "ls-tree") return { stdout: nul(args.includes("HEAD") ? (repo.head ?? []) : repo.target), exit: 0 };
	if (command === "diff") {
		const unstaged = args.includes("--ignore-submodules=none")
			? [...(repo.unstaged ?? []), ...(repo.submodules ?? [])]
			: (repo.unstaged ?? []);
		return { stdout: nul(args.includes("--cached") ? (repo.staged ?? []) : unstaged), exit: 0 };
	}
	if (command === "ls-files")
		return { stdout: nul(args.includes("--ignored") ? (repo.ignored ?? []) : (repo.untracked ?? [])), exit: 0 };
	if (command === "config") {
		if (repo.precompose === undefined) return { exit: 1 };
		return configBoolAnswer(args, "core.precomposeunicode", repo.precompose);
	}
	return { stderr: `unscripted: ${args.join(" ")}`, exit: 2 };
};

const wouldOverwrite = (
	repo: Repo,
	seed: MemoryFileSystemSeed,
	options?: MemoryFileSystemOptions,
	narrow?: { readonly untrackedParents?: boolean; readonly submodules?: boolean },
) =>
	Effect.gen(function* () {
		const seen: Array<ReadonlyArray<string>> = [];
		const result = yield* Effect.gen(function* () {
			const git = yield* Git;
			return yield* git.wouldOverwrite(TOP, "target", narrow);
		}).pipe(
			Effect.provide(
				Git.layer.pipe(Layer.provide(Layer.mergeAll(MemoryFileSystem.layerWith(seed, options), Path.layer))),
			),
			Effect.provide(scripted(answer(repo, seen))),
			Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))),
		);
		return { result, seen };
	});

const entry = (fields: ConstructorParameters<typeof OverwriteEntry>[0]) => OverwriteEntry.make(fields);

describe("Git.wouldOverwrite (scripted)", () => {
	it.effect("reads both trees, both diffs with rename detection off, and both untracked listings", () =>
		Effect.gen(function* () {
			const { result, seen } = yield* wouldOverwrite({ head: [blob("f.txt")], target: [blob("f.txt")] }, {});
			assert.deepStrictEqual(result, []);
			assert.deepStrictEqual(seen, [
				["rev-parse", "--show-toplevel"],
				["ls-tree", "-r", "-z", "target"],
				["cat-file", "-e", "HEAD"],
				["ls-tree", "-r", "-z", "HEAD"],
				["diff", "--name-only", "-z", "--no-relative", "--ignore-submodules=all", "--no-renames"],
				["diff", "--name-only", "-z", "--no-relative", "--ignore-submodules=none", "--no-renames"],
				["diff", "--name-only", "-z", "--no-relative", "--no-renames", "--cached"],
				["ls-files", "--others", "--exclude-standard", "-z", "--full-name"],
				["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--directory", "--full-name"],
				["config", "--type=bool", "--get", "core.precomposeunicode"],
			]);
		}),
	);

	it.effect("reports every tracked change once as modified, before anything the target writes there", () =>
		Effect.gen(function* () {
			const { result } = yield* wouldOverwrite(
				{
					head: [blob("f.txt")],
					target: [blob("f.txt", "b".repeat(40))],
					staged: ["f.txt", "new.txt"],
					unstaged: ["f.txt"],
				},
				{ [`${TOP}/f.txt`]: "edited\n", [`${TOP}/new.txt`]: "new\n" },
			);
			assert.deepStrictEqual(result, [
				entry({ path: "f.txt", reason: "modified" }),
				entry({ path: "new.txt", reason: "modified" }),
			]);
		}),
	);

	it.effect("an unborn HEAD tracks nothing: the target's paths on disk are untracked or ignored", () =>
		Effect.gen(function* () {
			const { result, seen } = yield* wouldOverwrite(
				{ target: [blob("a.txt"), blob("out/b.txt"), blob("absent.txt")], ignored: ["out/"] },
				{ [`${TOP}/a.txt`]: "a", [`${TOP}/out/b.txt`]: "b" },
			);
			assert.isFalse(seen.some((args) => args[0] === "ls-tree" && args.includes("HEAD")));
			// The ignored directory is named as the parent the move writes into, and the file in it as before.
			assert.deepStrictEqual(result, [
				entry({ path: "a.txt", reason: "untracked", found: "file" }),
				entry({ path: "out", reason: "ignored-parent", found: "directory" }),
				entry({ path: "out/b.txt", reason: "ignored", found: "file" }),
			]);
		}),
	);

	it.effect("a real directory HEAD does not track above an added path is named once, at its outermost", () =>
		Effect.gen(function* () {
			const repo: Repo = {
				head: [blob("lib/a.txt")],
				target: [
					blob("lib/a.txt"),
					blob("lib/new.txt"),
					blob("mine/deep/x.txt"),
					blob("mine/y.txt"),
					blob("out/z.txt"),
				],
				untracked: ["mine/deep/kept.txt"],
				ignored: ["out/"],
			};
			const seed = {
				[`${TOP}/lib/a.txt`]: "a",
				[`${TOP}/mine/deep/kept.txt`]: "kept",
				[`${TOP}/out/o.bin`]: "o",
			};
			const { result } = yield* wouldOverwrite(repo, seed);
			// `lib` is tracked, so writing beside its files is no loss; `mine/deep` is not named beside `mine`.
			assert.deepStrictEqual(result, [
				entry({ path: "mine", reason: "untracked-parent", found: "directory" }),
				entry({ path: "out", reason: "ignored-parent", found: "directory" }),
			]);
			assert.deepStrictEqual((yield* wouldOverwrite(repo, seed, undefined, { untrackedParents: false })).result, []);
		}),
	);

	it.effect("a submodule the descending listing adds is submodule-modified, and the opt-out drops that read", () =>
		Effect.gen(function* () {
			const repo: Repo = {
				head: [blob("f.txt"), gitlink("sub")],
				target: [blob("f.txt"), gitlink("sub")],
				unstaged: ["f.txt"],
				submodules: ["sub"],
			};
			const seed = { [`${TOP}/f.txt`]: "edited", [`${TOP}/sub`]: MemoryFileSystem.directory() };
			const { result } = yield* wouldOverwrite(repo, seed);
			assert.deepStrictEqual(result, [
				entry({ path: "f.txt", reason: "modified" }),
				entry({ path: "sub", reason: "submodule-modified" }),
			]);
			const narrow = yield* wouldOverwrite(repo, seed, undefined, { submodules: false });
			assert.deepStrictEqual(narrow.result, [entry({ path: "f.txt", reason: "modified" })]);
			assert.isFalse(narrow.seen.some((args) => args.includes("--ignore-submodules=none")));
		}),
	);

	it.effect("a path the target removes: a parent that is no longer a directory, and an unreadable entry", () =>
		Effect.gen(function* () {
			const denied = PlatformError.systemError({
				_tag: "PermissionDenied",
				module: "FileSystem",
				method: "lstat",
				pathOrDescriptor: `${TOP}/locked.txt`,
			});
			const { result } = yield* wouldOverwrite(
				{
					head: [
						blob("keep.txt"),
						blob("dir/gone.txt"),
						blob("linked/gone.txt"),
						blob("locked.txt"),
						blob("clean.txt"),
					],
					target: [blob("keep.txt")],
				},
				{
					[`${TOP}/keep.txt`]: "k",
					// A file where the tracked directory was, and a link where another was.
					[`${TOP}/dir`]: "now a file",
					[`${TOP}/away/gone.txt`]: "the user's own",
					[`${TOP}/linked`]: MemoryFileSystem.symlink("away"),
					[`${TOP}/locked.txt`]: "l",
					// Tracked, unchanged and removed by the target: no loss.
					[`${TOP}/clean.txt`]: "c",
				},
				{ faults: { lstat: (path) => (path === `${TOP}/locked.txt` ? Effect.fail(denied) : undefined) } },
			);
			assert.deepStrictEqual(result, [
				entry({ path: "dir", reason: "kind-change", found: "file" }),
				entry({ path: "linked", reason: "kind-change", found: "symlink" }),
				entry({ path: "locked.txt", reason: "unreadable" }),
			]);
		}),
	);

	it.effect("a path the move leaves as it is, or one HEAD tracks as the same kind, is no loss", () =>
		Effect.gen(function* () {
			const { result } = yield* wouldOverwrite(
				{
					head: [blob("same.txt"), blob("changed.txt"), link("l")],
					target: [blob("same.txt"), blob("changed.txt", "b".repeat(40)), link("l")],
				},
				{
					[`${TOP}/same.txt`]: "s",
					[`${TOP}/changed.txt`]: "c",
					[`${TOP}/l`]: MemoryFileSystem.symlink("same.txt"),
				},
			);
			assert.deepStrictEqual(result, []);
		}),
	);

	it.effect("kind-change: a file or link at a parent, and a directory where the target puts a file", () =>
		Effect.gen(function* () {
			const { result } = yield* wouldOverwrite(
				{
					head: [blob("tracked/x"), blob("was-file")],
					target: [blob("docs/a.md"), blob("ln/b"), blob("tools"), blob("tracked"), blob("was-file/c")],
				},
				{
					[`${TOP}/docs`]: "a file",
					[`${TOP}/ln`]: MemoryFileSystem.symlink("/elsewhere"),
					[`${TOP}/elsewhere`]: MemoryFileSystem.directory(),
					[`${TOP}/tools/x`]: "untracked",
					[`${TOP}/tracked/x`]: "tracked",
					[`${TOP}/was-file`]: "HEAD tracks this file",
				},
			);
			// `tracked` is a directory HEAD tracks with nothing untracked in it, and `was-file` is the file HEAD
			// tracks: both are replaced from what HEAD has, so neither is a loss.
			assert.deepStrictEqual(result, [
				entry({ path: "docs", reason: "kind-change", found: "file" }),
				entry({ path: "ln", reason: "kind-change", found: "symlink" }),
				entry({ path: "tools", reason: "kind-change", found: "directory" }),
			]);
		}),
	);

	it.effect("a tracked directory holding untracked or ignored content is a kind-change when it becomes a file", () =>
		Effect.gen(function* () {
			for (const listing of [{ untracked: ["lib/mine.txt"] }, { ignored: ["lib/cache/"] }]) {
				const { result } = yield* wouldOverwrite(
					{ head: [blob("lib/a.txt")], target: [blob("lib")], ...listing },
					{ [`${TOP}/lib/a.txt`]: "a" },
				);
				assert.deepStrictEqual(result, [entry({ path: "lib", reason: "kind-change", found: "directory" })]);
			}
		}),
	);

	it.effect("a new submodule over a directory is no loss, over a file it is a kind-change", () =>
		Effect.gen(function* () {
			const { result } = yield* wouldOverwrite(
				{ head: [], target: [gitlink("sub"), gitlink("blocked")] },
				{ [`${TOP}/sub/x`]: "kept", [`${TOP}/blocked`]: "a file" },
			);
			assert.deepStrictEqual(result, [entry({ path: "blocked", reason: "kind-change", found: "file" })]);
		}),
	);

	it.effect("a case-folding volume: a name found under another spelling is a fold-collision naming it", () =>
		Effect.gen(function* () {
			const { result } = yield* wouldOverwrite(
				{ head: [blob("Readme.md")], target: [blob("README.md"), blob("Docs/new.md")] },
				{ [`${TOP}/Readme.md`]: "readme", [`${TOP}/docs/old.md`]: "untracked" },
				{ caseSensitive: false },
			);
			assert.deepStrictEqual(result, [
				entry({ path: "Docs", reason: "fold-collision", found: "directory", onDisk: "docs" }),
				entry({ path: "README.md", reason: "fold-collision", found: "file", onDisk: "Readme.md" }),
			]);
			// Control: on a case-sensitive volume the same names do not meet.
			const sensitive = yield* wouldOverwrite(
				{ head: [blob("Readme.md")], target: [blob("README.md"), blob("Docs/new.md")] },
				{ [`${TOP}/Readme.md`]: "readme", [`${TOP}/docs/old.md`]: "untracked" },
			);
			assert.deepStrictEqual(sensitive.result, []);
		}),
	);

	it.effect("a decomposed spelling counts as the precomposed one only under core.precomposeunicode", () =>
		Effect.gen(function* () {
			const nfc = "café.txt";
			const nfd = "café.txt";
			// A normalization-insensitive volume, as APFS is: the precomposed lookup finds the decomposed entry.
			const options: MemoryFileSystemOptions = { normalizationSensitive: false };
			const repo = { head: [blob(nfc)], target: [blob(nfc, "b".repeat(40))] };
			const seed = { [`${TOP}/${nfd}`]: "x" };
			assert.deepStrictEqual((yield* wouldOverwrite({ ...repo, precompose: "true" }, seed, options)).result, []);
			assert.deepStrictEqual((yield* wouldOverwrite(repo, seed, options)).result, [
				entry({ path: nfc, reason: "fold-collision", found: "file", onDisk: nfd }),
			]);
			// Control: on a normalization-sensitive volume the precomposed path is simply absent, so nothing collides.
			assert.deepStrictEqual((yield* wouldOverwrite(repo, seed)).result, []);
		}),
	);

	it.effect("reads core.precomposeunicode as git reads a boolean, whatever the spelling", () =>
		Effect.gen(function* () {
			const nfc = "caf\u00e9.txt";
			const nfd = "cafe\u0301.txt";
			const options: MemoryFileSystemOptions = { normalizationSensitive: false };
			const repo = { head: [blob(nfc)], target: [blob(nfc, "b".repeat(40))] };
			const seed = { [`${TOP}/${nfd}`]: "x" };
			const collision = [entry({ path: nfc, reason: "fold-collision", found: "file", onDisk: nfd })];
			// `null` is a bare `precomposeunicode` line, which git reads as true; `key =` is empty, which is false.
			const rows: ReadonlyArray<readonly [string | null, boolean]> = [
				["true", true],
				["yes", true],
				["on", true],
				["1", true],
				["TRUE", true],
				[null, true],
				["false", false],
				["no", false],
				["off", false],
				["0", false],
				["", false],
			];
			for (const [written, precompose] of rows) {
				const { result } = yield* wouldOverwrite({ ...repo, precompose: written }, seed, options);
				assert.deepStrictEqual(result, precompose ? [] : collision, JSON.stringify(written));
			}
		}),
	);

	it.effect("a precomposeunicode value git refuses as no boolean fails typed, as git itself would", () =>
		Effect.gen(function* () {
			const failure = yield* Effect.flip(
				wouldOverwrite({ head: [], target: [], precompose: "maybe" }, {}).pipe(Effect.map(({ result }) => result)),
			);
			assert.instanceOf(failure, GitCommandError);
		}),
	);

	it.effect("a lookup that fails other than by absence is unreadable, never assumed safe", () =>
		Effect.gen(function* () {
			const denied = PlatformError.systemError({
				_tag: "PermissionDenied",
				module: "FileSystem",
				method: "lstat",
				pathOrDescriptor: `${TOP}/secret`,
			});
			const { result } = yield* wouldOverwrite(
				{ head: [], target: [blob("secret/a"), blob("open.txt")] },
				{},
				{ faults: { lstat: (path) => (path === `${TOP}/secret` ? Effect.fail(denied) : undefined) } },
			);
			assert.deepStrictEqual(result, [entry({ path: "secret", reason: "unreadable" })]);
		}),
	);
});
