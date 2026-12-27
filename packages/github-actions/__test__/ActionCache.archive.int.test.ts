// @module-tag int
import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "effect/http";
import { ActionCache } from "../src/index.js";
import { bridgeVersion } from "../src/internal/cacheArchive.js";
import { fileTransfer } from "./helpers/fileTransfer.js";
import { withoutZstd } from "./helpers/zstdProbe.js";
import { json, resultsEnv, twirpFetch } from "./results.js";

/**
 * Archives through the machine's own `tar`, both ways between this package and the command lines `actions/cache` runs.
 *
 * @remarks
 * The upstream side is written out here as `internal/tar.ts` builds it, so a drift in the package's own spelling shows
 * as an archive the other side cannot read. On macOS that is BSD tar unless `gtar` is installed; on Linux it is GNU.
 */

const runs = (program: string): boolean => {
	try {
		execFileSync(program, ["--version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
};

const hasZstd = ["zstd", "zstdmt", "unzstd"].every(runs);
const RUNNER_OS = process.platform === "darwin" ? "macOS" : "Linux";
const TAR = process.platform === "darwin" && runs("gtar") ? "gtar" : "tar";
const PLATFORM_FLAGS = TAR === "gtar" ? ["--delay-directory-restore"] : [];

/** Two workspaces at one depth beside a store outside both, as two runners with different checkouts have them. */
const withRunners = <A, E>(use: (dirs: { root: string; one: string; two: string }) => Effect.Effect<A, E>) => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "effected-cache-archive-")));
	const one = join(root, "one", "work");
	const two = join(root, "two", "work");
	for (const directory of [one, two]) mkdirSync(directory, { recursive: true });
	return use({ root, one, two }).pipe(
		Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
	);
};

/** One cache service and blob store, keyed by version, and the live cache of a runner with `workspace`. */
const service = () => {
	const { blobs, transfer } = fileTransfer();
	const url = (version: unknown) => `https://blob.example/${String(version)}`;
	const { fetch } = twirpFetch({
		GetCacheEntryDownloadURL: ({ key, version }) =>
			blobs.has(url(version))
				? json({ ok: true, signedDownloadUrl: url(version), matchedKey: key })
				: json({ ok: false }),
		CreateCacheEntry: ({ version }) => json({ ok: true, signedUploadUrl: url(version) }),
		FinalizeCacheEntryUpload: () => json({ ok: true }),
	});
	const runner = (workspace: string, zstd: boolean) =>
		ActionCache.layerWith(transfer).pipe(
			Layer.provide(zstd ? NodeServices.layer : withoutZstd(NodeServices.layer)),
			Layer.provide(
				Layer.mergeAll(
					resultsEnv({ GITHUB_WORKSPACE: workspace, RUNNER_OS }),
					NodeServices.layer,
					FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
				),
			),
		);
	return { blobs, url, runner };
};

/** The runner's workspace, `given`, is a link to `real`, which sits at another depth; `real` holds `store`. */
const withLinkedWorkspace = <A, E>(use: (dirs: { root: string; given: string; real: string }) => Effect.Effect<A, E>) =>
	withRunners(({ root }) => {
		const real = join(root, "disk", "a", "b", "work");
		const given = join(root, "linked");
		mkdirSync(join(real, "store"), { recursive: true });
		for (const name of ["keep", "secret"]) writeFileSync(join(real, "store", name), name);
		symlinkSync(real, given);
		return use({ root, given, real });
	});

const save = (paths: ReadonlyArray<string>) => Effect.flatMap(ActionCache, (cache) => cache.save(paths, "k"));
const restore = (paths: ReadonlyArray<string>) => Effect.flatMap(ActionCache, (cache) => cache.restore(paths, "k"));

const METHODS = [
	{ name: "gzip", zstd: false, pack: ["-z"], unpack: ["-z"], file: "cache.tgz", magic: [0x1f, 0x8b] },
	{
		name: "zstd",
		zstd: true,
		pack: ["--use-compress-program", "zstdmt"],
		unpack: ["--use-compress-program", "unzstd"],
		file: "cache.tzst",
		magic: [0x28, 0xb5],
	},
];

for (const method of METHODS) {
	describe.skipIf(method.zstd && !hasZstd)(`an archive compressed with ${method.name}`, () => {
		const PATHS = ["node_modules", "../../store", "-dash.txt"];

		it.live("saved in one workspace lands beside another, a name like an option included", () =>
			withRunners(({ root, one, two }) =>
				Effect.gen(function* () {
					mkdirSync(join(one, "node_modules", "pkg"), { recursive: true });
					writeFileSync(join(one, "node_modules", "pkg", "index.js"), "module");
					symlinkSync("pkg", join(one, "node_modules", "link"));
					writeFileSync(join(one, "-dash.txt"), "dash");
					mkdirSync(join(root, "store"));
					writeFileSync(join(root, "store", "entry"), "stored");
					const { blobs, runner } = service();
					const saved = yield* Effect.flatMap(ActionCache, (cache) => cache.save(PATHS, "k")).pipe(
						Effect.provide(runner(one, method.zstd)),
					);
					assert.strictEqual(saved, "written");
					const [archive] = blobs.values();
					assert.deepStrictEqual([...(archive ?? []).slice(0, 2)], method.magic);
					rmSync(join(root, "store"), { recursive: true });
					// The workspace does not exist yet, and the restore makes it.
					rmSync(two, { recursive: true });

					const hit = yield* Effect.flatMap(ActionCache, (cache) => cache.restore(PATHS, "k")).pipe(
						Effect.provide(runner(two, method.zstd)),
					);
					assert.isTrue(Option.getOrThrow(hit).exact);
					assert.strictEqual(readFileSync(join(two, "node_modules", "link", "index.js"), "utf8"), "module");
					assert.strictEqual(readFileSync(join(two, "-dash.txt"), "utf8"), "dash");
					assert.strictEqual(readFileSync(join(root, "store", "entry"), "utf8"), "stored");
				}),
			),
		);

		// A self-hosted runner whose work directory links to another disk: `tar -C` follows the link, so the `..` steps
		// to a path outside the workspace have to climb from the link's target.
		it.live("saves and restores a path outside a workspace reached through a symlink", () =>
			withRunners(({ root }) =>
				Effect.gen(function* () {
					const real = join(root, "disk", "a", "b", "work");
					const linked = join(root, "linked");
					mkdirSync(real, { recursive: true });
					symlinkSync(real, linked);
					mkdirSync(join(root, "store"));
					writeFileSync(join(root, "store", "entry"), "stored");
					const { runner } = service();
					const paths = [join(root, "store")];
					const saved = yield* Effect.flatMap(ActionCache, (cache) => cache.save(paths, "k")).pipe(
						Effect.provide(runner(linked, method.zstd)),
					);
					assert.strictEqual(saved, "written");
					rmSync(join(root, "store"), { recursive: true });

					const hit = yield* Effect.flatMap(ActionCache, (cache) => cache.restore(paths, "k")).pipe(
						Effect.provide(runner(linked, method.zstd)),
					);
					assert.isTrue(Option.isSome(hit));
					assert.strictEqual(readFileSync(join(root, "store", "entry"), "utf8"), "stored");
				}),
			),
		);

		/** The names in the one archive `blobs` holds, directories without their trailing `/`. */
		const names = (root: string, blobs: ReadonlyMap<string, Uint8Array>) => {
			const [archive] = blobs.values();
			writeFileSync(join(root, method.file), archive ?? "");
			const listed = execFileSync(TAR, ["-tf", join(root, method.file), ...method.unpack], { encoding: "utf8" });
			return listed
				.trim()
				.split("\n")
				.map((name) => name.replace(/\/$/, ""))
				.sort();
		};

		it.live("an exclusion under a linked workspace holds however either pattern spells the workspace", () =>
			withLinkedWorkspace(({ root, given, real }) =>
				Effect.gen(function* () {
					const spellings = ["", `${given}/`, `${real}/`];
					for (const include of spellings) {
						for (const exclude of spellings) {
							const { blobs, runner } = service();
							const paths = [`${include}store/*`, `!${exclude}store/secret`];
							yield* save(paths).pipe(Effect.provide(runner(given, method.zstd)));
							assert.deepStrictEqual(names(root, blobs), ["store/keep"], paths.join(" "));
						}
					}
				}),
			),
		);

		it.live("an absolute path inside a linked workspace follows the workspace when the link moves", () =>
			withLinkedWorkspace(({ root, given, real }) =>
				Effect.gen(function* () {
					for (const spelled of [given, real]) {
						const { blobs, runner } = service();
						const paths = [join(spelled, "store")];
						yield* save(paths).pipe(Effect.provide(runner(given, method.zstd)));
						assert.deepStrictEqual(names(root, blobs), ["store", "store/keep", "store/secret"]);

						const moved = join(root, spelled === given ? "moved" : "again");
						mkdirSync(moved);
						unlinkSync(given);
						symlinkSync(moved, given);
						const hit = yield* restore(paths).pipe(Effect.provide(runner(given, method.zstd)));
						assert.isTrue(Option.getOrThrow(hit).exact);
						assert.strictEqual(readFileSync(join(moved, "store", "keep"), "utf8"), "keep");
						unlinkSync(given);
						symlinkSync(real, given);
					}
				}),
			),
		);

		it.live("a relative path that climbs out of a linked workspace starts at the link's target", () =>
			withLinkedWorkspace(({ root, given, real }) =>
				Effect.gen(function* () {
					mkdirSync(join(real, "..", "beside"));
					writeFileSync(join(real, "..", "beside", "entry"), "beside");
					const { blobs, runner } = service();
					yield* save(["../beside"]).pipe(Effect.provide(runner(given, method.zstd)));
					assert.deepStrictEqual(names(root, blobs), ["../beside", "../beside/entry"]);
				}),
			),
		);

		// The link is the directory ABOVE the workspace, `_work` itself: the workspace and what is beside it move together.
		it.live("a path beside the workspace under a linked parent is named as upstream names it", () =>
			withRunners(({ root, two }) =>
				Effect.gen(function* () {
					const disk = join(root, "disk", "a", "b");
					mkdirSync(join(disk, "repo"), { recursive: true });
					mkdirSync(join(disk, "store"));
					writeFileSync(join(disk, "store", "entry"), "stored");
					writeFileSync(join(disk, "store", "secret"), "secret");
					const parent = join(root, "_work");
					symlinkSync(disk, parent);
					const { blobs, runner } = service();
					const paths = [join(parent, "store", "*"), "!../store/secret"];
					yield* save(paths).pipe(Effect.provide(runner(join(parent, "repo"), method.zstd)));
					assert.deepStrictEqual(names(root, blobs), ["../store/entry"]);

					// A runner with no link finds it beside its own workspace.
					yield* restore(paths).pipe(Effect.provide(runner(two, method.zstd)));
					assert.strictEqual(readFileSync(join(two, "..", "store", "entry"), "utf8"), "stored");
				}),
			),
		);

		// On Windows a backslash is a separator, so no file there holds one.
		describe.skipIf(process.platform === "win32")("a POSIX name holding a backslash", () => {
			const roundTrips = (dir: string, pattern: (absolute: string) => string) =>
				withRunners(({ one }) =>
					Effect.gen(function* () {
						const directory = join(one, dir);
						const file = join(directory, "f\\b.txt");
						mkdirSync(directory);
						writeFileSync(file, "kept");
						const { runner } = service();
						const paths = [pattern(directory)];
						yield* Effect.gen(function* () {
							assert.strictEqual(yield* save(paths), "written");
							rmSync(directory, { recursive: true });
							assert.isTrue(Option.getOrThrow(yield* restore(paths)).exact);
						}).pipe(Effect.provide(runner(one, method.zstd)));
						assert.strictEqual(readFileSync(file, "utf8"), "kept");
						assert.deepStrictEqual(readdirSync(directory), ["f\\b.txt"]);
					}),
				);

			it.live("round-trips a file whose name holds a backslash", () => roundTrips("store", () => "store/*"));

			// The documented spelling for an absolute path, through a directory whose own name holds one.
			it.live("round-trips a directory whose name holds a backslash, named through literalPath", () =>
				roundTrips("d\\e", (absolute) => ActionCache.literalPath(absolute, "/")),
			);
		});

		it.live("goes both ways between this package and upstream's command lines", () =>
			withRunners(({ root, one, two }) =>
				Effect.gen(function* () {
					const scratch = join(root, "scratch");
					mkdirSync(scratch);
					const { blobs, url, runner } = service();
					writeFileSync(join(one, "ours.txt"), "ours");
					yield* Effect.flatMap(ActionCache, (cache) => cache.save(["ours.txt"], "k")).pipe(
						Effect.provide(runner(one, method.zstd)),
					);
					const [entry] = blobs.entries();
					writeFileSync(join(scratch, "ours"), entry?.[1] ?? "");
					const unpack = ["-xf", join(scratch, "ours"), "-P", "-C", two, ...PLATFORM_FLAGS, ...method.unpack];
					execFileSync(TAR, unpack);
					assert.strictEqual(readFileSync(join(two, "ours.txt"), "utf8"), "ours");

					// What upstream packs under the version this package asks for.
					writeFileSync(join(one, "ours.txt"), "theirs");
					writeFileSync(join(scratch, "manifest.txt"), "ours.txt");
					const { file } = method;
					const pack = ["--posix", "-cf", file, "--exclude", file, "-P", "-C", one, "--files-from", "manifest.txt"];
					execFileSync(TAR, [...pack, ...PLATFORM_FLAGS, ...method.pack], { cwd: scratch });
					blobs.set(entry?.[0] ?? url("none"), readFileSync(join(scratch, file)));
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["ours.txt"], "k")).pipe(
						Effect.provide(runner(two, method.zstd)),
					);
					assert.strictEqual(readFileSync(join(two, "ours.txt"), "utf8"), "theirs");
				}),
			),
		);
	});
}

describe.skipIf(!hasZstd)("a gzip entry on a runner with zstd", () => {
	it.live("restores absolute entries where they were and relative ones in the workspace, then is replaced", () =>
		withRunners(({ root, one, two }) =>
			Effect.gen(function* () {
				const { blobs, url, runner } = service();
				const absolute = join(root, "store", "entry");
				mkdirSync(join(root, "store"));
				writeFileSync(absolute, "stored");
				writeFileSync(join(one, "relative.txt"), "beside");
				writeFileSync(join(root, "list"), `${absolute}\n`);
				const archive = join(root, "old.tgz");
				execFileSync("tar", ["czPf", archive, "-T", join(root, "list"), "-C", one, "relative.txt"]);
				rmSync(absolute);
				const paths = [absolute];
				blobs.set(url(bridgeVersion(paths)), readFileSync(archive));

				yield* Effect.gen(function* () {
					const cache = yield* ActionCache;
					assert.isFalse(Option.getOrThrow(yield* cache.restore(paths, "k")).exact);
					assert.strictEqual(readFileSync(absolute, "utf8"), "stored");
					assert.deepStrictEqual(readdirSync(two), ["relative.txt"]);
					assert.strictEqual(yield* cache.save(paths, "k"), "written");
					assert.isTrue(Option.getOrThrow(yield* cache.restore(paths, "k")).exact);
				}).pipe(Effect.provide(runner(two, true)));
			}),
		),
	);
});
