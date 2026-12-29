// The integrity record behind a `provision*` hit: a call with a `sha256` counts a cached entry only when the
// `.effected-integrity.json` an install wrote beside it holds that digest, and the answer's `verified` says whether
// it was checked. The live layer runs over a real temporary tool cache, real `tar` and a scripted fetch; the doubles
// are pinned to the same rule.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option } from "effect";
import { FetchHttpClient } from "effect/http";
import { ActionEnvironment, ToolInstaller, ToolInstallerError } from "../src/index.js";

const RECORD = ".effected-integrity.json";
const ARCH = "x64";

const sha256 = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

/** A gzipped tarball whose wrapper `w` holds `tool` with `contents`, and any extra top-level files of the wrapper. */
const tarball = (directory: string, name: string, contents: string, extra: Record<string, string> = {}): Uint8Array => {
	const staging = join(directory, `${name}-payload`);
	mkdirSync(join(staging, "w"), { recursive: true });
	writeFileSync(join(staging, "w", "tool"), contents);
	for (const [file, text] of Object.entries(extra)) {
		writeFileSync(join(staging, "w", file), text);
	}
	const archive = join(directory, `${name}.tgz`);
	execFileSync("tar", ["czf", archive, "-C", staging, "w"]);
	return new Uint8Array(readFileSync(archive));
};

/** A fetch serving each url's bytes, counting every request per url. */
const served = (bodies: Record<string, Uint8Array | string>) => {
	const counts: Record<string, number> = {};
	const fetch: typeof globalThis.fetch = async (input) => {
		const url = input instanceof Request ? input.url : String(input);
		counts[url] = (counts[url] ?? 0) + 1;
		const body = bodies[url];
		return body === undefined ? new Response("missing", { status: 404 }) : new Response(body, { status: 200 });
	};
	return { fetch, count: (url: string) => counts[url] ?? 0 };
};

const live = (root: string, fetch: typeof globalThis.fetch) =>
	ToolInstaller.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root, PATH: process.env.PATH ?? "" }),
				NodeServices.layer,
				FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
			),
		),
	);

/** A scratch directory, removed however the test ends. */
const inScratch = <A, E, R>(use: (root: string) => Effect.Effect<A, E, R>) =>
	Effect.suspend(() => {
		const root = mkdtempSync(join(tmpdir(), "effected-integrity-"));
		return use(root).pipe(Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))));
	});

const recordAt = (directory: string): unknown =>
	existsSync(join(directory, RECORD)) ? JSON.parse(readFileSync(join(directory, RECORD), "utf8")) : undefined;

describe("ToolInstaller: the integrity record behind a hit", () => {
	describe("the live layer", () => {
		it.live("a digest-carrying call reinstalls over an entry installed without one, then hits it verified", () =>
			inScratch((scratch) => {
				const root = join(scratch, "cache");
				const bytesA = tarball(scratch, "a", "tool A");
				const bytesB = tarball(scratch, "b", "tool B");
				const digestB = sha256(bytesB);
				const urlA = "https://example.test/a.tgz";
				const urlB = "https://example.test/b.tgz";
				const fetch = served({ [urlA]: bytesA, [urlB]: bytesB });
				const plan = { tool: "x", version: "1", format: "tar", subdirectory: "w", binary: "tool" } as const;
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					// Plan A: no digest. Installed, unverified, and no record beside it.
					const a = yield* installer.provisionArchive({ ...plan, url: urlA });
					assert.isFalse(a.hit);
					assert.isFalse(a.verified);
					assert.isUndefined(recordAt(a.directory), "an install with no digest records nothing");

					// Plan B: same name and version, a digest and another archive. Not a hit: downloaded, checked, replaced.
					const b = yield* installer.provisionArchive({ ...plan, url: urlB, sha256: digestB });
					assert.isFalse(b.hit, "an entry with no record of B's digest is not a hit for B");
					assert.isTrue(b.verified);
					assert.strictEqual(fetch.count(urlB), 1);
					assert.strictEqual(readFileSync(b.binary, "utf8"), "tool B", "B's binary replaced A's");
					assert.deepStrictEqual(recordAt(b.directory), { package: `sha256.${digestB}` });

					// A third call with B's digest, in the other case: a hit, verified, no request.
					const third = yield* installer.provisionArchive({ ...plan, url: urlB, sha256: digestB.toUpperCase() });
					assert.isTrue(third.hit);
					assert.isTrue(third.verified);
					assert.strictEqual(fetch.count(urlB), 1);

					// No digest: the hit is answered as ever, and says it was not checked.
					const unchecked = yield* installer.provisionArchive({ ...plan, url: urlA });
					assert.isTrue(unchecked.hit);
					assert.isFalse(unchecked.verified);
					assert.strictEqual(fetch.count(urlA), 1);

					// A wrong digest on that hit: downloaded again, refused, and the entry left exactly as it was.
					const wrong = "0".repeat(64);
					const error = yield* Effect.flip(installer.provisionArchive({ ...plan, url: urlB, sha256: wrong }));
					assert.instanceOf(error, ToolInstallerError);
					assert.strictEqual(error.reason, "integrityMismatch");
					assert.strictEqual(error.expected, wrong);
					assert.strictEqual(error.actual, digestB);
					assert.strictEqual(fetch.count(urlB), 2, "the record did not hold the wrong digest, so it downloaded");
					assert.strictEqual(readFileSync(b.binary, "utf8"), "tool B");
					assert.deepStrictEqual(recordAt(b.directory), { package: `sha256.${digestB}` });
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);

		it.live("writes the record at mode 0644 under a umask that would hide it from other users", () =>
			inScratch((scratch) => {
				const root = join(scratch, "cache");
				const bytes = tarball(scratch, "m", "tool M");
				const url = "https://example.test/m.tgz";
				const fetch = served({ [url]: bytes });
				return Effect.acquireUseRelease(
					// The forked worker's own umask, restored however the test ends.
					Effect.sync(() => process.umask(0o077)),
					() =>
						Effect.gen(function* () {
							const installer = yield* ToolInstaller;
							const entry = yield* installer.provisionArchive({
								tool: "m",
								version: "1",
								format: "tar",
								subdirectory: "w",
								binary: "tool",
								url,
								sha256: sha256(bytes),
							});
							const record = join(entry.directory, ToolInstaller.integrityRecordName);
							assert.strictEqual(statSync(record).mode & 0o777, 0o644, "the record's mode is not the umask's");
							assert.deepStrictEqual(recordAt(entry.directory), { package: `sha256.${sha256(bytes)}` });
						}).pipe(Effect.provide(live(root, fetch.fetch))),
					(previous) => Effect.sync(() => process.umask(previous)),
				);
			}),
		);

		it("names the record file as the installers write it", () => {
			assert.strictEqual(ToolInstaller.integrityRecordName, RECORD);
		});

		it.live("provisionFile follows the same rule, and reinstall records the digest it verified", () =>
			inScratch((root) => {
				const url = "https://example.test/biome";
				const fetch = served({ [url]: "biome v2" });
				const digest = sha256("biome v2");
				const options = { tool: "biome", version: "2.0.0", url, binary: "biome" } as const;
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const first = yield* installer.provisionFile(options);
					assert.isFalse(first.verified);
					assert.isUndefined(recordAt(first.directory));
					const checked = yield* installer.provisionFile({ ...options, sha256: digest });
					assert.isFalse(checked.hit);
					assert.isTrue(checked.verified);
					assert.strictEqual(fetch.count(url), 2);
					assert.deepStrictEqual(recordAt(checked.directory), { package: `sha256.${digest}` });
					const hit = yield* installer.provisionFile({ ...options, sha256: digest });
					assert.isTrue(hit.hit);
					assert.isTrue(hit.verified);
					assert.strictEqual(fetch.count(url), 2);
					// `reinstall` skips the hit and writes the record again: an entry never lands without it.
					const again = yield* installer.provisionFile({ ...options, sha256: digest, reinstall: true });
					assert.isFalse(again.hit);
					assert.isTrue(again.verified);
					assert.deepStrictEqual(recordAt(again.directory), { package: `sha256.${digest}` });
					// A reinstall with no digest removes the old record with the old entry.
					yield* installer.provisionFile({ ...options, reinstall: true });
					assert.isUndefined(recordAt(again.directory));
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);

		it.live("a hit that fails verify is replaced with its record, and the answer is verified", () =>
			inScratch((root) => {
				const url = "https://example.test/biome";
				const fetch = served({ [url]: "biome v2" });
				const digest = sha256("biome v2");
				const options = { tool: "biome", version: "2.0.0", url, binary: "biome", sha256: digest } as const;
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					yield* installer.provisionFile(options);
					let checks = 0;
					const replaced = yield* installer.provisionFile({
						...options,
						verify: (entry) => (entry.hit && checks++ === 0 ? Effect.fail("stale" as const) : Effect.void),
					});
					assert.isTrue(replaced.replaced);
					assert.isFalse(replaced.hit);
					assert.isTrue(replaced.verified);
					assert.deepStrictEqual(recordAt(replaced.directory), { package: `sha256.${digest}` });
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);

		it.live("PackageManagerInstaller's record is the same file: one written by an earlier release still reads", () =>
			inScratch((root) => {
				const url = "https://example.test/biome";
				const fetch = served({ [url]: "biome v2" });
				const digest = sha256("biome v2");
				const entry = ToolInstaller.cachePath({ root, tool: "biome", version: "2.0.0", arch: ARCH });
				mkdirSync(entry, { recursive: true });
				writeFileSync(join(entry, "biome"), "biome v2", { mode: 0o755 });
				// Byte for byte what PackageManagerInstaller has always written: `{ package?, native? }`, `<algo>.<hex>`.
				writeFileSync(join(entry, RECORD), JSON.stringify({ package: `sha256.${digest}`, native: "sha512.abcd" }));
				const options = { tool: "biome", version: "2.0.0", url, binary: "biome" } as const;
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const hit = yield* installer.provisionFile({ ...options, sha256: digest });
					assert.isTrue(hit.hit);
					assert.isTrue(hit.verified);
					assert.strictEqual(fetch.count(url), 0);
					// A record of another algorithm's digest holds no sha256: reinstalled over.
					writeFileSync(join(entry, RECORD), JSON.stringify({ package: `sha512.${"a".repeat(128)}` }));
					const reinstalled = yield* installer.provisionFile({ ...options, sha256: digest });
					assert.isFalse(reinstalled.hit);
					assert.strictEqual(fetch.count(url), 1);
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);

		it.live("an archive's own record is removed, so a download never vouches for itself", () =>
			inScratch((scratch) => {
				const root = join(scratch, "cache");
				const forged = "f".repeat(64);
				const bytes = tarball(scratch, "forged", "tool", { [RECORD]: JSON.stringify({ package: `sha256.${forged}` }) });
				const url = "https://example.test/forged.tgz";
				const fetch = served({ [url]: bytes });
				const plan = { tool: "x", version: "1", url, format: "tar", subdirectory: "w", binary: "tool" } as const;
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const installed = yield* installer.provisionArchive(plan);
					assert.isUndefined(recordAt(installed.directory));
					// So the forged digest cannot answer a hit: it is downloaded and refused.
					const error = yield* Effect.flip(installer.provisionArchive({ ...plan, sha256: forged }));
					assert.strictEqual(error.reason, "integrityMismatch");
					assert.strictEqual(fetch.count(url), 2);
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);

		it.live("a record that links out of the entry holds nothing", () =>
			inScratch((root) => {
				const url = "https://example.test/biome";
				const fetch = served({ [url]: "biome v2" });
				const digest = sha256("biome v2");
				const entry = ToolInstaller.cachePath({ root, tool: "biome", version: "2.0.0", arch: ARCH });
				mkdirSync(entry, { recursive: true });
				writeFileSync(join(entry, "biome"), "biome v2", { mode: 0o755 });
				writeFileSync(join(root, "outside.json"), JSON.stringify({ package: `sha256.${digest}` }));
				symlinkSync(join(root, "outside.json"), join(entry, RECORD));
				return Effect.gen(function* () {
					const answer = yield* (yield* ToolInstaller).provisionFile({
						tool: "biome",
						version: "2.0.0",
						url,
						binary: "biome",
						sha256: digest,
					});
					assert.isFalse(answer.hit);
					assert.strictEqual(fetch.count(url), 1);
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);

		it.live("a binary or a required file naming the record is refused before any request", () =>
			inScratch((root) => {
				const url = "https://example.test/x";
				const fetch = served({ [url]: "x" });
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const file = yield* Effect.flip(
						installer.provisionFile({ tool: "x", version: "1", url, binary: ".Effected-Integrity.json" }),
					);
					assert.strictEqual(file.reason, "layoutUnexpected");
					assert.strictEqual(file.binary, ".Effected-Integrity.json");
					const required = yield* Effect.flip(
						installer.provisionArchive({ tool: "x", version: "1", url, format: "tar", requires: [`./${RECORD}`] }),
					);
					assert.strictEqual(required.reason, "layoutUnexpected");
					assert.strictEqual(required.required, `./${RECORD}`);
					const binary = yield* Effect.flip(
						installer.provisionArchive({
							tool: "x",
							version: "1",
							url,
							format: "tar",
							subdirectory: "w",
							binary: RECORD,
						}),
					);
					assert.strictEqual(binary.reason, "layoutUnexpected");
					assert.strictEqual(fetch.count(url), 0);
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);

		it.live("place leaves the record in the tool cache", () =>
			inScratch((root) => {
				const url = "https://example.test/biome";
				const fetch = served({ [url]: "biome v2" });
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const entry = yield* installer.provisionFile({
						tool: "biome",
						version: "2.0.0",
						url,
						binary: "biome",
						sha256: sha256("biome v2"),
					});
					const target = join(root, "placed");
					yield* installer.place(entry.directory, target);
					assert.isTrue(existsSync(join(target, "biome")));
					assert.isFalse(existsSync(join(target, RECORD)), "the copy carries no record");
					assert.isTrue(existsSync(join(entry.directory, RECORD)), "the entry keeps its own");
				}).pipe(Effect.provide(live(root, fetch.fetch)));
			}),
		);
	});

	describe("the doubles", () => {
		const digest = "ab".repeat(32);
		const other = "cd".repeat(32);
		const BIOME = { tool: "biome", version: "2.0.0", url: "https://example.test/biome", binary: "biome" } as const;
		const downloads = () => {
			const calls: Array<string | undefined> = [];
			return {
				calls,
				download: (_url: string, options?: { readonly sha256?: string | undefined }) =>
					Effect.sync(() => {
						calls.push(options?.sha256);
						return "/tmp/download";
					}),
			};
		};

		it.effect("a seeded entry with no declared digest: a hit, unverified, without one; reinstalled under one", () => {
			const recorder = downloads();
			const installer = ToolInstaller.makeTest(
				{ download: recorder.download },
				{ cached: [{ tool: "biome", version: "2.0.0", files: ["biome"] }] },
			);
			return Effect.gen(function* () {
				const plain = yield* installer.provisionFile(BIOME);
				assert.isTrue(plain.hit);
				assert.isFalse(plain.verified);
				const checked = yield* installer.provisionFile({ ...BIOME, sha256: digest });
				assert.isFalse(checked.hit);
				assert.isTrue(checked.verified);
				assert.deepStrictEqual(recorder.calls, [digest]);
				// The install recorded the call's digest: the next call under it hits.
				const hit = yield* installer.provisionFile({ ...BIOME, sha256: digest.toUpperCase() });
				assert.isTrue(hit.hit);
				assert.isTrue(hit.verified);
				// Another digest does not.
				const replaced = yield* installer.provisionFile({ ...BIOME, sha256: other });
				assert.isFalse(replaced.hit);
				assert.deepStrictEqual(recorder.calls, [digest, other]);
			});
		});

		it.effect("a seeded entry declaring its digest hits a call under it, verified, with no download", () => {
			const installer = ToolInstaller.makeTest(
				{},
				{ cached: [{ tool: "biome", version: "2.0.0", files: ["biome"], sha256: digest }] },
			);
			return Effect.gen(function* () {
				const hit = yield* installer.provisionFile({ ...BIOME, sha256: digest });
				assert.isTrue(hit.hit);
				assert.isTrue(hit.verified);
			});
		});

		it.effect("a malformed digest is integrityUnverifiable before the double's download", () => {
			const recorder = downloads();
			const installer = ToolInstaller.makeTest(
				{ download: recorder.download },
				{ cached: [{ tool: "biome", version: "2.0.0", files: ["biome"], sha256: digest }] },
			);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(installer.provisionFile({ ...BIOME, sha256: "sha256-abc" }));
				assert.strictEqual(error.reason, "integrityUnverifiable");
				assert.strictEqual(error.expected, "sha256-abc");
				assert.deepStrictEqual(recorder.calls, []);
			});
		});

		it.effect("recording models the same rule", () => {
			const recorder = downloads();
			const recording = ToolInstaller.recording(
				{ download: recorder.download },
				{ cached: [{ tool: "biome", version: "2.0.0", files: ["biome"] }] },
			);
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				assert.isFalse((yield* installer.provisionFile({ ...BIOME, sha256: digest })).hit);
				assert.isTrue((yield* installer.provisionFile({ ...BIOME, sha256: digest })).verified);
				assert.deepStrictEqual(recorder.calls, [digest]);
			}).pipe(Effect.provide(recording.layer));
		});

		it.effect("layerTestOnDisk writes the record the live install would, and place leaves it behind", () => {
			const handle = MemoryFileSystem.makeSync({});
			const recorder = downloads();
			return Effect.gen(function* () {
				const entry = "/cache/node/22.11.0/x64";
				assert.deepStrictEqual(JSON.parse(handle.volume.text(`${entry}/${RECORD}`) ?? ""), {
					package: `sha256.${digest}`,
				});
				const installer = yield* ToolInstaller;
				yield* installer.place(entry, "/placed");
				assert.isTrue(handle.volume.text("/placed/bin/node") !== undefined);
				assert.isUndefined(handle.volume.text(`/placed/${RECORD}`));
				// An install under another digest records it on disk too.
				yield* installer.provisionArchive({
					tool: "node",
					version: "22.11.0",
					url: "https://example.test/node.tgz",
					format: "tar",
					subdirectory: "w/bin",
					binary: "node",
					sha256: other,
				});
				assert.deepStrictEqual(JSON.parse(handle.volume.text(`${entry}/${RECORD}`) ?? ""), {
					package: `sha256.${other}`,
				});
				assert.isTrue(Option.isSome(yield* installer.find("node", "22.11.0")));
			}).pipe(
				Effect.provide(
					ToolInstaller.layerTestOnDisk(
						{ download: recorder.download },
						{
							root: "/cache",
							arch: "x64",
							cached: [{ tool: "node", version: "22.11.0", files: { "bin/node": "node" }, sha256: digest }],
						},
					),
				),
				Effect.provide(handle.layer),
			);
		});

		it.effect("a plain override that leaves verified out still compiles, and answers false", () =>
			Effect.gen(function* () {
				const installer = ToolInstaller.makeTest({
					provisionFile: (options) =>
						Effect.succeed({ directory: "/d", binDir: "/d", binary: `/d/${options.binary}`, hit: false }),
				});
				assert.isFalse((yield* installer.provisionFile({ ...BIOME, sha256: digest })).verified);
			}),
		);
	});
});
