// @module-tag e2e
// `@effected/walker/node` over a real filesystem: the sync walk against
// real `node:fs`, including a real symlink loop under followSymlinks and a real
// nested-package boundary.

import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as GlobPattern from "@effected/glob/GlobPattern";
import { Option, Result } from "effect";
import * as Confine from "../../src/Confine.js";
import * as DescendSync from "../../src/DescendSync.js";
import { NodeSyncPort } from "../../src/node.js";
import * as Walker from "../../src/Walker.js";

const withTree = <A>(f: (root: string) => A): A => {
	const root = mkdtempSync(join(tmpdir(), "walker-e2e-"));
	try {
		mkdirSync(join(root, "src", "lib"), { recursive: true });
		mkdirSync(join(root, "pkg", "nested"), { recursive: true });
		writeFileSync(join(root, "src", "a.ts"), "a");
		writeFileSync(join(root, "src", "lib", "b.ts"), "bb");
		writeFileSync(join(root, "pkg", "package.json"), "{}");
		writeFileSync(join(root, "pkg", "nested", "c.ts"), "");
		symlinkSync(join(root, "src"), join(root, "src", "lib", "loop"));
		return f(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
};

const all = Result.getOrThrow(GlobPattern.compileResult("**/*.ts"));

describe("descendSync over node:fs", () => {
	it("a real symlink loop terminates under followSymlinks, and is never entered by default", () => {
		withTree((root) => {
			const expected = ["pkg/nested/c.ts", "src/a.ts", "src/lib/b.ts"];
			assert.deepStrictEqual(
				Result.getOrThrow(DescendSync.descendSync(all, { cwd: root, ...NodeSyncPort.ops })),
				expected,
			);
			assert.deepStrictEqual(
				Result.getOrThrow(DescendSync.descendSync(all, { cwd: root, followSymlinks: true, ...NodeSyncPort.ops })),
				expected,
			);
		});
	});

	it("boundaries stop at a real nested package; entries carry real stats", () => {
		withTree((root) => {
			const entries = Result.getOrThrow(
				DescendSync.descendEntriesSync(all, { cwd: root, boundaries: ["package.json"], ...NodeSyncPort.ops }),
			);
			assert.deepStrictEqual(
				entries.map((entry) => [entry.path, entry.info.size]),
				[
					["src/a.ts", 1],
					["src/lib/b.ts", 2],
				],
			);
			assert.isAbove(entries[0]?.info.mtimeMs ?? 0, 0);
		});
	});

	it.skipIf(process.platform === "win32")(
		"record mode reports a real link to a character device as special, and never matches it",
		() => {
			const root = mkdtempSync(join(tmpdir(), "walker-e2e-"));
			try {
				writeFileSync(join(root, "a.md"), "");
				symlinkSync("/dev/null", join(root, "notes.md"));
				const result = Result.getOrThrow(
					DescendSync.descendSync(Result.getOrThrow(GlobPattern.compileResult("*.md")), {
						cwd: root,
						onUnreadable: "record",
						...NodeSyncPort.ops,
					}),
				);
				assert.deepStrictEqual(result.matches, ["a.md"]);
				assert.deepStrictEqual(result.links, [{ path: "notes.md", target: "/dev/null", kind: "special" }]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		},
	);
});

describe("Confine.realSync over node:fs", () => {
	const withDangling = <A>(f: (base: string, outside: string) => A): A => {
		const root = mkdtempSync(join(tmpdir(), "walker-e2e-"));
		try {
			const base = join(root, "base");
			const outside = join(root, "outside");
			mkdirSync(base);
			mkdirSync(outside);
			symlinkSync(join(outside, "pwned.txt"), join(base, "dangling"));
			symlinkSync(join(outside, "newdir"), join(base, "dangdir"));
			return f(base, outside);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	};

	// The attack the refusal closes: an accepted path through a dangling link is a
	// write that lands outside the base. Never write through a refused candidate.
	it("refuses a real dangling link, so no write lands outside the base", () => {
		withDangling((base, outside) => {
			for (const candidate of ["dangling", "dangdir/x", "dangling/../../outside/z"]) {
				const result = Confine.realSync(base, candidate, NodeSyncPort.ops);
				if (Result.isSuccess(result)) writeFileSync(result.success, "x");
				assert.isTrue(Result.isFailure(result) && result.failure.reason === "unresolvable", candidate);
			}
			assert.isFalse(existsSync(join(outside, "pwned.txt")));
		});
	});

	// The control: an absent path with no link in it is still checked lexically.
	it("accepts an absent path with no link in it, and the write lands inside", () => {
		withDangling((base) => {
			const result = Confine.realSync(base, "new.txt", NodeSyncPort.ops);
			assert.isTrue(Result.isSuccess(result));
			if (Result.isSuccess(result)) writeFileSync(result.success, "x");
			assert.isTrue(existsSync(join(base, "new.txt")));
		});
	});
});

describe("readFile and findUpwardSyncWith over node:fs", () => {
	it("readFile decodes UTF-8 and throws ENOENT; the validating search climbs past a malformed manifest", () => {
		withTree((root) => {
			writeFileSync(join(root, "package.json"), JSON.stringify({ name: "héllo" }));
			writeFileSync(join(root, "src", "package.json"), "{ not json");
			const { fileSystem, path } = NodeSyncPort.ops;
			assert.strictEqual(fileSystem.readFile(join(root, "src", "a.ts")), "a");
			let code: unknown;
			try {
				fileSystem.readFile(join(root, "missing"));
			} catch (error) {
				code = Reflect.get(Object(error), "code");
			}
			assert.strictEqual(code, "ENOENT");
			const accept = (dir: string): Option.Option<unknown> => {
				try {
					return Option.some(JSON.parse(fileSystem.readFile(path.join(dir, "package.json"))));
				} catch {
					return Option.none();
				}
			};
			const dirs = Walker.ascendSync(join(root, "src", "lib"), { stopAt: root, path });
			assert.deepStrictEqual(
				Walker.findUpwardSyncWith(dirs, accept),
				Option.some({ dir: root, value: { name: "héllo" } }),
			);
		});
	});
});
