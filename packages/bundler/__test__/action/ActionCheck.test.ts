// node:path's win32 is allowed here only to build a win32 Path service, so the Windows spelling runs on any host.
import { win32 } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import type { FileSystem } from "effect";
import { Effect, Layer, Option, Path } from "effect";
import { ActionCheck, DriftEntry } from "../../src/index.js";

const STAGE = "/stage";
const SOURCE_YML = "/pkg/action.yml";
const PERSISTED = "/out";

const seed: Readonly<Record<string, string>> = {
	[`${STAGE}/main.js`]: "main\n",
	[`${STAGE}/lib/util.js`]: "util\n",
	[SOURCE_YML]: "name: x\n",
	[`${PERSISTED}/action.yml`]: "name: x\n",
	[`${PERSISTED}/dist/main.js`]: "main\n",
	[`${PERSISTED}/dist/lib/util.js`]: "util\n",
};

const inVolume = <A, E>(
	overrides: Readonly<Record<string, string | null>>,
	program: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>,
) => {
	const files = Object.fromEntries(
		Object.entries({ ...seed, ...overrides }).filter((pair): pair is [string, string] => pair[1] !== null),
	);
	return program.pipe(Effect.provide(MemoryFileSystem.layerWithPath(files)));
};

const persisted = (stagedActionYml: Option.Option<string> = Option.some(SOURCE_YML)) =>
	ActionCheck.compare({
		stagedActionYml,
		stagedDist: STAGE,
		targetDir: PERSISTED,
		target: "persisted",
		includeActionYml: true,
	});

const distOf = (targetDir: string) =>
	ActionCheck.compare({
		stagedActionYml: Option.none(),
		stagedDist: STAGE,
		targetDir,
		target: "dist",
		includeActionYml: false,
	});

/** A win32 `Path` over node's win32 implementation. */
const win32Path = Path.make({
	sep: win32.sep,
	basename: win32.basename,
	dirname: win32.dirname,
	extname: win32.extname,
	format: win32.format,
	isAbsolute: win32.isAbsolute,
	join: win32.join,
	normalize: win32.normalize,
	parse: win32.parse,
	relative: win32.relative,
	resolve: win32.resolve,
	toNamespacedPath: win32.toNamespacedPath,
	fromFileUrl: () => Effect.die("fromFileUrl is not used"),
	toFileUrl: () => Effect.die("toFileUrl is not used"),
});

/** A win32-spelled path as the POSIX volume holds it. */
const toVolume = (path: string) => path.replaceAll("\\", "/");

/** The volume under a win32 `Path`, with the members the comparison calls respelled at the boundary. */
const win32Layer = (files: Readonly<Record<string, string>>) =>
	Layer.merge(
		MemoryFileSystem.layerWith(files, {
			faults: (base) => ({
				access: (path, options) => base.access(toVolume(path), options),
				lstat: (path) => base.lstat(toVolume(path)),
				readDirectory: (path, options) => base.readDirectory(toVolume(path), options),
				readFile: (path) => base.readFile(toVolume(path)),
			}),
		}),
		Layer.succeed(Path.Path, win32Path),
	);

describe("ActionCheck.compare", () => {
	it.effect("identical trees have no drift", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* persisted(), []);
			}),
		),
	);

	it.effect("a changed byte is changed", () =>
		inVolume(
			{ [`${PERSISTED}/dist/main.js`]: "mainX\n", "/pkg/dist/main.js": "x", "/pkg/dist/lib/util.js": "util\n" },
			Effect.gen(function* () {
				const drift = yield* persisted();
				assert.deepStrictEqual(drift, [new DriftEntry({ target: "persisted", path: "dist/main.js", kind: "changed" })]);
				const dist = yield* distOf("/pkg/dist");
				assert.deepStrictEqual(dist, [new DriftEntry({ target: "dist", path: "main.js", kind: "changed" })]);
			}),
		),
	);

	it.effect("a file only in the build is missing", () =>
		inVolume(
			{ [`${PERSISTED}/dist/lib/util.js`]: null, "/pkg/dist/main.js": "main\n" },
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* persisted(), [
					new DriftEntry({ target: "persisted", path: "dist/lib/util.js", kind: "missing" }),
				]);
				assert.deepStrictEqual(yield* distOf("/pkg/dist"), [
					new DriftEntry({ target: "dist", path: "lib/util.js", kind: "missing" }),
				]);
			}),
		),
	);

	it.effect("a file only in the target is extra", () =>
		inVolume(
			{
				[`${PERSISTED}/dist/old.js`]: "old\n",
				"/pkg/dist/main.js": "main\n",
				"/pkg/dist/lib/util.js": "util\n",
				"/pkg/dist/z.js": "z",
			},
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* persisted(), [
					new DriftEntry({ target: "persisted", path: "dist/old.js", kind: "extra" }),
				]);
				assert.deepStrictEqual(yield* distOf("/pkg/dist"), [
					new DriftEntry({ target: "dist", path: "z.js", kind: "extra" }),
				]);
			}),
		),
	);

	it.effect("a backslash in a POSIX file name stays part of the name", () =>
		inVolume(
			{ [`${STAGE}/a\\b.js`]: "x\n" },
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* persisted(), [
					new DriftEntry({ target: "persisted", path: "dist/a\\b.js", kind: "missing" }),
				]);
			}),
		),
	);

	it.effect("a win32 nested file is reported with forward slashes", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* persisted(), [
				new DriftEntry({ target: "persisted", path: "dist/lib/old.js", kind: "extra" }),
				new DriftEntry({ target: "persisted", path: "dist/lib/util.js", kind: "missing" }),
			]);
		}).pipe(
			Effect.provide(
				win32Layer({
					[`${STAGE}/lib/util.js`]: "util\n",
					[SOURCE_YML]: "name: x\n",
					[`${PERSISTED}/action.yml`]: "name: x\n",
					[`${PERSISTED}/dist/lib/old.js`]: "old\n",
				}),
			),
		),
	);

	it.effect("an absent target dir reports every file missing", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* distOf("/nowhere"), [
					new DriftEntry({ target: "dist", path: "lib/util.js", kind: "missing" }),
					new DriftEntry({ target: "dist", path: "main.js", kind: "missing" }),
				]);
			}),
		),
	);

	it.effect("an absent persisted dir reports every file missing, sorted", () =>
		inVolume(
			{
				[`${PERSISTED}/action.yml`]: null,
				[`${PERSISTED}/dist/main.js`]: null,
				[`${PERSISTED}/dist/lib/util.js`]: null,
			},
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* persisted(), [
					new DriftEntry({ target: "persisted", path: "action.yml", kind: "missing" }),
					new DriftEntry({ target: "persisted", path: "dist/lib/util.js", kind: "missing" }),
					new DriftEntry({ target: "persisted", path: "dist/main.js", kind: "missing" }),
				]);
			}),
		),
	);

	it.effect("action.yml is compared when included", () =>
		inVolume(
			{ [`${PERSISTED}/action.yml`]: "name: y\n" },
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* persisted(), [
					new DriftEntry({ target: "persisted", path: "action.yml", kind: "changed" }),
				]);
			}),
		),
	);

	it.effect("no action.yml on either side is not drift", () =>
		inVolume(
			{ [`${PERSISTED}/action.yml`]: null },
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* persisted(Option.none()), []);
			}),
		),
	);
});
