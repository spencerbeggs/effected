// The synchronous escape hatch takes CONSUMER-SUPPLIED operations. These tests
// drive it over `@effected/memfs`' node-shaped sync port (`handle.sync`), which
// throws node's exact errno on a miss — so nothing below exists on disk, and a
// `src/` that still reached for `node:fs` could not pass. A win32-flavored
// `node:path.win32` drives the same port in its `pathStyle: "win32"` form,
// proving the path implementation is respected end to end.
//
// The documented one-liner `node:fs` wiring is pinned ONCE, against this real
// repository, by `integration/node-sync.int.test.ts` (its `handWired` oracle).
//
// `findWorkspaceRootSync` / `getWorkspacePackagesSync` are plain synchronous
// functions, not Effects, so plain `it()` is correct where no Effect runs.

import nodePath from "node:path";
import { afterEach, assert, describe, it, vi } from "@effect/vitest";
import type { MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { PackageJsonSyntaxError } from "@effected/package-json";
import { YamlParseError } from "@effected/yaml";
import { Effect, Layer } from "effect";
import type { SyncFileSystem, WorkspacePackage, WorkspacesSyncOptions } from "../src/index.js";
import {
	WorkspaceDiscovery,
	WorkspaceDiscoveryError,
	WorkspacePatternError,
	WorkspaceRoot,
	WorkspaceRootMatch,
	findWorkspaceRootSync,
	getWorkspacePackagesSync,
	locateWorkspaceRootSync,
} from "../src/index.js";

/** Sync ops over a fresh memfs volume holding exactly `seed`. */
const memOps = (seed: Readonly<Record<string, string>>): WorkspacesSyncOptions => ({
	fileSystem: MemoryFileSystem.makeSync(seed).sync,
	path: nodePath.posix,
});

// ── markers and the matched file ─────────────────────────────────────────

describe("locateWorkspaceRootSync — markers and the matched file", () => {
	const ops = memOps({
		"/repo/pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n",
		"/repo/package.json": JSON.stringify({ name: "root", private: true }),
		"/repo/packages/legacy/package.json": JSON.stringify({ name: "legacy", workspaces: ["sub/*"] }),
		"/yarn/package.json": JSON.stringify({ name: "yarn-root", workspaces: ["packages/*"] }),
	});
	const pnpmOnly = { ...ops, markers: ["pnpm-workspace.yaml"] } as const;

	it("control: by default a member that kept package.json#workspaces reads as the root", () => {
		assert.strictEqual(findWorkspaceRootSync("/repo/packages/legacy", ops), "/repo/packages/legacy");
	});

	it('markers: ["pnpm-workspace.yaml"] passes the member, and reports the matched file', () => {
		assert.deepStrictEqual(
			locateWorkspaceRootSync("/repo/packages/legacy", pnpmOnly),
			WorkspaceRootMatch.make({ root: "/repo", marker: "pnpm-workspace.yaml", path: "/repo/pnpm-workspace.yaml" }),
		);
		assert.strictEqual(findWorkspaceRootSync("/repo/packages/legacy", pnpmOnly), "/repo");
	});

	it("reports a package.json match as that file, and a pnpm-only search finds nothing above it", () => {
		assert.deepStrictEqual(
			locateWorkspaceRootSync("/yarn/packages/a", ops),
			WorkspaceRootMatch.make({ root: "/yarn", marker: "package.json", path: "/yarn/package.json" }),
		);
		assert.isNull(locateWorkspaceRootSync("/yarn/packages/a", pnpmOnly));
	});

	it("an empty marker list throws", () => {
		assert.throws(() => findWorkspaceRootSync("/repo", { ...ops, markers: [] }), /markers must name/);
	});
});

describe("getWorkspacePackagesSync — hostile manifests", () => {
	const ops = memOps({
		"/repo/pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n",
		"/repo/package.json": JSON.stringify({ name: "root", version: "0.0.0", private: true }),
		"/repo/packages/good/package.json": JSON.stringify({ name: "@x/good", version: "1.0.0" }),
		// The hostile manifests. Each is VALID JSON that does not decode to an
		// object, which is the case a `raw === undefined` guard does not cover:
		// `JSON.parse` returns `null` / a number / a string, never `undefined`.
		"/repo/packages/null-manifest/package.json": "null",
		"/repo/packages/number-manifest/package.json": "42",
		"/repo/packages/string-manifest/package.json": '"nope"',
		"/repo/packages/array-manifest/package.json": "[1, 2, 3]",
		// And an outright syntax error, which the `undefined` guard DID cover.
		"/repo/packages/broken-manifest/package.json": "{ not json",
	});

	it("a package.json containing exactly `null` does not crash the enumeration", () => {
		// Regression: `readJson` returned `JSON.parse`'s result typed as
		// `Record | undefined`, but `JSON.parse("null")` is `null`. The
		// `raw === undefined` guard let it through and `raw.name` threw a
		// TypeError — malformed input escaping as a DEFECT out of a function
		// documented as total. A Vitest config calling this would simply crash.
		const packages = getWorkspacePackagesSync("/repo", ops);
		const names = packages.map((pkg) => pkg.name);
		assert.include(names, "@x/good");
	});

	it("every non-object manifest is skipped, not decoded into a member", () => {
		const names = getWorkspacePackagesSync("/repo", ops).map((pkg) => pkg.name);
		// Only the root and the one good member survive; the five hostile
		// directories contribute nothing.
		assert.deepStrictEqual(names.slice().sort(), ["@x/good", "root"]);
	});

	it("the good member is still fully decoded alongside the hostile ones", () => {
		const good = getWorkspacePackagesSync("/repo", ops).find((pkg) => pkg.name === "@x/good");
		assert.isDefined(good);
		assert.strictEqual(good?.version, "1.0.0");
		assert.strictEqual(good?.relativePath, "packages/good");
	});

	it("the as-read manifest record rides along on every member", () => {
		const good = getWorkspacePackagesSync("/repo", ops).find((pkg) => pkg.name === "@x/good");
		assert.deepStrictEqual(good?.manifestRecord, { name: "@x/good", version: "1.0.0" });
	});

	it("finds the root from a nested directory", () => {
		assert.strictEqual(findWorkspaceRootSync("/repo/packages/good", ops), "/repo");
	});
});

describe("findWorkspaceRootSync", () => {
	it("a root whose package.json is `null` still resolves via pnpm-workspace.yaml", () => {
		// A VALID root manifest would only re-test pnpm marker discovery and never
		// create the hostile state this test is named for. Build the state explicitly.
		const ops = memOps({
			"/hostile/package.json": "null",
			"/hostile/pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n",
			"/hostile/packages/a/package.json": JSON.stringify({ name: "@h/a", version: "1.0.0" }),
		});
		assert.strictEqual(findWorkspaceRootSync("/hostile/packages/a", ops), "/hostile");
		// And enumeration over that root still works, skipping the null root manifest.
		assert.deepStrictEqual(
			getWorkspacePackagesSync("/hostile", ops).map((pkg) => pkg.name),
			["@h/a"],
		);
	});
});

// ── the sync hatch and the Effect enumerator must not drift ────────────────
//
// Both entry points drive ONE traversal state machine (`internal/traverse.ts`).
// Before that, each hand-rolled its own worklist, and they had already diverged:
// the sync copy accepted a child BEFORE checking its depth, so it returned a
// package one level beyond the cap that the Effect enumerator rejected on the
// same tree.
//
// A test that exercises only one entry point cannot catch that class of bug, so
// this suite runs BOTH against ONE memfs volume — `handle.layer` for the Effect
// side, `handle.sync` for the sync side — at the depth boundary, and asserts
// they agree.

/** `packages/**` with a package at exactly `depth` levels below `packages/`, as ONE volume. */
const treeOfDepth = (depth: number) => {
	// depth 1 => packages/deep ; depth 2 => packages/n1/deep ; depth 3 => packages/n1/n2/deep
	const segments = Array.from({ length: depth - 1 }, (_, i) => `n${i + 1}/`).join("");
	return MemoryFileSystem.makeSync({
		"/repo/pnpm-workspace.yaml": "packages:\n  - 'packages/**'\n",
		"/repo/package.json": JSON.stringify({ name: "root", version: "0.0.0" }),
		[`/repo/packages/${segments}deep/package.json`]: JSON.stringify({ name: "@d/deep", version: "1.0.0" }),
	});
};

/** The Effect enumerator over a handle's pinned volume, through the public discovery service. */
const listPackagesOver = (handle: MemoryFileSystemHandle, options: { readonly maxDepth?: number } = {}) =>
	Effect.gen(function* () {
		const discovery = yield* WorkspaceDiscovery;
		return yield* discovery.listPackages();
	}).pipe(
		Effect.provide(
			WorkspaceDiscovery.layer({ cwd: "/repo", ...options }).pipe(
				Layer.provide(WorkspaceRoot.layer),
				Layer.provideMerge(handle.layer),
			),
		),
	);

/** The Effect side's package names over the SAME volume the sync side reads. */
const effectNames = (handle: MemoryFileSystemHandle, maxDepth: number) =>
	listPackagesOver(handle, { maxDepth }).pipe(Effect.map((packages) => packages.map((pkg) => pkg.name)));

describe("the sync hatch and the Effect enumerator agree at the depth boundary", () => {
	it.effect("AT the cap, both find the deep package", () =>
		Effect.gen(function* () {
			// The leaf sits exactly `maxDepth` levels below `packages/`.
			const handle = treeOfDepth(2);
			const sync = getWorkspacePackagesSync("/repo", {
				fileSystem: handle.sync,
				path: nodePath.posix,
				maxDepth: 2,
			}).map((pkg) => pkg.name);
			const eff = yield* effectNames(handle, 2);
			assert.include(sync, "@d/deep");
			assert.deepStrictEqual(sync.slice().sort(), eff.slice().sort());
		}),
	);

	it.effect("BEYOND the cap, the sync hatch does NOT return a package the Effect path rejects", () =>
		Effect.gen(function* () {
			// The leaf sits one level past `maxDepth`.
			const handle = treeOfDepth(3);
			const sync = getWorkspacePackagesSync("/repo", {
				fileSystem: handle.sync,
				path: nodePath.posix,
				maxDepth: 2,
			}).map((pkg) => pkg.name);
			// THE DRIFT: the old sync worklist accepted the child and then declined
			// to descend, so `@d/deep` came back here while the Effect enumerator
			// failed with depthExceeded on the identical tree.
			assert.notInclude(sync, "@d/deep");
			// Positive control: the sync side did read the tree.
			assert.include(sync, "root");

			// The Effect path fails typed on the same input. That difference — fail
			// vs truncate — is the ONE deliberate divergence: the sync hatch has no
			// error channel. What must never differ is which packages are in scope.
			const error = yield* Effect.flip(effectNames(handle, 2));
			assert.instanceOf(error, WorkspacePatternError);
			assert.strictEqual(error.kind, "depthExceeded");
		}),
	);

	it("a maxDepth that is not a positive integer is a caller error, not a silent empty result", () => {
		const ops = { fileSystem: treeOfDepth(1).sync, path: nodePath.posix };
		// NaN and 2.5 both slip past a bare `maxDepth < 1`, and a NaN bound then
		// enumerates nothing — indistinguishable from a legitimately empty
		// workspace. Same predicate as the enumerator's `Effect.die`.
		assert.throws(() => getWorkspacePackagesSync("/repo", { ...ops, maxDepth: Number.NaN }), RangeError);
		assert.throws(() => getWorkspacePackagesSync("/repo", { ...ops, maxDepth: 2.5 }), RangeError);
		assert.throws(() => getWorkspacePackagesSync("/repo", { ...ops, maxDepth: 0 }), RangeError);
	});
});

// ── consumer-supplied ops: no ambient Node dependency ───────────────────────
//
// Every suite below runs over a memfs volume. If `src/` still reached for
// `node:fs` anywhere, these suites could not work: nothing below exists on disk.

describe("getWorkspacePackagesSync over pure in-memory ops (no ambient Node fs)", () => {
	const ops = memOps({
		"/repo/pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n",
		"/repo/package.json": JSON.stringify({ name: "root", version: "0.0.0", private: true }),
		"/repo/packages/a/package.json": JSON.stringify({
			name: "@mem/a",
			version: "2.0.0",
			scripts: { build: "tsc" },
		}),
		"/repo/packages/b/package.json": JSON.stringify({ name: "@mem/b", version: "3.0.0" }),
	});

	it("enumerates the virtual workspace", () => {
		const names = getWorkspacePackagesSync("/repo", ops).map((pkg) => pkg.name);
		assert.deepStrictEqual(names, ["root", "@mem/a", "@mem/b"]);
	});

	it("finds the root by ascending the virtual tree", () => {
		assert.strictEqual(findWorkspaceRootSync("/repo/packages/a", ops), "/repo");
	});

	it("carries fields outside the discovery slice through manifestRecord", () => {
		const a = getWorkspacePackagesSync("/repo", ops).find((pkg) => pkg.name === "@mem/a");
		assert.deepStrictEqual(a?.manifestRecord.scripts, { build: "tsc" });
	});
});

// ── stopAt: the nested-checkout layout ───────────────────────────────────
//
// Mirrors `WorkspacesStopAt.test.ts`: a plain single-package repository
// checked out inside a directory that is itself a pnpm workspace root. With no
// ceiling the ascent adopts the OUTER workspace (the control, proving the tree
// resolves at all); with `stopAt: cwd` it must answer `null` instead.

describe("findWorkspaceRootSync — stopAt over a nested checkout", () => {
	const CWD = "/outer/checkout";
	const files: Record<string, string> = {
		"/outer/pnpm-workspace.yaml": "packages:\n  - 'pkgs/*'\n",
		"/outer/package.json": JSON.stringify({ name: "outer-root", version: "0.0.0", private: true }),
		"/outer/pkgs/other/package.json": JSON.stringify({ name: "other", version: "1.0.0" }),
		"/outer/checkout/package.json": JSON.stringify({ name: "checkout", version: "1.0.0" }),
	};
	const ops = memOps(files);

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("control: with no ceiling the ascent adopts the outer workspace", () => {
		assert.strictEqual(findWorkspaceRootSync(CWD, ops), "/outer");
	});

	it("stopAt: cwd refuses the enclosing workspace", () => {
		assert.isNull(findWorkspaceRootSync(CWD, { ...ops, stopAt: CWD }));
	});

	it("the ceiling is inclusive — a ceiling that is itself the root resolves", () => {
		assert.strictEqual(findWorkspaceRootSync(CWD, { ...ops, stopAt: "/outer" }), "/outer");
	});

	it("a checkout that is itself a root still resolves under stopAt: cwd", () => {
		const selfRooted = memOps({ ...files, "/outer/checkout/pnpm-workspace.yaml": "packages: []\n" });
		assert.strictEqual(findWorkspaceRootSync(CWD, { ...selfRooted, stopAt: CWD }), CWD);
	});

	it("an unnormalized ceiling is resolved before comparison, not string-matched raw", () => {
		assert.isNull(findWorkspaceRootSync(CWD, { ...ops, stopAt: "/outer/checkout/./" }));
	});

	it("a relative ceiling resolves against the process cwd at lookup time", () => {
		// Built BEFORE the cwd moves: the ceiling must be resolved when the call
		// runs, not when the options object was assembled.
		const bounded = { ...ops, stopAt: "checkout" };
		vi.spyOn(process, "cwd").mockReturnValue("/outer");
		assert.isNull(findWorkspaceRootSync(CWD, bounded));
		// Discriminating control: the same relative ceiling under a cwd that makes
		// it name a non-ancestor never matches, so the ascent is unbounded again.
		vi.spyOn(process, "cwd").mockReturnValue("/elsewhere");
		assert.strictEqual(findWorkspaceRootSync(CWD, bounded), "/outer");
	});

	it("a ceiling naming no ancestor never matches — the ascent runs to the filesystem root", () => {
		assert.strictEqual(findWorkspaceRootSync(CWD, { ...ops, stopAt: "/unrelated" }), "/outer");
	});
});

// ── exclusions: the gate is at ACCEPTANCE, never at descent ────────────────
//
// The sync hatch mirrors the async enumerator's exclusion handling, so it owes
// the same proof. `!packages/private-*` rejects `packages/private-thing` and
// nothing below it — a `*` does not cross a segment boundary — so a package
// nested under an excluded directory is still a member. Gating `traversal.push`
// on the exclusion instead would drop it silently.

describe("getWorkspacePackagesSync — exclusions", () => {
	const ops = memOps({
		"/repo/pnpm-workspace.yaml": "packages:\n  - 'packages/**'\n  - '!packages/private-*'\n",
		"/repo/package.json": JSON.stringify({ name: "root", version: "0.0.0", private: true }),
		"/repo/packages/alpha/package.json": JSON.stringify({ name: "@mem/alpha", version: "1.0.0" }),
		"/repo/packages/private-thing/package.json": JSON.stringify({ name: "@mem/private", version: "1.0.0" }),
		"/repo/packages/private-thing/nested/package.json": JSON.stringify({ name: "@mem/nested", version: "1.0.0" }),
	});

	it("a leading-bang pattern excludes the package the includes matched", () => {
		const names = getWorkspacePackagesSync("/repo", ops).map((pkg) => pkg.name);
		assert.include(names, "@mem/alpha");
		assert.notInclude(names, "@mem/private");
	});

	it("an excluded directory is still DESCENDED — a package under it stays discovered", () => {
		const names = getWorkspacePackagesSync("/repo", ops).map((pkg) => pkg.name);
		assert.include(names, "@mem/nested");
	});
});

// ── the consumer's path implementation is respected end to end ─────────────
//
// A win32-flavored `SyncPath` (drive-letter roots, backslash output) drives the
// whole enumeration. memfs is a POSIX volume, so the port is built with
// `pathStyle: "win32"`, which maps each win32 path the enumerator hands it onto
// the volume (`C:\repo` → `/C:/repo`). Under the posix implementation these
// inputs cannot even ascend: `path.posix.dirname` of a backslashed path is
// `"."` immediately — pinned below so the suite cannot pass vacuously.

describe("WorkspacesSync with a win32 SyncPath", () => {
	const handle = MemoryFileSystem.makeSync({
		"/C:/repo/pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n",
		"/C:/repo/package.json": JSON.stringify({ name: "root", version: "0.0.0", private: true }),
		"/C:/repo/packages/a/package.json": JSON.stringify({ name: "@win/a", version: "1.0.0" }),
	});
	const ops: WorkspacesSyncOptions = {
		fileSystem: MemoryFileSystem.syncFileSystem(handle.volume, { pathStyle: "win32" }),
		path: nodePath.win32,
	};

	it("finds the root by ascending a drive-letter path", () => {
		assert.strictEqual(findWorkspaceRootSync("C:\\repo\\packages\\a", ops), "C:\\repo");
	});

	it("enumerates the workspace under a drive-letter root", () => {
		const packages = getWorkspacePackagesSync("C:\\repo", ops);
		assert.deepStrictEqual(
			packages.map((pkg) => pkg.name),
			["root", "@win/a"],
		);
		const a = packages.find((pkg) => pkg.name === "@win/a");
		// Absolute paths come from the CONSUMER's implementation (backslashes);
		// the workspace-relative path stays POSIX by the `packages:` contract.
		assert.strictEqual(a?.path, "C:\\repo\\packages\\a");
		assert.strictEqual(a?.relativePath, "packages/a");
	});

	it("the two path implementations genuinely disagree about these inputs", () => {
		// The premise the suite rests on, pinned: under posix the ascent is a
		// no-op fixpoint at ".", so the win32 result above could never have come
		// from the posix implementation.
		assert.strictEqual(nodePath.posix.dirname("C:\\repo\\packages\\a"), ".");
		assert.strictEqual(nodePath.win32.dirname("C:\\repo\\packages\\a"), "C:\\repo\\packages");
		assert.isNull(findWorkspaceRootSync("C:\\repo\\packages\\a", { ...ops, path: nodePath.posix }));
	});
});

// The optional `readDirectoryWithTypes` fast path. It must be a pure syscall
// saving: identical results to the four-operation fallback on every tree,
// including one whose package directories are SYMLINKS — the case where a
// naive implementation trusting `Dirent.isDirectory()` silently drops packages,
// because a dirent describes the link and not its target.
//
// The tree is a memfs volume. Its sync port's `readDirectory(p, { withFileTypes:
// true })` answers literal dirents — a link inside the directory reports
// `isSymbolicLink()`, never its target's kind — and memfs' own node-differential
// suite pins those dirents against `readdirSync(p, { withFileTypes: true })`
// over real symlinks, so node's Dirent semantics are still what this exercises.
describe("SyncFileSystem.readDirectoryWithTypes (optional fast path)", () => {
	const root = "/repo";
	const handle = MemoryFileSystem.makeSync({
		"/repo/package.json": `{ "name": "root", "version": "0.0.0", "private": true }`,
		"/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
		"/repo/packages/a/package.json": `{ "name": "@x/a", "version": "1.0.0" }`,
		"/repo/real/b/package.json": `{ "name": "@x/b", "version": "2.0.0" }`,
		// packages/b is a SYMLINK to a directory holding a real package.
		"/repo/packages/b": MemoryFileSystem.symlink("/repo/real/b"),
	});

	// The fallback: exactly the four-operation port, no fast path.
	const slow: SyncFileSystem = handle.sync;

	const fast: SyncFileSystem = {
		...slow,
		readDirectoryWithTypes: (p) =>
			handle.sync.readDirectory(p, { withFileTypes: true }).map((entry) => ({
				name: entry.name,
				isDirectory: entry.isDirectory(),
				isSymbolicLink: entry.isSymbolicLink(),
			})),
	};

	it("the fast path's dirent for the symlinked package reports the link, not its target", () => {
		// The premise the agreement below rests on: a fast path trusting
		// `isDirectory` alone would drop `packages/b`.
		const b = fast.readDirectoryWithTypes?.("/repo/packages").find((entry) => entry.name === "b");
		assert.deepStrictEqual(b, { name: "b", isDirectory: false, isSymbolicLink: true });
	});

	it("agrees with the fallback, symlinked package directories included", () => {
		const viaSlow = getWorkspacePackagesSync(root, { fileSystem: slow, path: nodePath.posix });
		const viaFast = getWorkspacePackagesSync(root, { fileSystem: fast, path: nodePath.posix });

		// The positive control: the symlinked package must actually be found, or
		// "the two agree" would be satisfied by both finding nothing.
		assert.deepStrictEqual(
			viaSlow.map((pkg) => pkg.name).sort(),
			["@x/a", "@x/b", "root"],
			"fallback must resolve the symlinked package",
		);
		assert.deepStrictEqual(viaFast.map((pkg) => pkg.name).sort(), viaSlow.map((pkg) => pkg.name).sort());
		assert.deepStrictEqual(viaFast, viaSlow);
	});

	it("a throwing fast path skips the directory rather than propagating", () => {
		// No symlink or Dirent semantics needed here, so the tree is a memfs volume
		// and the failure is node's own EACCES errno.
		const handle = MemoryFileSystem.makeSync({
			"/repo/package.json": `{ "name": "root", "version": "0.0.0", "private": true }`,
			"/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
			"/repo/packages/a/package.json": `{ "name": "@x/a", "version": "1.0.0" }`,
		});
		const throwing: SyncFileSystem = {
			...handle.sync,
			readDirectoryWithTypes: (p) => {
				throw MemoryFileSystem.errno("EACCES", "scandir", p);
			},
		};
		// Positive control: without the throwing fast path the member IS found.
		assert.include(
			getWorkspacePackagesSync("/repo", { fileSystem: handle.sync, path: nodePath.posix }).map((pkg) => pkg.name),
			"@x/a",
		);
		// The whole wildcard base is unreadable, so no wildcard member survives —
		// but the root package still resolves and nothing escapes.
		assert.deepStrictEqual(
			getWorkspacePackagesSync("/repo", { fileSystem: throwing, path: nodePath.posix }).map((pkg) => pkg.name),
			["root"],
		);
	});
});

// The port is consumer-supplied, so `@effected/memfs` is a sanctioned backend
// for it — and a backend that answered symlinks LITERALLY would silently drop a
// symlinked package, giving two different package lists for one workspace
// depending on which backend supplied the port. Caught in review of #445; this
// pins the two backends against each other on the tree that discriminates.
describe("SyncFileSystem over a memfs volume", () => {
	const seed = {
		"/repo/package.json": `{ "name": "root", "version": "0.0.0", "private": true }`,
		"/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
		"/repo/packages/a/package.json": `{ "name": "@x/a", "version": "1.0.0" }`,
		"/repo/real/b/package.json": `{ "name": "@x/b", "version": "2.0.0" }`,
		// packages/b is a SYMLINK to a directory holding a real package.
		"/repo/packages/b": MemoryFileSystem.symlink("/repo/real/b"),
	};

	it.effect("enumerates a symlinked package directory, as the node binding does", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(seed);
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);

			const found = getWorkspacePackagesSync("/repo", { fileSystem, path: nodePath.posix })
				.map((pkg) => pkg.name)
				.sort();

			// The positive control: the symlinked package must actually be found,
			// or this would pass on an empty result.
			assert.deepStrictEqual(found, ["@x/a", "@x/b", "root"]);
		}),
	);

	it.effect("resolves the workspace root through a symlinked directory", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(seed);
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(findWorkspaceRootSync("/repo/packages/b", { fileSystem, path: nodePath.posix }), "/repo");
		}),
	);
});

// ── version-less manifests are members; every other skip is REPORTED (#605) ──

describe("getWorkspacePackagesSync — version-less manifests and skip reporting", () => {
	const seed = {
		// The ordinary private-monorepo root: a name, no `version`.
		"/repo/package.json": `{ "name": "root", "private": true }`,
		"/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
		"/repo/packages/bare/package.json": `{ "name": "@x/bare", "private": true }`,
		"/repo/packages/versioned/package.json": `{ "name": "@x/versioned", "version": "1.0.0" }`,
		// The manifests that ARE unusable, one per skip kind the read can produce.
		"/repo/packages/nameless/package.json": `{ "version": "1.0.0" }`,
		"/repo/packages/broken/package.json": `{ not json`,
		"/repo/packages/scalar/package.json": `42`,
		"/repo/packages/bad-version/package.json": `{ "name": "@x/bad-version", "version": 42 }`,
	};

	it.effect("a version-less root AND member are returned, root first, with `version` absent", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(seed);
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);
			const packages = getWorkspacePackagesSync("/repo", { fileSystem, path: nodePath.posix });
			assert.deepStrictEqual(
				packages.map((pkg) => pkg.name),
				["root", "@x/bare", "@x/versioned"],
			);
			assert.isTrue(packages[0].isRootWorkspace);
			// Absent — never a placeholder, never a present `undefined` key.
			assert.isFalse(Object.hasOwn(packages[0], "version"));
			assert.isFalse(Object.hasOwn(packages[1], "version"));
			assert.strictEqual(packages[2].version, "1.0.0");
		}),
	);

	it.effect("every skipped manifest is reported with its path and kind through `onSkip`", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(seed);
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);
			const skipped: Array<{ readonly path: string; readonly kind: string; readonly root: string }> = [];
			getWorkspacePackagesSync("/repo", {
				fileSystem,
				path: nodePath.posix,
				onSkip: (skip) => skipped.push({ path: skip.path, kind: skip.kind, root: skip.root }),
			});
			// One report per unusable manifest, no report for a usable one — and
			// the version-less members above are NOT among them.
			assert.deepStrictEqual(
				skipped.slice().sort((a, b) => a.path.localeCompare(b.path)),
				[
					{ root: "/repo", path: "/repo/packages/bad-version/package.json", kind: "invalidShape" },
					{ root: "/repo", path: "/repo/packages/broken/package.json", kind: "invalidJson" },
					{ root: "/repo", path: "/repo/packages/nameless/package.json", kind: "missingName" },
					{ root: "/repo", path: "/repo/packages/scalar/package.json", kind: "invalidShape" },
				],
			);
		}),
	);

	it.effect("a throwing `readFile` is reported as a `read` skip carrying the thrown cause", () =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle(seed);
			const boom = MemoryFileSystem.errno("EACCES", "open", "/repo/packages/versioned/package.json");
			const { sync: fileSystem } = handle.withFaults({
				sync: {
					readFile: (p) => {
						if (p === "/repo/packages/versioned/package.json") throw boom;
						return undefined; // every other path delegates to the volume
					},
				},
			});
			const skipped: Array<{ readonly path: string; readonly kind: string; readonly cause: unknown }> = [];
			const names = getWorkspacePackagesSync("/repo", {
				fileSystem,
				path: nodePath.posix,
				onSkip: (skip) => skipped.push({ path: skip.path, kind: skip.kind, cause: skip.cause }),
			}).map((pkg) => pkg.name);
			// The unreadable member is gone from the result AND accounted for.
			assert.notInclude(names, "@x/versioned");
			const read = skipped.find((skip) => skip.path === "/repo/packages/versioned/package.json");
			assert.deepStrictEqual(read, { path: "/repo/packages/versioned/package.json", kind: "read", cause: boom });
		}),
	);

	it.effect("a skipped ROOT manifest is reported too, not silently dropped", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				...seed,
				"/repo/package.json": "null",
			});
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);
			const skipped: Array<string> = [];
			const names = getWorkspacePackagesSync("/repo", {
				fileSystem,
				path: nodePath.posix,
				onSkip: (skip) => skipped.push(`${skip.kind}:${skip.path}`),
			}).map((pkg) => pkg.name);
			assert.notInclude(names, "root");
			assert.include(skipped, "invalidShape:/repo/package.json");
		}),
	);

	it.effect("a version that is PRESENT but EMPTY is skipped as invalidShape, never admitted", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				...seed,
				"/repo/packages/empty/package.json": `{ "name": "@x/empty", "version": "" }`,
			});
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);
			const skipped: Array<{ readonly path: string; readonly kind: string }> = [];
			const names = getWorkspacePackagesSync("/repo", {
				fileSystem,
				path: nodePath.posix,
				onSkip: (skip) => skipped.push({ path: skip.path, kind: skip.kind }),
			}).map((pkg) => pkg.name);
			// `""` was never a legitimate pnpm shape: admitted, it resolves
			// `workspace:^` to a bare `"^"`. Absence is tolerated; an empty string
			// is the manifest's shape being wrong, as on the Effect surface.
			assert.notInclude(names, "@x/empty");
			// Positive control: the version-less member IS still admitted.
			assert.include(names, "@x/bare");
			assert.deepStrictEqual(
				skipped.filter((skip) => skip.path === "/repo/packages/empty/package.json"),
				[{ path: "/repo/packages/empty/package.json", kind: "invalidShape" }],
			);
		}),
	);

	it.effect("every skip carries the cause the Effect surface fails with; only missingName has none", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				...seed,
				"/repo/packages/empty/package.json": `{ "name": "@x/empty", "version": "" }`,
			});
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);
			const causes = new Map<string, unknown>();
			getWorkspacePackagesSync("/repo", {
				fileSystem,
				path: nodePath.posix,
				onSkip: (skip) => causes.set(skip.path, skip.cause),
			});
			const messageAt = (path: string): unknown => {
				const cause = causes.get(path);
				return cause instanceof Error ? cause.message : cause;
			};
			// The same sentences `WorkspaceDiscovery` attaches, so a consumer reading
			// a skip and a consumer reading a failure read one vocabulary.
			assert.strictEqual(messageAt("/repo/packages/bad-version/package.json"), "version must be a string, got number");
			assert.strictEqual(messageAt("/repo/packages/empty/package.json"), "version must be a non-empty string");
			assert.strictEqual(messageAt("/repo/packages/scalar/package.json"), "package.json text is not a JSON object");
			// `missingName` is the one kind with nothing to attach — the field is
			// simply absent, and there is no originating throwable.
			assert.strictEqual(causes.get("/repo/packages/nameless/package.json"), undefined);
			// Discriminating control: `invalidJson` carries the PackageJsonSyntaxError
			// wrapping the thrown SyntaxError, whose position rides on its message.
			const broken = causes.get("/repo/packages/broken/package.json");
			assert.instanceOf(broken, PackageJsonSyntaxError);
			assert.strictEqual((broken as PackageJsonSyntaxError).reason, "invalid-json");
			assert.instanceOf((broken as PackageJsonSyntaxError).cause, SyntaxError);
		}),
	);

	it.effect("without `onSkip` the call stays total and returns the same members", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(seed);
			const fileSystem = MemoryFileSystem.syncFileSystem(volume);
			const names = getWorkspacePackagesSync("/repo", { fileSystem, path: nodePath.posix }).map((pkg) => pkg.name);
			assert.deepStrictEqual(names, ["root", "@x/bare", "@x/versioned"]);
		}),
	);
});

// ── the two surfaces agree about a version-less tree (#605) ────────────────

describe("the sync hatch and the Effect enumerator agree about `version`", () => {
	// One seed, read both ways: the Effect enumerator over the handle's pinned
	// `layer`, the sync facade over the same handle's `sync` port.
	// Anything the two disagree about here is a real divergence, not a fixture
	// difference — which is what a separate real-directory fixture could not
	// prove.
	const paritySeed = {
		"/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
		// A version-less root, the ordinary private-monorepo shape.
		"/repo/package.json": `{ "name": "root", "private": true }`,
		"/repo/packages/bare/package.json": `{ "name": "@x/bare", "private": true }`,
		"/repo/packages/versioned/package.json": `{ "name": "@x/versioned", "version": "1.0.0" }`,
	};

	/** `(name, hasOwn version, version)` — the tuple both surfaces must agree on. */
	const tuplesOf = (packages: ReadonlyArray<WorkspacePackage>) =>
		packages.map((pkg) => [pkg.name, Object.hasOwn(pkg, "version"), pkg.version] as const);

	it.effect("identical (name, hasOwn version, version) tuples, and one skip vocabulary", () =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle(paritySeed);
			const asyncPackages = yield* listPackagesOver(handle);
			const syncPackages = getWorkspacePackagesSync("/repo", { fileSystem: handle.sync, path: nodePath.posix });

			// The positive control: both actually found the tree. Comparing two
			// empty arrays would pass under any implementation.
			assert.deepStrictEqual(
				asyncPackages.map((pkg) => pkg.name),
				["root", "@x/bare", "@x/versioned"],
			);
			assert.deepStrictEqual(tuplesOf(syncPackages), tuplesOf(asyncPackages));

			// And the skip vocabulary: a nameless member fails the Effect surface
			// with the kind the sync facade reports it under.
			const nameless = yield* MemoryFileSystem.makeHandle({
				...paritySeed,
				"/repo/packages/nameless/package.json": `{ "version": "1.0.0" }`,
			});
			const failure = yield* Effect.flip(listPackagesOver(nameless));
			const skipped: Array<{ readonly path: string; readonly kind: string }> = [];
			getWorkspacePackagesSync("/repo", {
				fileSystem: nameless.sync,
				path: nodePath.posix,
				onSkip: (skip) => skipped.push({ path: skip.path, kind: skip.kind }),
			});
			assert.instanceOf(failure, WorkspaceDiscoveryError);
			assert.deepStrictEqual(skipped, [{ path: failure.path, kind: failure.kind }]);
		}),
	);
});

// ── a pattern set that compiles member by member but not as one set ─────────

describe("getWorkspacePackagesSync — a pattern set that fails as a whole", () => {
	// Every member has its own `[[:word:]]` portion, so each compiles alone, but
	// a GlobSet's members share ONE compile budget: 1,287 such members fit and
	// the 1,288th exhausts it (`CompileBudgetExceeded`), probed against
	// `GlobSet.compileResult`. The member's index keeps every portion distinct.
	const patternSet = (size: number): string =>
		`packages:\n${Array.from({ length: size }, (_, i) => `  - 'packages/[[:word:]]*${i}'`).join("\n")}\n`;
	const seed = (size: number): Readonly<Record<string, string>> => ({
		"/repo/pnpm-workspace.yaml": patternSet(size),
		"/repo/package.json": JSON.stringify({ name: "root", private: true }),
		// `a0` matches the first member, whatever the set's size.
		"/repo/packages/a0/package.json": JSON.stringify({ name: "@x/a0", version: "1.0.0" }),
	});
	// Compiling a near-budget set takes real CPU.
	const slow = { timeout: 60_000 };

	it("control: the largest set that still compiles enumerates its member", slow, () => {
		const ops = memOps(seed(1287));
		assert.deepStrictEqual(
			getWorkspacePackagesSync("/repo", ops).map((pkg) => pkg.name),
			["root", "@x/a0"],
		);
	});

	it.effect(
		"one member more throws the Effect surface's WorkspacePatternError instead of answering no packages",
		() =>
			Effect.gen(function* () {
				const handle = yield* MemoryFileSystem.makeHandle(seed(1288));
				const skipped: Array<unknown> = [];
				let thrown: unknown;
				try {
					const packages = getWorkspacePackagesSync("/repo", {
						fileSystem: handle.sync,
						path: nodePath.posix,
						onSkip: (skip) => skipped.push(skip),
					});
					assert.fail(`expected a throw, got ${JSON.stringify(packages.map((pkg) => pkg.name))}`);
				} catch (cause) {
					thrown = cause;
				}
				assert.instanceOf(thrown, WorkspacePatternError);
				assert.strictEqual(thrown.root, "/repo");
				assert.strictEqual(thrown.kind, "uncompilable");
				assert.strictEqual(thrown.pattern, "packages/[[:word:]]*1287");
				assert.include(thrown.detail, "CompileBudgetExceeded");
				// The compile fails before any manifest is read, so nothing is a skip.
				assert.deepStrictEqual(skipped, []);

				// Parity: the Effect enumerator fails with the same error on the same tree.
				const failure = yield* Effect.flip(listPackagesOver(handle));
				assert.instanceOf(failure, WorkspacePatternError);
				assert.deepStrictEqual(
					{ root: failure.root, kind: failure.kind, pattern: failure.pattern, detail: failure.detail },
					{ root: thrown.root, kind: thrown.kind, pattern: thrown.pattern, detail: thrown.detail },
				);
			}),
		slow,
	);
});

// ── a pnpm-workspace.yaml that exists but cannot be used ─────────────────────

describe("getWorkspacePackagesSync — an unusable pnpm-workspace.yaml", () => {
	// The root manifest ALSO declares `workspaces`, so a facade that falls back
	// to it on a broken YAML answers a plausible member list from the wrong
	// config — the fail-open this pins shut.
	const seed = (yaml: string | undefined): Readonly<Record<string, string>> => ({
		...(yaml === undefined ? {} : { "/repo/pnpm-workspace.yaml": yaml }),
		"/repo/package.json": JSON.stringify({ name: "root", private: true, workspaces: ["packages/*"] }),
		"/repo/packages/a/package.json": JSON.stringify({ name: "@x/a", version: "1.0.0" }),
	});

	/** The value `getWorkspacePackagesSync` threw, or a failure naming what it returned. */
	const thrownBy = (run: () => ReadonlyArray<WorkspacePackage>): unknown => {
		try {
			const packages = run();
			return assert.fail(`expected a throw, got ${JSON.stringify(packages.map((pkg) => pkg.name))}`);
		} catch (cause) {
			return cause;
		}
	};

	it("control: a MISSING pnpm-workspace.yaml still falls back to package.json#workspaces", () => {
		assert.deepStrictEqual(
			getWorkspacePackagesSync("/repo", memOps(seed(undefined))).map((pkg) => pkg.name),
			["root", "@x/a"],
		);
	});

	it.effect("one that does not parse throws the Effect surface's invalidYaml error", () =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle(seed("packages: [\n"));
			const skipped: Array<unknown> = [];
			const thrown = thrownBy(() =>
				getWorkspacePackagesSync("/repo", {
					fileSystem: handle.sync,
					path: nodePath.posix,
					onSkip: (skip) => skipped.push(skip),
				}),
			);
			assert.instanceOf(thrown, WorkspaceDiscoveryError);
			assert.strictEqual(thrown.root, "/repo");
			assert.strictEqual(thrown.path, "/repo/pnpm-workspace.yaml");
			assert.strictEqual(thrown.kind, "invalidYaml");
			assert.instanceOf(thrown.cause, YamlParseError);
			assert.deepStrictEqual(skipped, []);

			// Parity: the Effect enumerator fails with the same error on the same tree.
			const failure = yield* Effect.flip(listPackagesOver(handle));
			assert.instanceOf(failure, WorkspaceDiscoveryError);
			assert.deepStrictEqual(
				{ root: failure.root, path: failure.path, kind: failure.kind },
				{ root: thrown.root, path: thrown.path, kind: thrown.kind },
			);
		}),
	);

	it.effect("one that exists but cannot be read throws a read error carrying the thrown cause", () =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle(seed("packages:\n  - 'packages/*'\n"));
			const boom = MemoryFileSystem.errno("EACCES", "open", "/repo/pnpm-workspace.yaml");
			const { sync: fileSystem } = handle.withFaults({
				sync: {
					readFile: (p) => {
						if (p === "/repo/pnpm-workspace.yaml") throw boom;
						return undefined; // every other path delegates to the volume
					},
				},
			});
			const thrown = thrownBy(() => getWorkspacePackagesSync("/repo", { fileSystem, path: nodePath.posix }));
			assert.instanceOf(thrown, WorkspaceDiscoveryError);
			assert.strictEqual(thrown.path, "/repo/pnpm-workspace.yaml");
			assert.strictEqual(thrown.kind, "read");
			assert.strictEqual(thrown.cause, boom);
		}),
	);
});

// ── a root package.json that is the pattern source but cannot be used ───────

describe("getWorkspacePackagesSync — an unusable root package.json as the pattern source", () => {
	// No `pnpm-workspace.yaml`, so the root manifest's `workspaces` field is the
	// only pattern source. A member exists on disk, so an empty answer is wrong.
	const seed = (manifest: string | undefined): Readonly<Record<string, string>> => ({
		...(manifest === undefined ? {} : { "/repo/package.json": manifest }),
		"/repo/packages/a/package.json": JSON.stringify({ name: "@x/a", version: "1.0.0" }),
	});

	/** The value `getWorkspacePackagesSync` threw, or a failure naming what it returned. */
	const thrownBy = (run: () => ReadonlyArray<WorkspacePackage>): unknown => {
		try {
			const packages = run();
			return assert.fail(`expected a throw, got ${JSON.stringify(packages.map((pkg) => pkg.name))}`);
		} catch (cause) {
			return cause;
		}
	};

	it("control: a MISSING root package.json is a standalone directory, not a failure", () => {
		assert.deepStrictEqual(getWorkspacePackagesSync("/repo", memOps(seed(undefined))), []);
	});

	it("control: valid JSON that is not an object declares no patterns, and the root is reported as a skip", () => {
		const skipped: Array<string> = [];
		const packages = getWorkspacePackagesSync("/repo", {
			...memOps(seed("null")),
			onSkip: (skip) => skipped.push(`${skip.kind}:${skip.path}`),
		});
		assert.deepStrictEqual(packages, []);
		assert.deepStrictEqual(skipped, ["invalidShape:/repo/package.json"]);
	});

	it.effect("one that does not parse throws the Effect surface's invalidJson error", () =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle(seed(`{ "name": "root", "workspaces": ["packages/*"`));
			const skipped: Array<unknown> = [];
			const thrown = thrownBy(() =>
				getWorkspacePackagesSync("/repo", {
					fileSystem: handle.sync,
					path: nodePath.posix,
					onSkip: (skip) => skipped.push(skip),
				}),
			);
			assert.instanceOf(thrown, WorkspaceDiscoveryError);
			assert.strictEqual(thrown.root, "/repo");
			assert.strictEqual(thrown.path, "/repo/package.json");
			assert.strictEqual(thrown.kind, "invalidJson");
			assert.instanceOf(thrown.cause, PackageJsonSyntaxError);
			assert.deepStrictEqual(skipped, []);

			// Parity. The Effect surface only reaches its pattern read here when a
			// marker made `/repo` the root (an unparseable manifest is no marker), so
			// the parity tree adds a `pnpm-workspace.yaml` with no `packages:` — the
			// fallback the sync facade takes too. Both fail with the same error.
			const marked = yield* MemoryFileSystem.makeHandle({
				...seed(`{ "name": "root", "workspaces": ["packages/*"`),
				"/repo/pnpm-workspace.yaml": "minimumReleaseAge: 100\n",
			});
			const syncThrown = thrownBy(() =>
				getWorkspacePackagesSync("/repo", { fileSystem: marked.sync, path: nodePath.posix }),
			);
			const failure = yield* Effect.flip(listPackagesOver(marked));
			assert.instanceOf(syncThrown, WorkspaceDiscoveryError);
			assert.instanceOf(failure, WorkspaceDiscoveryError);
			assert.deepStrictEqual(
				{ root: failure.root, path: failure.path, kind: failure.kind },
				{ root: syncThrown.root, path: syncThrown.path, kind: syncThrown.kind },
			);
			assert.strictEqual(failure.kind, "invalidJson");
		}),
	);

	it.effect("one that exists but cannot be read throws a read error carrying the thrown cause", () =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle(
				seed(JSON.stringify({ name: "root", private: true, workspaces: ["packages/*"] })),
			);
			const boom = MemoryFileSystem.errno("EACCES", "open", "/repo/package.json");
			const { sync: fileSystem } = handle.withFaults({
				sync: {
					readFile: (p) => {
						if (p === "/repo/package.json") throw boom;
						return undefined; // every other path delegates to the volume
					},
				},
			});
			const thrown = thrownBy(() => getWorkspacePackagesSync("/repo", { fileSystem, path: nodePath.posix }));
			assert.instanceOf(thrown, WorkspaceDiscoveryError);
			assert.strictEqual(thrown.path, "/repo/package.json");
			assert.strictEqual(thrown.kind, "read");
			assert.strictEqual(thrown.cause, boom);
		}),
	);
});

describe("the sync facade and a byte order mark", () => {
	const MARK = "\uFEFF";

	it("reads manifests that start with a byte order mark", () => {
		const handle = MemoryFileSystem.makeSync({
			"/repo/pnpm-workspace.yaml": `${MARK}packages:\n  - packages/*\n`,
			"/repo/package.json": `${MARK}{"name":"root","version":"0.0.0","private":true}`,
			"/repo/packages/a/package.json": `${MARK}{"name":"a","version":"1.0.0"}`,
		});
		const skipped: Array<string> = [];
		const packages = getWorkspacePackagesSync("/repo", {
			fileSystem: {
				...handle.sync,
				// The port must keep the mark, as node's `readFileSync(p, "utf8")` does.
				readFile: (path) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(handle.volume.bytes(path)),
			},
			path: nodePath.posix,
			onSkip: (skip) => skipped.push(skip.path),
		});
		assert.deepStrictEqual(
			packages.map((pkg) => pkg.name),
			["root", "a"],
		);
		assert.deepStrictEqual(skipped, []);
	});
});
