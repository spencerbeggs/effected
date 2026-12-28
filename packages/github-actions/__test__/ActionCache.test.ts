import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Cause, Duration, Effect, Exit, Fiber, FileSystem, Layer, Option, Path, Redacted, flow } from "effect";
import { FetchHttpClient } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import type { ActionCacheSaveOptions, FileBlobTransfer } from "../src/index.js";
import { ActionCache, ActionCacheError, BlobTransferError, CacheKey } from "../src/index.js";
import { fileTransfer } from "./helpers/fileTransfer.js";
import { withoutZstd } from "./helpers/zstdProbe.js";
import { json, resultsEnv, settle, twirpFetch } from "./results.js";

/** The real spawner, recording each spawn's argv — and, when a `--files-from` flag is present, the named manifest's content AT SPAWN TIME, before the scratch directory is removed. */
const spyingSpawner = () => {
	const spawns: Array<{
		readonly command: string;
		readonly args: ReadonlyArray<string>;
		readonly forceKillAfter: unknown;
		readonly manifest?: string;
	}> = [];
	const layer = Layer.effect(
		ChildProcessSpawner.ChildProcessSpawner,
		Effect.gen(function* () {
			const real = yield* ChildProcessSpawner.ChildProcessSpawner;
			return {
				...real,
				spawn: (...spawnArgs: Parameters<typeof real.spawn>) => {
					const [command] = spawnArgs;
					if ("args" in command) {
						const args = command.args.map((word) => (typeof word === "string" ? word : Redacted.value(word)));
						const flag = args.indexOf("--files-from");
						const manifestPath = flag === -1 ? undefined : join(command.options.cwd ?? "", args[flag + 1] ?? "");
						spawns.push({
							command: command.command,
							args,
							forceKillAfter: command.options.forceKillAfter,
							...(manifestPath === undefined ? {} : { manifest: readFileSync(manifestPath, "utf8") }),
						});
					}
					return real.spawn(...spawnArgs);
				},
			};
		}),
	).pipe(Layer.provide(NodeServices.layer));
	return { spawns, layer };
};

/** Real, because an entry name climbs out of the workspace by its real parents and macOS links `/var`. */
const TMP = realpathSync(tmpdir());

/** The real filesystem and the real `tar`, over a stubbed backend and transport, on a runner with no `zstd`. */
const live = (
	fetch: typeof globalThis.fetch,
	transfer: FileBlobTransfer,
	env: Readonly<Record<string, string>> = {},
	spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner> = NodeServices.layer,
) =>
	ActionCache.layerWith(transfer).pipe(
		Layer.provide(withoutZstd(spawner)),
		Layer.provide(
			Layer.mergeAll(
				resultsEnv({ GITHUB_WORKSPACE: TMP, ...env }),
				NodeServices.layer,
				FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
			),
		),
	);

const scratch = () => mkdtempSync(join(TMP, "effected-cache-test-"));

const withScratch = <A, E>(use: (root: string) => Effect.Effect<A, E>) => {
	const root = scratch();
	return use(root).pipe(Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))));
};

/** The digest `actions/cache` computes for the same path set on a runner with no `zstd`. */
const versionOf = (paths: ReadonlyArray<string>): string =>
	createHash("sha256")
		.update([...paths, "gzip", "1.0"].join("|"))
		.digest("hex");

describe("ActionCache", () => {
	it.effect("round-trips real files through a real archive", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "payload.txt");
				writeFileSync(file, "cached contents");
				const url = "https://blob.example/archive?sig=abc";
				const { blobs, transfer } = fileTransfer();
				const { fetch } = twirpFetch({
					CreateCacheEntry: () => json({ ok: true, signedUploadUrl: url }),
					FinalizeCacheEntryUpload: () => json({ ok: true }),
					// The save looks the key up before it packs, and misses.
					GetCacheEntryDownloadURL: (_body, index) =>
						json(index === 0 ? { ok: false } : { ok: true, signedDownloadUrl: url, matched_key: "the-key" }),
				});

				const { matched, saved } = yield* Effect.gen(function* () {
					const cache = yield* ActionCache;
					const saved = yield* cache.save([file], "the-key");
					return { saved, matched: yield* cache.restore([file], "the-key") };
				}).pipe(Effect.provide(live(fetch, transfer)));

				// This call wrote the entry, and says so.
				assert.strictEqual(saved, "written");
				assert.isTrue(Option.isSome(matched));
				assert.deepStrictEqual(
					Option.map(matched, (hit) => ({ key: Option.getOrNull(hit.matchedKey), exact: hit.exact })),
					Option.some({ key: "the-key", exact: true }),
				);
				assert.strictEqual(blobs.size, 1);
				// gzip's magic: what was uploaded is an archive, not a description of one.
				assert.deepStrictEqual([...(blobs.get(url) ?? []).slice(0, 2)], [0x1f, 0x8b]);
				assert.strictEqual(readFileSync(file, "utf8"), "cached contents");
			}),
		),
	);

	it.effect("restores a file the save archived and the caller then deleted", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "gone.txt");
				writeFileSync(file, "recovered");
				const url = "https://blob.example/a";
				const { transfer } = fileTransfer();
				const { fetch } = twirpFetch({
					CreateCacheEntry: () => json({ ok: true, signedUploadUrl: url }),
					FinalizeCacheEntryUpload: () => json({ ok: true }),
					GetCacheEntryDownloadURL: () => json({ ok: true, signedDownloadUrl: url }),
				});
				yield* Effect.flatMap(ActionCache, (cache) => cache.save([file], "k")).pipe(
					Effect.provide(live(fetch, transfer)),
				);
				rmSync(file);
				yield* Effect.flatMap(ActionCache, (cache) => cache.restore([file], "k")).pipe(
					Effect.provide(live(fetch, transfer)),
				);
				// The whole claim of a cache, and the one an in-memory double cannot make.
				assert.strictEqual(readFileSync(file, "utf8"), "recovered");
			}),
		),
	);

	it.effect("records the key's length on the span, never the key", () =>
		Effect.gen(function* () {
			const { transfer } = fileTransfer();
			const { fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
			const key = "pnpm-store-Linux-0123456789abcdef";
			const { spans } = yield* SpanCapture.run(Effect.flatMap(ActionCache, (cache) => cache.restore(["a"], key))).pipe(
				Effect.provide(live(fetch, transfer)),
			);
			const span = spans.find((s) => s.name === "effected.github_actions.ActionCache.restore");
			assert.isDefined(span);
			assert.strictEqual(span?.attributes.get("effected.github_actions.cache_key_length"), key.length);
			assert.notInclude(JSON.stringify([...(span?.attributes ?? [])]), "0123456789abcdef");
		}),
	);

	it.effect("derives the entry version from the paths, in the order given", () =>
		Effect.gen(function* () {
			const { transfer } = fileTransfer();
			const { calls, fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
			yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["b", "a"], "k")).pipe(
				Effect.provide(live(fetch, transfer)),
			);
			// Sorting the paths would be the obvious tidy-up and would compute a
			// version no other cache step in the workflow agrees with — the entry a
			// sibling `actions/cache` step wrote would simply never be found.
			assert.strictEqual(calls[0]?.body.version, versionOf(["b", "a"]));
			assert.notStrictEqual(versionOf(["b", "a"]), versionOf(["a", "b"]));
		}),
	);

	it.effect("sends a CacheKey's own restore-key ladder", () =>
		Effect.gen(function* () {
			const key = CacheKey.of("Linux", "pnpm-store", "abc123");
			const { transfer } = fileTransfer();
			const { calls, fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
			yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], key)).pipe(
				Effect.provide(live(fetch, transfer)),
			);
			assert.strictEqual(calls[0]?.body.key, "Linux-pnpm-store-abc123");
			// Deriving the ladder at the call site is what every consumer re-invents
			// and gets subtly wrong; passing the key passes the ladder with it.
			assert.deepStrictEqual(calls[0]?.body.restore_keys, [...key.restoreKeys]);
		}),
	);

	it.effect("hands a policy-carrying key's EXACT ladder through, not the derived prefixes", () =>
		Effect.gen(function* () {
			// The whole point of the ladder policy: the typed-key path must carry
			// it, or every consumer with a policy is back to hand-building the
			// restore-key list and bypassing CacheKey. The expected rungs are
			// LITERAL: an implementation that ignores the policy sends four
			// derived prefixes here, and asserting against `key.restoreKeys`
			// would agree with that mutant on both sides.
			const key = CacheKey.of("Linux", "X64", "v1hash", "main", "lockhash").withRestoreDepths([4, 3]);
			const { transfer } = fileTransfer();
			const { calls, fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
			yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], key)).pipe(
				Effect.provide(live(fetch, transfer)),
			);
			assert.strictEqual(calls[0]?.body.key, "Linux-X64-v1hash-main-lockhash");
			assert.deepStrictEqual(calls[0]?.body.restore_keys, ["Linux-X64-v1hash-main-", "Linux-X64-v1hash-"]);
		}),
	);

	it.effect("sends ZERO restore keys for an exact-match-only key", () =>
		Effect.gen(function* () {
			// The cache-bust mode: a stale partial hit is worse than a cold start,
			// so the body must carry an EMPTY restore_keys — an implementation
			// that reads the empty policy as "no policy" sends the two derived
			// prefixes here instead.
			const key = CacheKey.of("Linux", "pnpm-store", "abc123").withoutRestoreKeys();
			const { transfer } = fileTransfer();
			const { calls, fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
			yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], key)).pipe(
				Effect.provide(live(fetch, transfer)),
			);
			assert.strictEqual(calls[0]?.body.key, "Linux-pnpm-store-abc123");
			assert.deepStrictEqual(calls[0]?.body.restore_keys, []);
		}),
	);

	it.effect("sends the options' restore keys in place of the key's own ladder, an empty list as none", () =>
		Effect.gen(function* () {
			const key = CacheKey.of("Linux", "pnpm-store", "abc123");
			const { transfer } = fileTransfer();
			const { calls, fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
			yield* Effect.flatMap(ActionCache, (cache) =>
				Effect.all([
					cache.restore(["x"], key, { restoreKeys: ["Linux-"], timeout: "1 minute" }),
					cache.restore(["x"], key, { restoreKeys: [] }),
					cache.restore(["x"], "plain", { restoreKeys: ["pla"] }),
					// A timeout alone keeps the key's own ladder.
					cache.restore(["x"], key, { timeout: "1 minute" }),
				]),
			).pipe(Effect.provide(live(fetch, transfer)));
			assert.deepStrictEqual(
				calls.map((call) => call.body.restore_keys),
				[["Linux-"], [], ["pla"], ["Linux-pnpm-store-", "Linux-"]],
			);
		}),
	);

	it.effect("reports a miss as nothing", () =>
		Effect.gen(function* () {
			const { transfer } = fileTransfer();
			const { fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
			const found = yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k")).pipe(
				Effect.provide(live(fetch, transfer)),
			);
			assert.isTrue(Option.isNone(found));
		}),
	);

	it.effect("answers with the key that actually matched, not the one asked for", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "f.txt");
				writeFileSync(file, "x");
				const url = "https://blob.example/b";
				const { transfer } = fileTransfer();
				const { fetch } = twirpFetch({
					CreateCacheEntry: () => json({ ok: true, signedUploadUrl: url }),
					FinalizeCacheEntryUpload: () => json({ ok: true }),
					GetCacheEntryDownloadURL: () => json({ ok: true, signedDownloadUrl: url, matchedKey: "Linux-pnpm-store-" }),
				});
				yield* Effect.flatMap(ActionCache, (cache) => cache.save([file], "primary")).pipe(
					Effect.provide(live(fetch, transfer)),
				);
				const matched = yield* Effect.flatMap(ActionCache, (cache) =>
					cache.restore([file], "primary", { restoreKeys: ["Linux-"] }),
				).pipe(Effect.provide(live(fetch, transfer)));
				// A hit on a restore key is a PARTIAL hit; a caller that cannot tell it
				// from an exact hit never re-saves and the cache never warms.
				assert.strictEqual(Option.getOrNull(Option.flatMap(matched, (hit) => hit.matchedKey)), "Linux-pnpm-store-");
				assert.isFalse(Option.getOrThrow(matched).exact);
			}),
		),
	);

	it.effect("never reads a hit whose key the service did not name as the primary key", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "f.txt");
				writeFileSync(file, "x");
				const url = "https://blob.example/unnamed";
				const { transfer } = fileTransfer();
				const { fetch } = twirpFetch({
					CreateCacheEntry: () => json({ ok: true, signedUploadUrl: url }),
					FinalizeCacheEntryUpload: () => json({ ok: true }),
					// A hit with no matched key at all.
					GetCacheEntryDownloadURL: () => json({ ok: true, signedDownloadUrl: url }),
				});
				const scope = live(fetch, transfer);
				yield* Effect.flatMap(ActionCache, (cache) => cache.save([file], "primary")).pipe(Effect.provide(scope));
				const matched = yield* Effect.flatMap(ActionCache, (cache) =>
					cache.restore([file], "primary", { restoreKeys: ["prim"] }),
				).pipe(Effect.provide(scope));
				// The service prefix-matches the primary key and every restore key, so an
				// unnamed hit may be any of them. Answering the primary here would make a
				// partial hit read as exact, and a caller saving on non-exact hits would
				// skip the save it owes.
				const hit = Option.getOrThrow(matched);
				assert.isTrue(Option.isNone(hit.matchedKey));
				assert.isFalse(hit.exact);
			}),
		),
	);

	it.effect("compares the matched key with the primary as actions/cache does, ignoring case", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "f.txt");
				writeFileSync(file, "x");
				const url = "https://blob.example/cased";
				const { transfer } = fileTransfer();
				const { fetch } = twirpFetch({
					CreateCacheEntry: () => json({ ok: true, signedUploadUrl: url }),
					FinalizeCacheEntryUpload: () => json({ ok: true }),
					GetCacheEntryDownloadURL: (_body, index) =>
						json(index === 0 ? { ok: false } : { ok: true, signedDownloadUrl: url, matchedKey: "LINUX-key" }),
				});
				const scope = live(fetch, transfer);
				yield* Effect.flatMap(ActionCache, (cache) => cache.save([file], "Linux-key")).pipe(Effect.provide(scope));
				const hit = Option.getOrThrow(
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore([file], "Linux-key")).pipe(Effect.provide(scope)),
				);
				assert.isTrue(hit.exact);
				assert.strictEqual(Option.getOrNull(hit.matchedKey), "LINUX-key");
			}),
		),
	);

	it.effect("refuses to save nothing, without asking the backend", () =>
		Effect.gen(function* () {
			const { transfer } = fileTransfer();
			const { calls, fetch } = twirpFetch({});
			const error = yield* Effect.flip(
				Effect.flatMap(ActionCache, (cache) => cache.save([], "k")).pipe(Effect.provide(live(fetch, transfer))),
			);
			assert.instanceOf(error, ActionCacheError);
			assert.strictEqual(error.reason, "archiveFailed");
			assert.strictEqual(
				error.message,
				'The cache archive could not be built or extracted for "k": no paths were given to cache',
			);
			// Reserving an entry for an archive that will never exist leaves a key
			// that answers "present" and serves nothing.
			assert.lengthOf(calls, 0);
		}),
	);

	it.effect("fails with tar's own complaint when the archive cannot be extracted", () =>
		Effect.gen(function* () {
			// A missing path no longer reaches tar (resolution existence-filters
			// it), so the stderr channel is proved on the extract side: bytes that
			// are not a gzip archive.
			const corrupt: FileBlobTransfer = {
				uploadFile: () => Effect.void,
				downloadToFile: (_url, file) =>
					Effect.tryPromise({
						try: () => writeFile(file, "this is not an archive"),
						catch: (cause) => new BlobTransferError({ reason: "downloadFailed", cause }),
					}),
			};
			const { fetch } = twirpFetch({
				GetCacheEntryDownloadURL: () => json({ ok: true, signedDownloadUrl: "https://blob.example/junk" }),
			});
			const error = yield* Effect.flip(
				Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k")).pipe(Effect.provide(live(fetch, corrupt))),
			);
			assert.strictEqual(error.reason, "archiveFailed");
			// tar's output stays off the message: an archive tar refused carries no detail.
			assert.strictEqual(error.message, 'The cache archive could not be built or extracted for "k"');
			// The exit code says it failed; only stderr says why, and the difference
			// between "not in gzip format" and "tar is not installed" is the whole message.
			assert.isDefined(error.stderr);
		}),
	);

	it.effect("treats a create conflict as a save that already happened", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "f.txt");
				writeFileSync(file, "x");
				const { blobs, transfer } = fileTransfer();
				const { calls, fetch } = twirpFetch({
					GetCacheEntryDownloadURL: () => json({ ok: false }),
					CreateCacheEntry: () => new Response(null, { status: 409 }),
				});
				const saved = yield* Effect.flatMap(ActionCache, (cache) => cache.save([file], "k")).pipe(
					Effect.provide(live(fetch, transfer)),
				);
				// A success, but not this call's archive: a caller logging "saved" here
				// would claim an entry another job wrote.
				assert.strictEqual(saved, "exists");
				assert.strictEqual(blobs.size, 0);
				assert.deepStrictEqual(
					calls.map((call) => call.method),
					["GetCacheEntryDownloadURL", "CreateCacheEntry"],
				);
			}),
		),
	);

	it.effect("fails when the upload is never finalized, even though every byte arrived", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "f.txt");
				writeFileSync(file, "x");
				const { blobs, transfer } = fileTransfer();
				const { fetch } = twirpFetch({
					CreateCacheEntry: () => json({ ok: true, signedUploadUrl: "https://blob.example/c" }),
					FinalizeCacheEntryUpload: () => json({ ok: false }),
				});
				const error = yield* Effect.flip(
					Effect.flatMap(ActionCache, (cache) => cache.save([file], "k")).pipe(Effect.provide(live(fetch, transfer))),
				);
				assert.strictEqual(blobs.size, 1, "the archive did arrive");
				assert.strictEqual(error.reason, "refused");
				assert.include(error.message, "FinalizeCacheEntryUpload");
			}),
		),
	);

	it.effect("distinguishes a transfer failure from a protocol failure", () =>
		withScratch((root) =>
			Effect.gen(function* () {
				const file = join(root, "f.txt");
				writeFileSync(file, "x");
				const failing: FileBlobTransfer = {
					uploadFile: () => Effect.fail(new BlobTransferError({ reason: "uploadFailed" })),
					downloadToFile: () => Effect.fail(new BlobTransferError({ reason: "downloadFailed" })),
				};
				const { fetch } = twirpFetch({
					CreateCacheEntry: () => json({ ok: true, signedUploadUrl: "https://blob.example/d" }),
				});
				const error = yield* Effect.flip(
					Effect.flatMap(ActionCache, (cache) => cache.save([file], "k")).pipe(Effect.provide(live(fetch, failing))),
				);
				assert.strictEqual(error.reason, "transferFailed");
			}),
		),
	);

	it.effect("names the variable that is missing outside a `uses:` step", () =>
		Effect.gen(function* () {
			const { transfer } = fileTransfer();
			const { fetch } = twirpFetch({});
			const error = yield* Effect.flip(
				Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k")).pipe(
					Effect.provide(live(fetch, transfer, { ACTIONS_RESULTS_URL: "" })),
				),
			);
			assert.strictEqual(error.reason, "misconfigured");
			assert.include(error.message, "ACTIONS_RESULTS_URL");
		}),
	);

	describe("glob resolution on save", () => {
		/** A tree with two node_modules at different depths and a bystander file. */
		const tree = (root: string) => {
			const aDep = join(root, "a", "node_modules", "pkg", "dep.txt");
			const bDep = join(root, "b", "node_modules", "dep.txt");
			const bystander = join(root, "src", "keep.ts");
			for (const file of [aDep, bDep, bystander]) {
				mkdirSync(join(file, ".."), { recursive: true });
				writeFileSync(file, `contents of ${file}`);
			}
			return { aDep, bDep, bystander };
		};

		const backend = (url = "https://blob.example/resolved") =>
			twirpFetch({
				CreateCacheEntry: () => json({ ok: true, signedUploadUrl: url }),
				FinalizeCacheEntryUpload: () => json({ ok: true }),
				GetCacheEntryDownloadURL: () => json({ ok: true, signedDownloadUrl: url }),
			});

		it.effect("resolves `**/` patterns to real directories and archives them recursively", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// The real-runner repro: `tar: **/node_modules: Cannot stat` — the
					// pattern must be resolved BEFORE tar, and a matched directory is
					// archived recursively (implicitDescendants stays off, as in
					// actions/toolkit cacheUtils.ts:48-70; tar's own recursion does the
					// descending). Handing the pattern to tar verbatim fails this test
					// with tar's exact production complaint.
					const { aDep, bDep, bystander } = tree(root);
					const { transfer } = fileTransfer();
					const { fetch } = backend();
					const scope = live(fetch, transfer);
					yield* Effect.flatMap(ActionCache, (cache) => cache.save([`${root}/**/node_modules`], "k")).pipe(
						Effect.provide(scope),
					);
					rmSync(join(root, "a"), { recursive: true });
					rmSync(join(root, "b"), { recursive: true });
					rmSync(bystander);
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore([`${root}/**/node_modules`], "k")).pipe(
						Effect.provide(scope),
					);
					assert.strictEqual(readFileSync(aDep, "utf8"), `contents of ${aDep}`);
					assert.strictEqual(readFileSync(bDep, "utf8"), `contents of ${bDep}`);
					// The bystander never matched, so the archive must not resurrect it.
					assert.isFalse(existsSync(bystander));
				}),
			),
		);

		it.effect("hashes the LITERAL pattern list into the version, on save AND restore", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// actions/toolkit hashes the caller's un-resolved list on both
					// sides (getCacheVersion, cacheUtils.ts:136-159; cache.ts:689 and
					// :361) — restore resolves nothing, so hashing the RESOLVED list on
					// save would compute a version restore can never reproduce, and
					// every save would be an entry no restore finds.
					tree(root);
					const literals = [`${root}/**/node_modules`, `${root}/src`];
					const { transfer } = fileTransfer();
					const { calls, fetch } = backend();
					const scope = live(fetch, transfer);
					yield* Effect.flatMap(ActionCache, (cache) => cache.save(literals, "k")).pipe(Effect.provide(scope));
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore(literals, "k")).pipe(Effect.provide(scope));
					const create = calls.find((call) => call.method === "CreateCacheEntry");
					const lookup = calls.find((call) => call.method === "GetCacheEntryDownloadURL");
					assert.strictEqual(create?.body.version, versionOf(literals));
					assert.strictEqual(lookup?.body.version, versionOf(literals));
				}),
			),
		);

		it.effect("drops a pattern that matches nothing and saves the rest", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// Toolkit parity: the globber simply yields nothing for a pattern
					// with no matches — and for a LITERAL path that is not on disk,
					// which goes through the same existence filter
					// (internal-globber.ts:90-100). Neither is an error while anything
					// else matched.
					const file = join(root, "payload.txt");
					writeFileSync(file, "kept");
					const { blobs, transfer } = fileTransfer();
					const { fetch } = backend();
					yield* Effect.flatMap(ActionCache, (cache) =>
						cache.save([file, `${root}/nothing-*`, join(root, "absent-literal")], "k"),
					).pipe(Effect.provide(live(fetch, transfer)));
					assert.strictEqual(blobs.size, 1, "the archive with the surviving path was uploaded");
				}),
			),
		);

		it.effect("fails typed, before the backend, when nothing at all matches", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					const { transfer } = fileTransfer();
					const { calls, fetch } = twirpFetch({});
					const error = yield* Effect.flip(
						Effect.flatMap(ActionCache, (cache) => cache.save([`${root}/nothing-*`], "k")).pipe(
							Effect.provide(live(fetch, transfer)),
						),
					);
					assert.strictEqual(error.reason, "archiveFailed");
					assert.include(error.detail, "matched");
					// The message says why, not only that: the detail is the kit's sentence, never tar's output.
					assert.strictEqual(
						error.message,
						`The cache archive could not be built or extracted for "k": no file or directory matched the cache paths: ${root}/nothing-*`,
					);
					// Reserving an entry for an archive that will never exist leaves a
					// key that answers "present" and serves nothing — same rule as the
					// empty input list, which is the toolkit's hard Path Validation
					// Error (cache.ts:662-666).
					assert.lengthOf(calls, 0);
				}),
			),
		);

		it.effect("roots a relative pattern at GITHUB_WORKSPACE", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// The canonical actions/cache idiom, exactly as a workflow writes it.
					const { aDep } = tree(root);
					const { transfer } = fileTransfer();
					const { fetch } = backend();
					const scope = live(fetch, transfer, { GITHUB_WORKSPACE: root });
					yield* Effect.flatMap(ActionCache, (cache) => cache.save(["**/node_modules"], "k")).pipe(
						Effect.provide(scope),
					);
					rmSync(join(root, "a"), { recursive: true });
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["**/node_modules"], "k")).pipe(
						Effect.provide(scope),
					);
					assert.strictEqual(readFileSync(aDep, "utf8"), `contents of ${aDep}`);
				}),
			),
		);

		it.effect("expands a leading ~ against HOME", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					const file = join(root, "payload.txt");
					writeFileSync(file, "from home");
					const { blobs, transfer } = fileTransfer();
					const { fetch } = backend();
					yield* Effect.flatMap(ActionCache, (cache) => cache.save(["~/payload.txt"], "k")).pipe(
						Effect.provide(live(fetch, transfer, { HOME: root })),
					);
					assert.strictEqual(blobs.size, 1);
				}),
			),
		);

		it.effect("a `!` exclusion filters what the includes matched", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					const { aDep, bDep } = tree(root);
					const { transfer } = fileTransfer();
					const { fetch } = backend();
					const patterns = [`${root}/**/node_modules`, `!${root}/b/**`];
					const scope = live(fetch, transfer);
					yield* Effect.flatMap(ActionCache, (cache) => cache.save(patterns, "k")).pipe(Effect.provide(scope));
					rmSync(join(root, "a"), { recursive: true });
					rmSync(join(root, "b"), { recursive: true });
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore(patterns, "k")).pipe(Effect.provide(scope));
					assert.strictEqual(readFileSync(aDep, "utf8"), `contents of ${aDep}`);
					assert.isFalse(existsSync(bDep));
				}),
			),
		);

		/** The real FileSystem with a live `readDirectory` call counter. */
		const countingFileSystem = () => {
			let reads = 0;
			const layer = Layer.effect(
				FileSystem.FileSystem,
				Effect.gen(function* () {
					const real = yield* FileSystem.FileSystem;
					return {
						...real,
						readDirectory: (...readArgs: Parameters<typeof real.readDirectory>) => {
							reads += 1;
							return real.readDirectory(...readArgs);
						},
					};
				}),
			).pipe(Layer.provide(NodeServices.layer));
			return { layer, reads: () => reads };
		};

		it.effect(
			"a resolution too large for argv reaches tar through a manifest file",
			() =>
				withScratch((root) =>
					Effect.gen(function* () {
						// ~2.7MB of resolved absolute paths: past Linux's ~2MB and
						// macOS's 1MB execve budgets, so handing the list to tar as
						// argv would die as E2BIG before tar even started — the
						// `${workspace}/**` shape at production scale.
						const segment = (label: string) => `${label}-${"x".repeat(180)}`;
						const deep = join(root, segment("d1"), segment("d2"), segment("d3"), segment("d4"));
						mkdirSync(deep, { recursive: true });
						const files: Array<string> = [];
						for (let index = 0; index < 2800; index += 1) {
							const file = join(deep, `file-${String(index).padStart(4, "0")}-${"y".repeat(180)}.txt`);
							writeFileSync(file, `payload ${index}`);
							files.push(file);
						}
						assert.isAbove(
							files.reduce((total, file) => total + file.length + 1, 0),
							2_500_000,
							"the fixture must be big enough that argv would actually overflow",
						);

						const { transfer } = fileTransfer();
						const { fetch } = backend();
						const spy = spyingSpawner();
						const scope = live(fetch, transfer, {}, spy.layer);
						const pattern = `${deep}/*`;
						yield* Effect.flatMap(ActionCache, (cache) => cache.save([pattern], "k")).pipe(Effect.provide(scope));
						rmSync(deep, { recursive: true });
						yield* Effect.flatMap(ActionCache, (cache) => cache.restore([pattern], "k")).pipe(Effect.provide(scope));
						// The real-IO round trip held at manifest scale.
						assert.strictEqual(readFileSync(files[0] ?? "", "utf8"), "payload 0");
						assert.strictEqual(readFileSync(files[2799] ?? "", "utf8"), "payload 2799");

						// The create invocation carried `--files-from <manifest>` and not one
						// resolved path; the manifest listed every match.
						const create = spy.spawns.find((spawn) => spawn.args.includes("--files-from"));
						assert.isDefined(create, "tar was never invoked with a manifest");
						const names = files.map((file) => relative(TMP, file));
						const resolvedSet = new Set([...files, ...names]);
						assert.isFalse(
							create?.args.some((arg) => resolvedSet.has(arg)),
							"resolved paths must not travel as argv",
						);
						const listed = (create?.manifest ?? "").split("\n").filter((line) => line !== "");
						assert.deepStrictEqual([...listed].sort(), [...names].sort());
					}),
				),
			120_000,
		);

		it.effect("stat-and-admits a literal directory without enumerating it", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// A pnpm-store-shaped literal: a directory with real contents
					// that only tar's own recursion should ever descend into.
					const store = join(root, "store");
					mkdirSync(join(store, "v3"), { recursive: true });
					writeFileSync(join(store, "v3", "entry.txt"), "stored");
					const { transfer } = fileTransfer();
					const { fetch } = backend();
					const counting = countingFileSystem();
					const scope = ActionCache.layerWith(transfer).pipe(
						Layer.provide(counting.layer),
						Layer.provide(withoutZstd(NodeServices.layer)),
						Layer.provide(
							Layer.mergeAll(
								resultsEnv({ GITHUB_WORKSPACE: TMP }),
								NodeServices.layer,
								FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
							),
						),
					);
					yield* Effect.flatMap(ActionCache, (cache) => cache.save([store], "k")).pipe(Effect.provide(scope));
					rmSync(store, { recursive: true });
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore([store], "k")).pipe(Effect.provide(scope));
					// The literal contributed the only search root, and no pattern can
					// match below it: admission comes from the stat alone, on save AND
					// restore — a store-sized literal must not cost a full enumeration
					// that can admit nothing. tar's recursion still archived the
					// contents, which is what the round trip above proves.
					assert.strictEqual(readFileSync(join(store, "v3", "entry.txt"), "utf8"), "stored");
					assert.strictEqual(counting.reads(), 0, "a literal-only resolution must not enumerate the directory");
					// The control: a wildcard below the same root MUST enumerate —
					// proof the counter is live rather than the wrapper being blind.
					yield* Effect.flatMap(ActionCache, (cache) => cache.save([`${store}/**`], "k2")).pipe(Effect.provide(scope));
					assert.isAbove(counting.reads(), 0, "the toolkit-parity walk must survive for actual patterns");
				}),
			),
		);

		it.effect("an uncompilable pattern fails typed, naming it", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// The engine refuses a pattern past its 64KB guard — the one way a
					// pattern fails to COMPILE rather than merely failing to match.
					const { transfer } = fileTransfer();
					const { calls, fetch } = twirpFetch({});
					const error = yield* Effect.flip(
						Effect.flatMap(ActionCache, (cache) => cache.save([`${root}/${"a".repeat(70_000)}`], "k")).pipe(
							Effect.provide(live(fetch, transfer)),
						),
					);
					assert.strictEqual(error.reason, "archiveFailed");
					assert.include(error.detail, "not a usable glob pattern");
					assert.lengthOf(calls, 0);
				}),
			),
		);

		it.effect("every tar it spawns carries a bounded kill grace", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// An interrupted save or restore closes the spawn's scope, which sends
					// SIGTERM and, with no forceKillAfter, waits on the child with no
					// limit: one tar that traps the signal turns a caller's deadline into a
					// hang. Both directions must carry the grace.
					const file = join(root, "payload.txt");
					writeFileSync(file, "kept");
					const { transfer } = fileTransfer();
					const { fetch } = backend();
					const spy = spyingSpawner();
					const scope = live(fetch, transfer, {}, spy.layer);
					yield* Effect.flatMap(ActionCache, (cache) => cache.save([file], "k")).pipe(Effect.provide(scope));
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore([file], "k")).pipe(Effect.provide(scope));
					const tars = spy.spawns.filter((spawn) => spawn.command === "tar");
					assert.lengthOf(tars, 2, "one create and one extract");
					for (const spawn of tars) {
						assert.strictEqual(spawn.forceKillAfter, "5 seconds");
					}
				}),
			),
		);

		it.effect("saves an absolute path holding glob characters through literalPath, and only through it", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// A HOME with a `[` in it: the raw path is a character class that
					// matches `ci1`, not `ci[1]`, so nothing matches and the save fails.
					const store = join(root, "ci[1]", "store");
					mkdirSync(store, { recursive: true });
					writeFileSync(join(store, "entry.txt"), "stored");
					const { transfer } = fileTransfer();
					const { fetch } = backend();
					const scope = live(fetch, transfer);
					const raw = yield* Effect.flip(
						Effect.flatMap(ActionCache, (cache) => cache.save([store], "raw")).pipe(Effect.provide(scope)),
					);
					assert.strictEqual(raw.reason, "archiveFailed");
					assert.include(raw.detail, "matched");

					const literal = ActionCache.literalPath(store);
					assert.notStrictEqual(literal, store, "the brackets must be escaped");
					const saved = yield* Effect.flatMap(ActionCache, (cache) => cache.save([literal], "k")).pipe(
						Effect.provide(scope),
					);
					assert.strictEqual(saved, "written");
					rmSync(store, { recursive: true });
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore([literal], "k")).pipe(Effect.provide(scope));
					assert.strictEqual(readFileSync(join(store, "entry.txt"), "utf8"), "stored");
				}),
			),
		);
	});

	describe("literalPath", () => {
		it("turns a backslash into a separator with one argument, and keeps it under the POSIX one", () => {
			assert.strictEqual(ActionCache.literalPath("/a\\b"), "/a/b");
			assert.strictEqual(ActionCache.literalPath("/a\\b", "/"), "/a\\\\b");
			assert.strictEqual(ActionCache.literalPath("C:\\x", "\\"), "C:/x");
		});

		it("takes a drive-relative path without throwing, whatever the separator", () => {
			assert.strictEqual(ActionCache.literalPath("C:x"), "C:x");
			assert.strictEqual(ActionCache.literalPath("C:x", "/"), "C:x");
			assert.strictEqual(ActionCache.literalPath("C:x", "\\"), "C:x");
		});

		// Passing the static itself to `map` and `Array.from` is what a consumer writes, so this also pins that both
		// typecheck: each hands the index to the second parameter.
		it("converts each element as the one-argument call does when passed to map", () => {
			const paths = ["/a\\b", "C:\\x", "/home/ci[1]/store"];
			const expected = ["/a/b", "C:/x", "/home/ci\\[1\\]/store"];
			assert.deepStrictEqual(paths.map(ActionCache.literalPath), expected);
			assert.deepStrictEqual(Array.from(paths, ActionCache.literalPath), expected);
			assert.deepStrictEqual(
				paths.map((path) => ActionCache.literalPath(path)),
				expected,
			);
		});

		// A generic such as `flow` reads the LAST overload, so this typechecks only while that is the one-argument one.
		it("composes as a one-argument function", () => {
			const length: (path: string) => number = flow(ActionCache.literalPath, (literal) => literal.length);
			assert.strictEqual(length("/a\\b"), 4);
		});

		// `Path.sep` is typed `string`, so this also pins that the documented call typechecks.
		it.effect("takes a Path service's own separator", () =>
			Effect.gen(function* () {
				const literal = Effect.map(Path.Path, (path) => ActionCache.literalPath("/a\\b", path.sep));
				assert.strictEqual(yield* Effect.provide(literal, NodePath.layerPosix), "/a\\\\b");
				assert.strictEqual(yield* Effect.provide(literal, NodePath.layerWin32), "/a/b");
			}),
		);

		// The version hashes the pattern text, so a change in it would orphan every entry already saved.
		it.effect("files a path with no backslash under the same version, with or without a separator", () =>
			Effect.gen(function* () {
				const path = "/home/ci[1]/.pnpm-store";
				const spellings = [
					ActionCache.literalPath(path),
					ActionCache.literalPath(path, "/"),
					ActionCache.literalPath(path, "\\"),
				];
				const { transfer } = fileTransfer();
				const { calls, fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
				for (const literal of spellings) {
					assert.strictEqual(literal, "/home/ci\\[1\\]/.pnpm-store");
					yield* Effect.flatMap(ActionCache, (cache) => cache.restore([literal], "k")).pipe(
						Effect.provide(live(fetch, transfer)),
					);
				}
				assert.deepStrictEqual(
					calls.map((call) => call.body.version),
					spellings.map(() => "e10024912a8605cceb8934034325da8dfa7ae11118330ed1bd614a89ac661e2b"),
				);
			}),
		);
	});

	describe("the lookup before packing", () => {
		const url = "https://blob.example/lookup";
		const uploads = {
			CreateCacheEntry: () => json({ ok: true, signedUploadUrl: url }),
			FinalizeCacheEntryUpload: () => json({ ok: true }),
		};
		const hit = (matchedKey?: string) =>
			json({ ok: true, signedDownloadUrl: url, ...(matchedKey === undefined ? {} : { matchedKey }) });

		/** Save one file under `key` over `handlers`: the answer, the RPCs in order, and every `tar` that ran. */
		const saveOver = (
			handlers: Parameters<typeof twirpFetch>[0],
			key: string | CacheKey,
			env: Readonly<Record<string, string>> = {},
			options?: ActionCacheSaveOptions,
		) =>
			withScratch((root) =>
				Effect.gen(function* () {
					const file = join(root, "payload.txt");
					writeFileSync(file, "packed");
					const { transfer } = fileTransfer();
					const { calls, fetch } = twirpFetch(handlers);
					const spy = spyingSpawner();
					const exit = yield* Effect.exit(
						Effect.flatMap(ActionCache, (cache) => cache.save([file], key, options)).pipe(
							Effect.provide(live(fetch, transfer, env, spy.layer)),
						),
					);
					return { exit, file, calls, methods: calls.map((call) => call.method), packs: spy.spawns.length };
				}),
			);

		it.effect("never packs for a key that is taken, and packs for one that is free", () =>
			Effect.gen(function* () {
				const handlers = {
					...uploads,
					GetCacheEntryDownloadURL: (body: Record<string, unknown>) =>
						body.key === "taken" ? hit("taken") : json({ ok: false }),
				};
				const taken = yield* saveOver(handlers, "taken");
				assert.deepStrictEqual(taken.exit, Exit.succeed("exists"));
				assert.strictEqual(taken.packs, 0, "a taken key must not cost an archive");
				assert.deepStrictEqual(taken.methods, ["GetCacheEntryDownloadURL"]);
				// Looked up under the version the entry is saved and restored under.
				assert.strictEqual(taken.calls[0]?.body.version, versionOf([taken.file]));

				// The control: the same recorder sees the archive of a free key.
				const free = yield* saveOver(handlers, "free");
				assert.deepStrictEqual(free.exit, Exit.succeed("written"));
				assert.strictEqual(free.packs, 1);
				assert.deepStrictEqual(free.methods, [
					"GetCacheEntryDownloadURL",
					"CreateCacheEntry",
					"FinalizeCacheEntryUpload",
				]);
			}),
		);

		it.effect("packs when the lookup found another key, or one the service did not name", () =>
			Effect.gen(function* () {
				const key = CacheKey.of("Linux", "pnpm-store", "abc123");
				const partial = yield* saveOver(
					{ ...uploads, GetCacheEntryDownloadURL: () => hit("Linux-pnpm-store-older") },
					key,
				);
				assert.deepStrictEqual(partial.exit, Exit.succeed("written"));
				assert.strictEqual(partial.packs, 1);
				// The key's own ladder goes with it: a ref whose own older entry outranks the default
				// branch's exact one would restore the older entry, so it still owes the save.
				assert.strictEqual(partial.methods[0], "GetCacheEntryDownloadURL");
				assert.deepStrictEqual(partial.calls[0]?.body.restore_keys, [...key.restoreKeys]);

				const unnamed = yield* saveOver({ ...uploads, GetCacheEntryDownloadURL: () => hit() }, "k");
				assert.deepStrictEqual(unnamed.exit, Exit.succeed("written"));
				assert.strictEqual(unnamed.packs, 1);
			}),
		);

		it.effect("sends the options' restore keys in place of the key's own ladder, as restore does", () =>
			Effect.gen(function* () {
				const key = CacheKey.of("Linux", "pnpm-store", "abc123");
				const handlers = { ...uploads, GetCacheEntryDownloadURL: () => json({ ok: false }) };
				const sent = (from: string | CacheKey, options?: ActionCacheSaveOptions) =>
					Effect.map(saveOver(handlers, from, {}, options), ({ calls }) => calls[0]?.body.restore_keys);
				assert.deepStrictEqual(yield* sent("plain"), []);
				assert.deepStrictEqual(yield* sent("plain", { restoreKeys: ["pla"] }), ["pla"]);
				assert.deepStrictEqual(yield* sent(key, { restoreKeys: ["Linux-"] }), ["Linux-"]);
				assert.deepStrictEqual(yield* sent(key, { restoreKeys: [] }), []);
				// A timeout alone keeps the key's own ladder.
				assert.deepStrictEqual(yield* sent(key, { timeout: "1 minute" }), ["Linux-pnpm-store-", "Linux-"]);
			}),
		);

		it.effect("packs when the lookup is refused, asking only once", () =>
			Effect.gen(function* () {
				// 503 is retryable everywhere else; here a retry would sleep on the virtual clock and hang.
				for (const status of [503, 403]) {
					const saved = yield* saveOver(
						{ ...uploads, GetCacheEntryDownloadURL: () => new Response(null, { status }) },
						"k",
					);
					assert.deepStrictEqual(saved.exit, Exit.succeed("written"));
					assert.strictEqual(saved.packs, 1);
					assert.deepStrictEqual(saved.methods, [
						"GetCacheEntryDownloadURL",
						"CreateCacheEntry",
						"FinalizeCacheEntryUpload",
					]);
				}
			}),
		);

		it.effect("packs when the lookup never answers, after one request bound", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					const file = join(root, "payload.txt");
					writeFileSync(file, "packed");
					const { transfer } = fileTransfer();
					const { calls, fetch } = twirpFetch(uploads);
					let lookups = 0;
					const silentLookup: typeof globalThis.fetch = (input, init) =>
						String(input).endsWith("/GetCacheEntryDownloadURL")
							? new Promise<Response>((_resolve, reject) => {
									lookups += 1;
									init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
								})
							: fetch(input, init);
					const fiber = yield* Effect.forkChild(
						Effect.flatMap(ActionCache, (cache) => cache.save([file], "k")).pipe(
							Effect.provide(live(silentLookup, transfer)),
						),
					);
					for (let poll = 0; poll < 2_000 && lookups === 0; poll += 1) {
						yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 5)));
					}
					assert.strictEqual(lookups, 1, "the lookup never went out");
					yield* TestClock.adjust("30 seconds");
					assert.strictEqual(yield* Fiber.join(fiber), "written");
					assert.strictEqual(lookups, 1);
					assert.deepStrictEqual(
						calls.map((call) => call.method),
						["CreateCacheEntry", "FinalizeCacheEntryUpload"],
					);
				}),
			),
		);

		it.effect("answers exists at the reservation when the winner had not finished at the lookup", () =>
			Effect.gen(function* () {
				const raced = yield* saveOver(
					{
						GetCacheEntryDownloadURL: () => json({ ok: false }),
						CreateCacheEntry: () => new Response(null, { status: 409 }),
					},
					"k",
				);
				assert.deepStrictEqual(raced.exit, Exit.succeed("exists"));
				assert.strictEqual(raced.packs, 1, "the lookup cannot see an unfinished entry");
				assert.deepStrictEqual(raced.methods, ["GetCacheEntryDownloadURL", "CreateCacheEntry"]);
			}),
		);

		it.effect("fails misconfigured before it packs", () =>
			Effect.gen(function* () {
				const outside = yield* saveOver(uploads, "k", { ACTIONS_RESULTS_URL: "" });
				const error = Exit.isFailure(outside.exit)
					? Option.getOrUndefined(Cause.findErrorOption(outside.exit.cause))
					: undefined;
				assert.strictEqual(error?.reason, "misconfigured");
				assert.strictEqual(outside.packs, 0);
			}),
		);
	});

	describe("time bounds", () => {
		/**
		 * A backend that accepts every request and never answers, as a socket that
		 * was accepted and then went quiet does. It honours the abort signal, so an
		 * interrupted attempt really ends.
		 */
		const silent = () => {
			let requests = 0;
			const fetch: typeof globalThis.fetch = (_input, init) =>
				new Promise<Response>((_resolve, reject) => {
					requests += 1;
					init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
				});
			return { fetch, requests: () => requests };
		};

		it.effect("bounds each RPC attempt, retries it, and fails unreachable naming the bound", () =>
			Effect.gen(function* () {
				const { fetch, requests } = silent();
				const { transfer } = fileTransfer();
				const exit = yield* settle(
					Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k")).pipe(Effect.provide(live(fetch, transfer))),
					TestClock.adjust("1 minute"),
				);
				assert.isTrue(Exit.isFailure(exit));
				const error = Exit.isFailure(exit) ? Cause.findErrorOption(exit.cause) : Option.none();
				assert.isTrue(Option.isSome(error));
				const failure = Option.getOrThrow(error);
				assert.strictEqual(failure.reason, "unreachable");
				assert.include(failure.detail, "GetCacheEntryDownloadURL did not answer within 30s");
				// The first attempt and four retries, each cut off rather than left hanging.
				assert.strictEqual(requests(), 5);
			}),
		);

		it.effect("takes a per-call request bound", () =>
			Effect.gen(function* () {
				const { fetch } = silent();
				const { transfer } = fileTransfer();
				const exit = yield* settle(
					Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k", { requestTimeout: "2 seconds" })).pipe(
						Effect.provide(live(fetch, transfer)),
					),
					TestClock.adjust("1 minute"),
				);
				const failure = Exit.isFailure(exit) ? Option.getOrThrow(Cause.findErrorOption(exit.cause)) : undefined;
				assert.include(failure?.detail, "within 2s");
			}),
		);

		it.effect("fails timedOut when the whole call runs past its deadline", () =>
			Effect.gen(function* () {
				const { fetch } = silent();
				const { transfer } = fileTransfer();
				const exit = yield* settle(
					Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k", { timeout: "45 seconds" })).pipe(
						Effect.provide(live(fetch, transfer)),
					),
					TestClock.adjust("1 minute"),
				);
				const failure = Exit.isFailure(exit) ? Option.getOrThrow(Cause.findErrorOption(exit.cause)) : undefined;
				// 45 s lands inside the retry ladder, well before the RPC gives up.
				assert.strictEqual(failure?.reason, "timedOut");
				assert.strictEqual(failure?.key, "k");
				assert.include(failure?.message, "45s");
			}),
		);

		it.effect("bounds save the same way", () =>
			withScratch((root) =>
				Effect.gen(function* () {
					// save reads the real disk before it reaches the backend, so the
					// virtual clock moves only once its lookup is in flight.
					const file = join(root, "payload.txt");
					writeFileSync(file, "kept");
					const { fetch, requests } = silent();
					const { transfer } = fileTransfer();
					const fiber = yield* Effect.forkChild(
						Effect.flatMap(ActionCache, (cache) => cache.save([file], "k", { timeout: "45 seconds" })).pipe(
							Effect.provide(live(fetch, transfer)),
						),
					);
					for (let poll = 0; poll < 2_000 && requests() === 0; poll += 1) {
						yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 5)));
					}
					assert.strictEqual(requests(), 1, "the lookup never went out");
					for (let step = 0; step < 4; step += 1) {
						yield* TestClock.adjust("15 seconds");
					}
					const exit = yield* Fiber.await(fiber);
					const failure = Exit.isFailure(exit) ? Option.getOrThrow(Cause.findErrorOption(exit.cause)) : undefined;
					assert.strictEqual(failure?.reason, "timedOut");
				}),
			),
		);

		it.effect("refuses NaN, zero and negative bounds as wiring mistakes", () =>
			Effect.gen(function* () {
				const { transfer } = fileTransfer();
				const { fetch } = twirpFetch({ GetCacheEntryDownloadURL: () => json({ ok: false }) });
				for (const options of [
					{ requestTimeout: Number.NaN },
					{ stallTimeout: 0 },
					{ timeout: "-1 seconds" },
				] as const) {
					const exit = yield* Effect.exit(
						Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k", options)).pipe(
							Effect.provide(live(fetch, transfer)),
						),
					);
					assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause), JSON.stringify(options));
				}
				// The control: a valid bound is no defect.
				const ok = yield* Effect.flatMap(ActionCache, (cache) =>
					cache.restore(["x"], "k", { requestTimeout: "5 seconds", timeout: Duration.infinity }),
				).pipe(Effect.provide(live(fetch, transfer)));
				assert.isTrue(Option.isNone(ok));
			}),
		);
	});

	describe("test double", () => {
		it.effect("a stubbed member answers the shapes the live service does", () =>
			Effect.gen(function* () {
				const cache = yield* ActionCache;
				assert.strictEqual(yield* cache.save(["x"], "k"), "exists");
				const hit = Option.getOrThrow(yield* cache.restore(["x"], "k"));
				assert.isTrue(Option.isNone(hit.matchedKey));
				assert.isFalse(hit.exact);
			}).pipe(
				Effect.provide(
					ActionCache.layerTest({
						save: () => Effect.succeed("exists"),
						restore: () => Effect.succeedSome({ matchedKey: Option.none(), exact: false }),
					}),
				),
			),
		);

		it.effect("an unstubbed restore answers a miss, the cold cache the live service answers most", () =>
			Effect.gen(function* () {
				const hit = yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["x"], "k"));
				assert.isTrue(Option.isNone(hit));
			}).pipe(Effect.provide(ActionCache.layerTest())),
		);

		it.effect("an unstubbed save dies rather than reporting a write", () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(Effect.flatMap(ActionCache, (cache) => cache.save(["x"], "k")));
				assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
			}).pipe(Effect.provide(ActionCache.layerTest())),
		);
	});
});
