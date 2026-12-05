import { win32 } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Path } from "effect";
import { CliPath, Fmt } from "../src/index.js";

// Control characters are built from code points, never written as escapes or literals in this file.
const ESC = String.fromCodePoint(0x1b);
const BEL = String.fromCodePoint(0x07);
const NUL = String.fromCodePoint(0x00);
const LF = String.fromCodePoint(0x0a);
const CR = String.fromCodePoint(0x0d);
const TAB = String.fromCodePoint(0x09);
const C1_CSI = String.fromCodePoint(0x9b);
const BS = String.fromCodePoint(0x5c);

/** A Windows path from its segments, joined with a backslash built from its code point. */
const win = (...parts: ReadonlyArray<string>): string => parts.join(BS);

const some = (value: string) => Option.some(value);
const none = Option.none<string>();

describe("CliPath.shown", () => {
	it("is relative under the base, with forward slashes", () => {
		assert.strictEqual(CliPath.shown("/repo", "/repo/okf/index.md"), "okf/index.md");
		assert.strictEqual(CliPath.shown("/repo/", "/repo/okf/"), "okf");
	});

	it("is . for the base itself, however either is spelled", () => {
		assert.strictEqual(CliPath.shown("/repo", "/repo"), ".");
		assert.strictEqual(CliPath.shown("/repo/", "/repo/./a/.."), ".");
		assert.strictEqual(CliPath.shown("/", "/"), ".");
	});

	it("stays as given outside the base, and for a sibling that only shares a name prefix", () => {
		assert.strictEqual(CliPath.shown("/repo", "/etc/hosts"), "/etc/hosts");
		assert.strictEqual(CliPath.shown("/repo", "/repository/a"), "/repository/a");
		assert.strictEqual(CliPath.shown("/repo/a", "/repo"), "/repo");
	});

	it("a path that climbs out of the base with .. is outside it", () => {
		assert.strictEqual(CliPath.shown("/repo", "/repo/../etc/passwd"), "/repo/../etc/passwd");
		assert.strictEqual(CliPath.shown("/repo", "/repo/a/../../b"), "/repo/a/../../b");
		// Control: the same number of climbs that stays inside is relative.
		assert.strictEqual(CliPath.shown("/repo", "/repo/a/../b"), "b");
	});

	it("a root base shows a path under it with no leading slash", () => {
		assert.strictEqual(CliPath.shown("/", "/a/b"), "a/b");
	});

	it("climb shows a path up to that many directories above the base relative", () => {
		assert.strictEqual(CliPath.shown("/repo/a/b", "/repo/x", { climb: 2 }), "../../x");
		assert.strictEqual(CliPath.shown("/repo/a/b", "/repo/x", { climb: 1 }), "/repo/x");
		assert.strictEqual(CliPath.shown("/repo/a", "/repo", { climb: 1 }), "..");
	});

	it("a relative path against an absolute base is shown as given", () => {
		assert.strictEqual(CliPath.shown("/repo", "okf/index.md"), "okf/index.md");
		assert.strictEqual(CliPath.shown("/repo", ""), "");
	});

	it("two relative paths are read from the same directory", () => {
		assert.strictEqual(CliPath.shown("okf", "okf/index.md"), "index.md");
		assert.strictEqual(CliPath.shown("", "okf"), "okf");
		assert.strictEqual(CliPath.shown(".", "./"), ".");
	});

	it("removes escape sequences, control characters and line breaks, and turns a tab into a space", () => {
		const hostile = `/repo/a${ESC}[31mred${ESC}[0m${BEL}${NUL}${C1_CSI}2J${LF}forged${CR}line${TAB}x`;
		const shown = CliPath.shown("/repo", hostile);
		assert.strictEqual(shown, "ared2Jforgedline x");
		for (const char of shown) {
			const code = char.codePointAt(0) ?? 0;
			assert.isFalse(code < 0x20 || (code >= 0x7f && code <= 0x9f), `control U+${code.toString(16)} survived`);
		}
	});

	it("sanitises a path it returns as given, too", () => {
		assert.strictEqual(CliPath.shown("/repo", `/etc/${ESC}]0;title${BEL}x${LF}y`), "/etc/xy");
		// Control: sanitising is what removed them; the data form keeps every character.
		assert.deepStrictEqual(
			CliPath.relative("/etc", `/etc/${ESC}]0;title${BEL}x${LF}y`),
			some(`${ESC}]0;title${BEL}x${LF}y`),
		);
	});

	it("is idempotent: showing a shown path changes nothing", () => {
		const once = CliPath.shown("/repo", `/repo/a${ESC}${ESC}[31mb`);
		assert.strictEqual(Fmt.sanitize(once), once);
	});

	it("never throws on text that is not a path", () => {
		for (const text of ["", " ", "..", "../..", "/..", "//", `${BS}${BS}`, "C:", "C:x", `${NUL}`, "////a////"]) {
			for (const base of ["", "/", "/repo", win("C:", "repo"), ".."]) {
				assert.isString(CliPath.shown(base, text));
				assert.isString(CliPath.resolve(base, text));
				assert.isTrue(Option.isOption(CliPath.relative(base, text)));
			}
		}
	});
});

describe("CliPath.relative", () => {
	it("is the forward-slash path, . for the same place, with .. for a climb", () => {
		assert.deepStrictEqual(CliPath.relative("/repo", "/repo/okf"), some("okf"));
		assert.deepStrictEqual(CliPath.relative("/repo", "/repo"), some("."));
		assert.deepStrictEqual(CliPath.relative("/repo/a", "/repo/b/c"), some("../b/c"));
		assert.deepStrictEqual(CliPath.relative("/a/b", "/"), some("../.."));
	});

	it("climb: 0 is the containment test", () => {
		assert.deepStrictEqual(CliPath.relative("/repo", "/repo/okf", { climb: 0 }), some("okf"));
		assert.deepStrictEqual(CliPath.relative("/repo", "/repo", { climb: 0 }), some("."));
		assert.deepStrictEqual(CliPath.relative("/repo", "/other", { climb: 0 }), none);
		assert.deepStrictEqual(CliPath.relative("/repo", "/repo/../x", { climb: 0 }), none);
	});

	it("a climb that is negative or not a number is 0", () => {
		assert.deepStrictEqual(CliPath.relative("/a", "/b", { climb: -1 }), none);
		assert.deepStrictEqual(CliPath.relative("/a", "/b", { climb: Number.NaN }), none);
		assert.deepStrictEqual(CliPath.relative("/a", "/a/b", { climb: Number.NaN }), some("b"));
		assert.deepStrictEqual(CliPath.relative("/a", "/b", { climb: Number.POSITIVE_INFINITY }), some("../b"));
	});

	it("an absolute path at the root clamps its .. there", () => {
		assert.deepStrictEqual(CliPath.relative("/", "/../../a"), some("a"));
	});

	it("is None between an absolute path and a relative one", () => {
		assert.deepStrictEqual(CliPath.relative("/repo", "okf"), none);
		assert.deepStrictEqual(CliPath.relative("okf", "/repo"), none);
	});

	it("two relative paths: answered when no unknown directory name is needed, None otherwise", () => {
		assert.deepStrictEqual(CliPath.relative("okf/modules", "okf/decisions/x.md"), some("../decisions/x.md"));
		assert.deepStrictEqual(CliPath.relative("../a", "../a/b"), some("b"));
		assert.deepStrictEqual(CliPath.relative(".", "../b"), some("../b"));
		assert.deepStrictEqual(CliPath.relative("../a", "b"), none);
		assert.deepStrictEqual(CliPath.relative("a", "../b"), none);
	});

	it.effect("agrees with core's POSIX Path on absolute paths", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const paths = ["/", "/a", "/a/b", "/a/b/c", "/a/x", "/b", "/a/b/../c", "/a//b/", "/a/./b", "/../a"];
			for (const from of paths) {
				for (const to of paths) {
					const expected = path.relative(from, to);
					assert.deepStrictEqual(
						CliPath.relative(from, to),
						some(expected === "" ? "." : expected),
						`${from} -> ${to}`,
					);
				}
			}
		}).pipe(Effect.provide(Path.layer)),
	);
});

describe("CliPath.resolve", () => {
	it("joins with one separator whatever the base ends in: a root base gives no double slash", () => {
		assert.strictEqual(CliPath.resolve("/", "a"), "/a");
		assert.strictEqual(CliPath.resolve("/", "okf/index.md"), "/okf/index.md");
		assert.strictEqual(CliPath.resolve("/repo/", "a"), "/repo/a");
		assert.strictEqual(CliPath.resolve("/repo//", "a//"), "/repo/a");
		assert.strictEqual(CliPath.resolve("/repo", ""), "/repo");
		assert.strictEqual(CliPath.resolve("/", ""), "/");
	});

	it("an absolute path is itself, normalized", () => {
		assert.strictEqual(CliPath.resolve("/repo", "/etc/hosts"), "/etc/hosts");
		assert.strictEqual(CliPath.resolve("/repo", "/etc//x/../hosts/"), "/etc/hosts");
	});

	it("normalizes .. and . and does not confine: a climbing path resolves outside the base", () => {
		assert.strictEqual(CliPath.resolve("/repo", "a/./b/../c"), "/repo/a/c");
		assert.strictEqual(CliPath.resolve("/repo/x", "../../etc/passwd"), "/etc/passwd");
		assert.strictEqual(CliPath.resolve("/repo", "../../../../etc"), "/etc");
	});

	it("a relative base gives a relative result and never reads the working directory", () => {
		assert.strictEqual(CliPath.resolve("okf", "index.md"), "okf/index.md");
		assert.strictEqual(CliPath.resolve("okf", ".."), ".");
		assert.strictEqual(CliPath.resolve("okf", "../../x"), "../x");
		assert.strictEqual(CliPath.resolve("..", "../x"), "../../x");
		assert.strictEqual(CliPath.resolve("", ""), ".");
	});

	it.effect("agrees with core's POSIX Path.resolve from an absolute base", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const bases = ["/", "/repo", "/repo/", "/a/b/c"];
			const files = ["a", "a/b", "../a", "../../../a", "./a/../b", "/x/y", "a//b/", ""];
			for (const base of bases) {
				for (const file of files) {
					assert.strictEqual(CliPath.resolve(base, file), path.resolve(base, file), `${base} + ${file}`);
				}
			}
		}).pipe(Effect.provide(Path.layer)),
	);
});

describe("Windows paths", () => {
	const repo = win("C:", "repo");

	it("a drive letter's case does not matter, and the rest of the path's case does", () => {
		assert.strictEqual(CliPath.shown(win("C:", "a"), win("c:", "a", "b")), "b");
		assert.strictEqual(CliPath.shown(win("c:", "a"), win("C:", "a")), ".");
		assert.strictEqual(CliPath.shown(win("C:", "a"), win("C:", "A", "b")), win("C:", "A", "b"));
	});

	it("both separators separate, and the relative form is forward-slash", () => {
		assert.strictEqual(CliPath.shown(repo, win("C:", "repo", "okf", "x.md")), "okf/x.md");
		assert.strictEqual(CliPath.shown(repo, "C:/repo/okf/x.md"), "okf/x.md");
		assert.deepStrictEqual(CliPath.relative(repo, win("C:", "other", "a")), some("../other/a"));
	});

	it("two drives, and a drive and a share, share nothing", () => {
		assert.deepStrictEqual(CliPath.relative(repo, win("D:", "repo")), none);
		assert.strictEqual(CliPath.shown(repo, win("D:", "repo", "a")), win("D:", "repo", "a"));
		assert.deepStrictEqual(CliPath.relative(repo, win("", "", "server", "share")), none);
		assert.deepStrictEqual(
			CliPath.relative(win("", "", "server", "share"), win("", "", "server", "share", "a")),
			some("a"),
		);
	});

	it("resolve joins with a backslash and keeps the drive as written", () => {
		assert.strictEqual(CliPath.resolve(repo, "okf/x.md"), win("C:", "repo", "okf", "x.md"));
		assert.strictEqual(CliPath.resolve(win("C:", ""), "a"), win("C:", "a"));
		assert.strictEqual(CliPath.resolve(repo, win("..", "..", "..", "a")), win("C:", "a"));
		assert.strictEqual(CliPath.resolve(repo, win("D:", "x", "..", "y")), win("D:", "y"));
		assert.strictEqual(CliPath.resolve("/repo", win("C:", "x")), win("C:", "x"));
	});

	it("without a Windows absolute path in sight, a backslash is a character of a POSIX name", () => {
		const name = win("a", "..", "..", "b");
		assert.deepStrictEqual(CliPath.relative("/repo", `/repo/${name}`), some(name));
		assert.strictEqual(CliPath.resolve("/repo", name), `/repo/${name}`);
		// Control: the separator option makes the same text climb.
		assert.strictEqual(CliPath.resolve("/repo", name, { separator: BS }), win("", "b"));
		assert.deepStrictEqual(CliPath.relative("/repo", `/repo/${name}`, { separator: BS, climb: 0 }), none);
	});

	it("separator forces the reading either way, and any other value lets the paths decide", () => {
		assert.deepStrictEqual(CliPath.relative("a", win("a", "b"), { separator: BS }), some("b"));
		assert.deepStrictEqual(CliPath.relative("a", win("a", "b"), { separator: "/" }), some(`../${win("a", "b")}`));
		// Under a POSIX reading a drive path is a relative name.
		assert.deepStrictEqual(CliPath.relative("/repo", win("C:", "x"), { separator: "/" }), none);
		assert.strictEqual(CliPath.resolve("/repo", "C:/x", { separator: "/" }), "/repo/C:/x");
		assert.strictEqual(CliPath.resolve("/repo", "C:/x", { separator: ";" }), win("C:", "x"));
	});

	it("a drive-relative path is a relative name", () => {
		assert.strictEqual(CliPath.resolve(repo, "D:x"), win("C:", "repo", "D:x"));
	});

	it("agrees with node's win32 path on drive paths", () => {
		const paths = [
			win("C:", ""),
			win("C:", "a"),
			win("C:", "a", "b"),
			win("C:", "a", "b", "..", "c"),
			"C:/a/x/",
			win("c:", "a", "b", "c"),
			win("D:", "a"),
		];
		for (const from of paths) {
			for (const to of paths) {
				const expected = win32.relative(from, to);
				const actual = CliPath.relative(from, to);
				if (win32.isAbsolute(expected)) assert.deepStrictEqual(actual, none, `${from} -> ${to}`);
				else {
					assert.deepStrictEqual(
						actual,
						some(expected === "" ? "." : expected.split(BS).join("/")),
						`${from} -> ${to}`,
					);
				}
			}
		}
		for (const base of paths) {
			for (const file of ["a", win("..", "x"), "p/q/../r", win("D:", "z"), ""]) {
				assert.strictEqual(
					CliPath.resolve(base, file).toLowerCase(),
					win32.resolve(base, file).toLowerCase(),
					`${base} + ${file}`,
				);
			}
		}
	});
});
