// @module-tag int
// Git.checkoutExpecting against a REAL git and the host's own filesystem. Each test clones a seeded remote, commits
// a target on a second branch, moves back, edits the work tree, and switches with the blob ids it read.
//
// The write "at the moment of the switch" is injected with no timing: the spawner `Git.layer` is built over is
// wrapped, and the one armed action runs just before the switching process (`read-tree -m -u`) starts, which is
// after the member's own comparison has finished. Whatever refuses then is git's own check inside that process.
// Nothing reaches the network.

import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { CheckoutExpectation } from "../../src/Git.js";
import { Git } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

/** Actions to run once, just before the next switching process starts. */
const armed: Array<() => void> = [];
/** How many switching processes the wrapped spawner has started. */
let switches = 0;

const HookedSpawner = Layer.effect(
	ChildProcessSpawner.ChildProcessSpawner,
	Effect.map(Effect.service(ChildProcessSpawner.ChildProcessSpawner), (inner) =>
		ChildProcessSpawner.make((command) =>
			Effect.suspend(() => {
				if (ChildProcess.isStandardCommand(command)) {
					const args = command.args.map(String);
					if (args.includes("read-tree") && args.includes("-m")) {
						switches += 1;
						for (const action of armed.splice(0)) action();
					}
				}
				return inner.spawn(command);
			}),
		),
	),
).pipe(Layer.provide(NodeServices.layer));

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(
	Layer.provide(HookedSpawner),
	Layer.provideMerge(NodeServices.layer),
);

const SEED: Readonly<Record<string, string>> = {
	"a.txt": "one\n",
	"same.txt": "keep\n",
	"unnamed.txt": "u\n",
};

/** What the target commit holds beyond the seed: `a.txt` and `unnamed.txt` changed, `new.txt` added. */
const TARGET: Readonly<Record<string, string>> = {
	"a.txt": "target\n",
	"unnamed.txt": "U2\n",
	"new.txt": "new\n",
};

/** A clone on `main` at the seed, with the branch `tgt` one commit ahead holding {@link TARGET}. */
const cloned = Effect.fn("cloned")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-expecting-" });
	const remote = yield* GitFixture.makeRemote(dir, SEED);
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	yield* GitFixture.git(checkout, ["checkout", "-q", "-b", "tgt"]);
	for (const [name, content] of Object.entries(TARGET)) writeFileSync(join(checkout, name), content);
	yield* GitFixture.git(checkout, ["add", "-A"]);
	yield* GitFixture.git(checkout, ["commit", "-q", "-m", "target"]);
	yield* GitFixture.git(checkout, ["checkout", "-q", "main"]);
	const git = yield* Git;
	return {
		dir,
		checkout,
		file: (name: string) => join(checkout, name),
		read: (name: string) => readFileSync(join(checkout, name), "utf8"),
		write: (name: string, content: string) => writeFileSync(join(checkout, name), content),
		head: yield* git.revParse(checkout, "HEAD"),
		target: yield* git.revParse(checkout, "tgt"),
		/** The expectation for what the work tree holds at `name` right now. */
		expect: (name: string) =>
			Effect.map(git.hashFile(checkout, name), (oid): CheckoutExpectation => ({ path: name, oid })),
		status: () => GitFixture.git(checkout, ["status", "--porcelain"]),
		index: () => readFileSync(join(checkout, ".git", "index")),
	};
});

/** Asserts that a refused switch moved nothing: `HEAD`, the index bytes and the lock are as they were. */
const assertUntouched = Effect.fn("assertUntouched")(function* (
	repo: { readonly checkout: string; readonly head: string; readonly index: () => Uint8Array },
	indexBefore: Uint8Array,
) {
	const git = yield* Git;
	assert.strictEqual(yield* git.revParse(repo.checkout, "HEAD"), repo.head);
	assert.strictEqual(Option.getOrUndefined(yield* git.currentBranch(repo.checkout)), "main");
	assert.isTrue(Buffer.from(repo.index()).equals(Buffer.from(indexBefore)), "the index changed");
	assert.isFalse(existsSync(join(repo.checkout, ".git", "index.lock")), "index.lock was left behind");
});

describe("Git.checkoutExpecting (real git)", () => {
	it.effect("switches when every named path still holds its expected blob, and moves HEAD as a checkout does", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			repo.write("a.txt", "dirty\n");
			const expected = [yield* repo.expect("a.txt")];
			// The expected blob is nowhere in the object store: git compares by hashing the file.
			assert.isTrue(
				Option.isNone(yield* git.objectInfo(repo.checkout, Option.getOrThrow(expected[0]?.oid ?? Option.none()))),
			);

			yield* git.checkoutExpecting(repo.checkout, "tgt", expected);

			assert.strictEqual(repo.read("a.txt"), "target\n");
			assert.strictEqual(repo.read("new.txt"), "new\n");
			assert.strictEqual(yield* git.revParse(repo.checkout, "HEAD"), repo.target);
			assert.strictEqual(Option.getOrUndefined(yield* git.currentBranch(repo.checkout)), "tgt");
			assert.strictEqual(yield* repo.status(), "");
			assert.isFalse(existsSync(repo.file(".git/index.lock")));
			const reflog = yield* GitFixture.git(repo.checkout, ["reflog", "-1", "--format=%gs"]);
			assert.strictEqual(reflog.trim(), "checkout: moving from main to tgt");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("detach and branch move HEAD the way checkout's own options do", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const detached = yield* cloned();
			detached.write("a.txt", "dirty\n");
			yield* git.checkoutExpecting(detached.checkout, "tgt", [yield* detached.expect("a.txt")], { detach: true });
			assert.isTrue(Option.isNone(yield* git.currentBranch(detached.checkout)));
			assert.strictEqual(yield* git.revParse(detached.checkout, "HEAD"), detached.target);

			const branched = yield* cloned();
			branched.write("a.txt", "dirty\n");
			yield* git.checkoutExpecting(branched.checkout, branched.target, [yield* branched.expect("a.txt")], {
				branch: "okf/local",
			});
			assert.strictEqual(Option.getOrUndefined(yield* git.currentBranch(branched.checkout)), "okf/local");
			assert.strictEqual(yield* git.revParse(branched.checkout, "HEAD"), branched.target);
			assert.strictEqual(branched.read("a.txt"), "target\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses at the comparison when a named path differs before the switch, naming every such path", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			repo.write("a.txt", "dirty\n");
			repo.write("unnamed.txt", "mine\n");
			repo.write("same.txt", "kept as it is\n");
			const expected = [yield* repo.expect("a.txt"), yield* repo.expect("unnamed.txt"), yield* repo.expect("same.txt")];
			// Two of the three change after they were read.
			repo.write("a.txt", "written since\n");
			rmSync(repo.file("unnamed.txt"));
			const indexBefore = repo.index();
			const before = switches;

			const error = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "tgt", expected));

			assert.strictEqual(error._tag, "CheckoutExpectationError");
			if (error._tag !== "CheckoutExpectationError") return;
			assert.strictEqual(error.caughtBy, "compare");
			assert.deepStrictEqual(
				error.paths.map((entry) => ({ ...entry })),
				[
					{ path: "a.txt", found: "changed", expected: Option.getOrThrow(expected[0]?.oid ?? Option.none()) },
					{ path: "unnamed.txt", found: "missing", expected: Option.getOrThrow(expected[1]?.oid ?? Option.none()) },
				],
			);
			assert.strictEqual(error.display, "2 expected paths changed before the switch: nothing was switched");
			assert.notInclude(error.display, "a.txt");
			// git was never asked to switch.
			assert.strictEqual(switches, before);
			assert.strictEqual(repo.read("a.txt"), "written since\n");
			assert.strictEqual(repo.read("same.txt"), "kept as it is\n");
			yield* assertUntouched(repo, indexBefore);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	// Each row writes to the named file AFTER the member's comparison and BEFORE the switching process starts.
	const WRITES: ReadonlyArray<readonly [string, (file: string) => void, (file: string) => void]> = [
		[
			"a write of another size",
			(file) => writeFileSync(file, "a concurrent write\n"),
			(file) => assert.strictEqual(readFileSync(file, "utf8"), "a concurrent write\n"),
		],
		[
			"a same-size write in place",
			(file) => writeFileSync(file, "DIRTY\n", { flag: "r+" }),
			(file) => assert.strictEqual(readFileSync(file, "utf8"), "DIRTY\n"),
		],
		[
			"a replacement by rename",
			(file) => {
				writeFileSync(`${file}.tmp`, "dirty\n");
				renameSync(`${file}.tmp`, file);
			},
			(file) => assert.strictEqual(readFileSync(file, "utf8"), "dirty\n"),
		],
		[
			"a changed executable bit",
			(file) => chmodSync(file, 0o755),
			(file) => assert.strictEqual(readFileSync(file, "utf8"), "dirty\n"),
		],
		[
			"a link put in the file's place",
			(file) => {
				rmSync(file);
				symlinkSync("same.txt", file);
			},
			(file) => assert.strictEqual(readFileSync(file, "utf8"), "keep\n"),
		],
	];
	for (const [name, write, holds] of WRITES) {
		it.effect(`git itself refuses ${name} made between the comparison and the switch`, () =>
			Effect.gen(function* () {
				const git = yield* Git;
				const repo = yield* cloned();
				repo.write("a.txt", "dirty\n");
				const expected = [yield* repo.expect("a.txt")];
				const indexBefore = repo.index();
				const before = switches;
				armed.push(() => write(repo.file("a.txt")));

				const error = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "tgt", expected));

				// The armed write ran, and it ran exactly when the switching process was about to start.
				assert.strictEqual(armed.length, 0);
				assert.strictEqual(switches, before + 1);
				assert.strictEqual(error._tag, "CheckoutExpectationError");
				if (error._tag !== "CheckoutExpectationError") return;
				assert.strictEqual(error.caughtBy, "switch");
				assert.deepStrictEqual(
					error.paths.map((entry) => entry.path),
					["a.txt"],
				);
				assert.strictEqual(error.paths[0]?.found, "changed");
				// The concurrent write survived, and nothing else moved.
				holds(repo.file("a.txt"));
				assert.isFalse(existsSync(repo.file("new.txt")));
				yield* assertUntouched(repo, indexBefore);
			}).pipe(Effect.provide(FixtureLayer)),
		);
	}

	it.effect("the same sequence with no write in between switches (the control for the seam)", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			repo.write("a.txt", "dirty\n");
			let ran = false;
			armed.push(() => {
				ran = true;
			});
			yield* git.checkoutExpecting(repo.checkout, "tgt", [yield* repo.expect("a.txt")]);
			assert.isTrue(ran);
			assert.strictEqual(repo.read("a.txt"), "target\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("names every path a second comparison finds after git refused the first", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			repo.write("a.txt", "dirty\n");
			repo.write("unnamed.txt", "mine\n");
			const expected = [yield* repo.expect("a.txt"), yield* repo.expect("unnamed.txt")];
			armed.push(() => {
				repo.write("a.txt", "first concurrent write\n");
				repo.write("unnamed.txt", "second concurrent write\n");
			});
			const error = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "tgt", expected));
			assert.strictEqual(error._tag, "CheckoutExpectationError");
			if (error._tag !== "CheckoutExpectationError") return;
			assert.strictEqual(error.caughtBy, "switch");
			assert.deepStrictEqual(
				error.paths.map((entry) => `${entry.path}:${entry.found}`),
				["a.txt:changed", "unnamed.txt:changed"],
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a named file deleted after the comparison is the stated residual: git writes the target there", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			repo.write("a.txt", "dirty\n");
			const expected = [yield* repo.expect("a.txt")];
			armed.push(() => rmSync(repo.file("a.txt")));
			yield* git.checkoutExpecting(repo.checkout, "tgt", expected);
			assert.strictEqual(armed.length, 0);
			assert.strictEqual(repo.read("a.txt"), "target\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect(
		"a ref that moves during the call is not followed: by name it is refused, onto a branch the verified commit lands",
		() =>
			Effect.gen(function* () {
				const git = yield* Git;
				const moveTgt = (checkout: string, to: string) =>
					execFileSync("git", ["-C", checkout, "update-ref", "refs/heads/tgt", to], { stdio: "ignore" });

				const byName = yield* cloned();
				armed.push(() => moveTgt(byName.checkout, byName.head));
				const error = yield* Effect.flip(git.checkoutExpecting(byName.checkout, "tgt", []));
				assert.strictEqual(armed.length, 0);
				assert.strictEqual(error._tag, "GitCommandError");
				if (error._tag === "GitCommandError") assert.include(error.display, "HEAD was not moved");
				// The files are the verified commit's, and HEAD did not follow the name to where it now points.
				assert.strictEqual(byName.read("a.txt"), "target\n");
				assert.strictEqual(Option.getOrUndefined(yield* git.currentBranch(byName.checkout)), "main");

				const onto = yield* cloned();
				armed.push(() => moveTgt(onto.checkout, onto.head));
				yield* git.checkoutExpecting(onto.checkout, "tgt", [], { branch: "work" });
				assert.strictEqual(armed.length, 0);
				assert.strictEqual(yield* git.revParse(onto.checkout, "HEAD"), onto.target);
				assert.strictEqual(Option.getOrUndefined(yield* git.currentBranch(onto.checkout)), "work");
				assert.strictEqual(yield* onto.status(), "");
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a path expected to hold nothing: restored when absent, refused when something is or appears there", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const nothing: CheckoutExpectation = { path: "a.txt", oid: Option.none() };

			const restored = yield* cloned();
			rmSync(restored.file("a.txt"));
			yield* git.checkoutExpecting(restored.checkout, "tgt", [nothing]);
			assert.strictEqual(restored.read("a.txt"), "target\n");
			assert.strictEqual(yield* restored.status(), "");

			const present = yield* cloned();
			present.write("a.txt", "still here\n");
			const indexBefore = present.index();
			const compared = yield* Effect.flip(git.checkoutExpecting(present.checkout, "tgt", [nothing]));
			assert.strictEqual(compared._tag, "CheckoutExpectationError");
			if (compared._tag !== "CheckoutExpectationError") return;
			assert.strictEqual(compared.caughtBy, "compare");
			assert.deepStrictEqual(
				compared.paths.map((entry) => ({ ...entry })),
				[{ path: "a.txt", found: "present" }],
			);
			yield* assertUntouched(present, indexBefore);

			const appeared = yield* cloned();
			rmSync(appeared.file("a.txt"));
			const appearedIndex = appeared.index();
			armed.push(() => appeared.write("a.txt", "appeared\n"));
			const switched = yield* Effect.flip(git.checkoutExpecting(appeared.checkout, "tgt", [nothing]));
			assert.strictEqual(switched._tag, "CheckoutExpectationError");
			if (switched._tag !== "CheckoutExpectationError") return;
			assert.strictEqual(switched.caughtBy, "switch");
			assert.deepStrictEqual(
				switched.paths.map((entry) => ({ ...entry })),
				[{ path: "a.txt", found: "present" }],
			);
			assert.strictEqual(appeared.read("a.txt"), "appeared\n");
			yield* assertUntouched(appeared, appearedIndex);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("paths not named behave as in a plain checkout: carried when untouched, refused when in the way", () =>
		Effect.gen(function* () {
			const git = yield* Git;

			// A local change to a path the target does not change rides across.
			const carried = yield* cloned();
			carried.write("a.txt", "dirty\n");
			carried.write("same.txt", "mine\n");
			yield* git.checkoutExpecting(carried.checkout, "tgt", [yield* carried.expect("a.txt")]);
			assert.strictEqual(carried.read("same.txt"), "mine\n");
			assert.strictEqual(carried.read("a.txt"), "target\n");
			assert.strictEqual(yield* carried.status(), " M same.txt");

			interface Repo {
				readonly write: (name: string, content: string) => void;
				readonly checkout: string;
			}
			const cases = [
				["changed", (repo: Repo) => Effect.sync(() => repo.write("unnamed.txt", "mine\n")), "unnamed.txt"],
				[
					"staged",
					(repo: Repo) =>
						Effect.asVoid(
							Effect.andThen(
								Effect.sync(() => repo.write("unnamed.txt", "mine\n")),
								GitFixture.git(repo.checkout, ["add", "unnamed.txt"]),
							),
						),
					"unnamed.txt",
				],
				["untracked", (repo: Repo) => Effect.sync(() => repo.write("new.txt", "untracked\n")), "new.txt"],
			] as const;
			for (const [reason, arrange, blocked] of cases) {
				const repo = yield* cloned();
				repo.write("a.txt", "dirty\n");
				yield* arrange(repo);
				const indexBefore = repo.index();
				const error = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "tgt", [yield* repo.expect("a.txt")]));
				assert.strictEqual(error._tag, "CheckoutWouldOverwriteError", reason);
				if (error._tag !== "CheckoutWouldOverwriteError") return;
				assert.strictEqual(error.path, blocked);
				assert.strictEqual(error.reason, reason);
				assert.notInclude(error.display, blocked);
				assert.include(error.display, reason);
				assert.strictEqual(repo.read("a.txt"), "dirty\n");
				yield* assertUntouched(repo, indexBefore);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a named untracked file: replaced when the target holds the path, compared and left when it does not", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			repo.write("new.txt", "untracked\n");
			repo.write("extra.txt", "mine\n");
			yield* git.checkoutExpecting(repo.checkout, "tgt", [
				yield* repo.expect("new.txt"),
				yield* repo.expect("extra.txt"),
			]);
			assert.strictEqual(repo.read("new.txt"), "new\n");
			assert.strictEqual(repo.read("extra.txt"), "mine\n");
			assert.strictEqual(yield* repo.status(), "?? extra.txt");

			const stale = yield* cloned();
			stale.write("extra.txt", "mine\n");
			const expected = [yield* stale.expect("extra.txt")];
			stale.write("extra.txt", "edited since\n");
			const indexBefore = stale.index();
			const error = yield* Effect.flip(git.checkoutExpecting(stale.checkout, "tgt", expected));
			assert.strictEqual(error._tag, "CheckoutExpectationError");
			if (error._tag !== "CheckoutExpectationError") return;
			assert.deepStrictEqual(
				error.paths.map((entry) => `${entry.path}:${entry.found}`),
				["extra.txt:changed"],
			);
			yield* assertUntouched(stale, indexBefore);
			// A directory where the file was is a difference too, not a failed hash.
			rmSync(stale.file("extra.txt"));
			mkdirSync(stale.file("extra.txt"));
			const directory = yield* Effect.flip(git.checkoutExpecting(stale.checkout, "tgt", expected));
			assert.strictEqual(
				directory._tag === "CheckoutExpectationError" ? directory.paths[0]?.found : directory._tag,
				"changed",
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a symbolic link is expected by the blob of its target, and a retargeted link is refused by git", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			rmSync(repo.file("a.txt"));
			symlinkSync("same.txt", repo.file("a.txt"));
			// hashFile without `write`: the member stores the blob git compares a link with.
			yield* git.checkoutExpecting(repo.checkout, "tgt", [yield* repo.expect("a.txt")]);
			assert.strictEqual(repo.read("a.txt"), "target\n");
			assert.strictEqual(yield* repo.status(), "");

			const moved = yield* cloned();
			rmSync(moved.file("a.txt"));
			symlinkSync("same.txt", moved.file("a.txt"));
			const expected = [yield* moved.expect("a.txt")];
			armed.push(() => {
				rmSync(moved.file("a.txt"));
				symlinkSync("unnamed.txt", moved.file("a.txt"));
			});
			const error = yield* Effect.flip(git.checkoutExpecting(moved.checkout, "tgt", expected));
			assert.strictEqual(error._tag, "CheckoutExpectationError");
			if (error._tag !== "CheckoutExpectationError") return;
			assert.strictEqual(error.caughtBy, "switch");
			assert.strictEqual(moved.read("a.txt"), "u\n");

			// A link whose target text differs from the expected blob is a difference, stored blob or not.
			const other = yield* cloned();
			rmSync(other.file("a.txt"));
			symlinkSync("same.txt", other.file("a.txt"));
			const stale = [yield* other.expect("a.txt")];
			rmSync(other.file("a.txt"));
			symlinkSync("unnamed.txt", other.file("a.txt"));
			const compared = yield* Effect.flip(git.checkoutExpecting(other.checkout, "tgt", stale));
			assert.strictEqual(compared._tag === "CheckoutExpectationError" ? compared.caughtBy : compared._tag, "compare");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("mode is held only when given, and the id is the converted one hashFile answers", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const strict = yield* cloned();
			strict.write("a.txt", "dirty\n");
			chmodSync(strict.file("a.txt"), 0o755);
			const { oid } = yield* strict.expect("a.txt");
			const refused = yield* Effect.flip(
				git.checkoutExpecting(strict.checkout, "tgt", [{ path: "a.txt", oid, mode: "100644" }]),
			);
			assert.strictEqual(
				refused._tag === "CheckoutExpectationError" ? refused.paths[0]?.found : refused._tag,
				"changed",
			);
			// Without a mode, and with the right one, the same file passes.
			yield* git.checkoutExpecting(strict.checkout, "tgt", [{ path: "a.txt", oid, mode: "100755" }], { detach: true });
			assert.strictEqual(strict.read("a.txt"), "target\n");

			const loose = yield* cloned();
			loose.write("a.txt", "dirty\n");
			chmodSync(loose.file("a.txt"), 0o755);
			yield* git.checkoutExpecting(loose.checkout, "tgt", [yield* loose.expect("a.txt")]);
			assert.strictEqual(loose.read("a.txt"), "target\n");

			// End-of-line conversion: the work tree holds CRLF, the expected id is the converted blob's.
			const eol = yield* cloned();
			writeFileSync(eol.file(".git/info/attributes"), "*.txt text eol=crlf\n");
			eol.write("a.txt", "dirty\r\nline\r\n");
			const converted = yield* eol.expect("a.txt");
			const raw = yield* git.hashObject(eol.checkout, "dirty\r\nline\r\n");
			assert.notStrictEqual(Option.getOrThrow(converted.oid), raw);
			const rawRefused = yield* Effect.flip(
				git.checkoutExpecting(eol.checkout, "tgt", [{ path: "a.txt", oid: Option.some(raw) }]),
			);
			assert.strictEqual(rawRefused._tag, "CheckoutExpectationError");
			yield* git.checkoutExpecting(eol.checkout, "tgt", [converted]);
			assert.strictEqual(eol.read("a.txt"), "target\r\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses malformed expectations before any spawn", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			// Not a repository: a call that reached git would fail as NotARepositoryError instead.
			const outside = yield* fs.makeTempDirectoryScoped({ prefix: "git-expecting-outside-" });
			const oid = Option.some("a".repeat(40));
			const bad: ReadonlyArray<
				readonly [ReadonlyArray<CheckoutExpectation>, { readonly detach?: boolean; readonly branch?: string }]
			> = [
				[[{ path: "a.txt", oid: Option.some("abc1234") }], {}],
				[[{ path: "a.txt", oid: Option.some("A".repeat(40)) }], {}],
				[[{ path: "a.txt", oid: Option.some("HEAD") }], {}],
				[[{ path: "../a.txt", oid }], {}],
				[[{ path: "/etc/passwd", oid }], {}],
				[[{ path: "dir/", oid }], {}],
				[[{ path: "", oid }], {}],
				[
					[
						{ path: "a.txt", oid },
						{ path: "a.txt", oid: Option.none() },
					],
					{},
				],
				[[{ path: "a.txt", oid, mode: "160000" as "100644" }], {}],
				[[], { detach: true, branch: "b" }],
			];
			for (const [expected, options] of bad) {
				const error = yield* Effect.flip(git.checkoutExpecting(outside, "main", expected, options));
				assert.strictEqual(error._tag, "GitCommandError", JSON.stringify(expected));
				if (error._tag !== "GitCommandError") return;
				assert.strictEqual(error.kind, "refused", JSON.stringify(expected));
				assert.notInclude(error.display, "a.txt");
				assert.notInclude(error.display, "abc1234");
			}
			// Control: a well-formed call in the same place does reach git.
			const reached = yield* Effect.flip(git.checkoutExpecting(outside, "main", [{ path: "a.txt", oid }]));
			assert.strictEqual(reached._tag, "NotARepositoryError");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses an unknown ref, an unmerged index and a locked index, leaving another process's lock alone", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const repo = yield* cloned();
			const unknown = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "no-such-branch", []));
			assert.strictEqual(unknown._tag, "UnknownRefError");
			assert.strictEqual(unknown._tag === "UnknownRefError" ? unknown.ref : "", "no-such-branch");

			const lock = repo.file(".git/index.lock");
			writeFileSync(lock, "");
			const indexBefore = repo.index();
			const locked = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "tgt", []));
			assert.strictEqual(locked._tag, "GitCommandError");
			assert.include(locked._tag === "GitCommandError" ? locked.display : "", "the index is locked");
			assert.isTrue(existsSync(lock), "the member removed a lock it did not take");
			assert.isTrue(Buffer.from(repo.index()).equals(Buffer.from(indexBefore)));
			rmSync(lock);

			// A conflicted merge: main and a side branch both change a.txt.
			yield* GitFixture.git(repo.checkout, ["checkout", "-q", "-b", "side"]);
			repo.write("a.txt", "side\n");
			yield* GitFixture.git(repo.checkout, ["commit", "-q", "-am", "side"]);
			yield* GitFixture.git(repo.checkout, ["checkout", "-q", "main"]);
			repo.write("a.txt", "main\n");
			yield* GitFixture.git(repo.checkout, ["commit", "-q", "-am", "main"]);
			yield* Effect.ignore(GitFixture.git(repo.checkout, ["merge", "side"]));
			const unmerged = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "tgt", []));
			assert.strictEqual(unmerged._tag, "UnmergedPathsError");
			assert.deepStrictEqual(unmerged._tag === "UnmergedPathsError" ? [...unmerged.paths] : [], ["a.txt"]);
			assert.isFalse(existsSync(lock));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("says so when the files were switched and HEAD could not be moved", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const repo = yield* cloned();
			// `tgt` is checked out in a second worktree, so git will not check it out here.
			yield* GitFixture.git(repo.checkout, ["worktree", "add", "-q", path.join(repo.dir, "second"), "tgt"]);
			repo.write("a.txt", "dirty\n");
			const error = yield* Effect.flip(git.checkoutExpecting(repo.checkout, "tgt", [yield* repo.expect("a.txt")]));
			assert.strictEqual(error._tag, "GitCommandError");
			if (error._tag !== "GitCommandError") return;
			assert.include(error.display, "the work tree and the index were switched, but HEAD was not moved");
			assert.notInclude(error.display, repo.checkout);
			assert.strictEqual(repo.read("a.txt"), "target\n");
			assert.strictEqual(yield* git.revParse(repo.checkout, "HEAD"), repo.head);
			// Detaching at the same commit completes the move with nothing left to write.
			yield* git.checkout(repo.checkout, repo.target, { detach: true });
			assert.strictEqual(yield* repo.status(), "");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("works in a linked worktree, whose index is not .git/index, and under untrusted mode", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const repo = yield* cloned();
			const linked = path.join(repo.dir, "linked");
			yield* GitFixture.git(repo.checkout, ["worktree", "add", "-q", "-b", "wt", linked, "main"]);
			writeFileSync(join(linked, "a.txt"), "dirty\n");
			const oid = yield* git.hashFile(linked, "a.txt");
			yield* git.checkoutExpecting(linked, "tgt", [{ path: "a.txt", oid }], { detach: true });
			assert.strictEqual(readFileSync(join(linked, "a.txt"), "utf8"), "target\n");
			// The main checkout's own files and index were not the ones switched.
			assert.strictEqual(repo.read("a.txt"), "one\n");

			const untrusted = yield* cloned();
			// Untrusted mode refuses a repository whose own config names a local remote; this one needs none.
			yield* GitFixture.git(untrusted.checkout, ["remote", "remove", "origin"]);
			untrusted.write("a.txt", "dirty\n");
			const expected = [yield* untrusted.expect("a.txt")];
			const indexBefore = untrusted.index();
			armed.push(() => untrusted.write("a.txt", "a concurrent write\n"));
			const error = yield* Effect.flip(
				Git.withRunOptions(git.checkoutExpecting(untrusted.checkout, "tgt", expected), { untrusted: true }),
			);
			assert.strictEqual(error._tag === "CheckoutExpectationError" ? error.caughtBy : error.message, "switch");
			yield* assertUntouched(untrusted, indexBefore);
			untrusted.write("a.txt", "dirty\n");
			yield* Git.withRunOptions(git.checkoutExpecting(untrusted.checkout, "tgt", expected), { untrusted: true });
			assert.strictEqual(untrusted.read("a.txt"), "target\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
