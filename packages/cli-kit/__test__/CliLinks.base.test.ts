import { assert, describe, it } from "@effect/vitest";
import { CurrentRuntimeEnv } from "@effected/env";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option, Path } from "effect";
import type { CliLinksShape } from "../src/index.js";
import { CliLinks, CliPath, Doc, Render } from "../src/index.js";
import { contextOf } from "./helpers/renderContext.js";

const ESC = String.fromCodePoint(0x1b);
const BEL = String.fromCodePoint(0x07);
const LF = String.fromCodePoint(0x0a);
const BS = String.fromCodePoint(0x5c);

/** `CliLinks` in a mode over a memfs volume, with `/work` as the working directory. */
const links = (mode: "vscode" | "file"): Effect.Effect<CliLinksShape> =>
	Effect.gen(function* () {
		return yield* CliLinks;
	}).pipe(
		Effect.provide(
			CliLinks.layer({ editorLinks: mode, cwd: "/work" }).pipe(
				Layer.provide(
					Layer.mergeAll(
						MemoryFileSystem.layerWith({ "/work/.git": MemoryFileSystem.directory() }),
						Path.layer,
						CurrentRuntimeEnv.layerTest(),
					),
				),
			),
		),
	);

const fixed = (mode: "vscode" | "file" | "off"): Effect.Effect<CliLinksShape> =>
	Effect.gen(function* () {
		return yield* CliLinks;
	}).pipe(Effect.provide(CliLinks.layerTest(mode)));

describe("CliLinks links a file given a base and a relative path", () => {
	it.effect("the file is resolved under the base, not under the working directory", () =>
		Effect.gen(function* () {
			const file = yield* links("file");
			assert.deepStrictEqual(
				file.target({ file: "okf/index.md", base: "/repo" }),
				Option.some("file:///repo/okf/index.md"),
			);
			// Control: without a base the same relative file goes under the working directory.
			assert.deepStrictEqual(file.target({ file: "okf/index.md" }), Option.some("file:///work/okf/index.md"));
			const vscode = yield* links("vscode");
			assert.deepStrictEqual(
				vscode.target({ file: "okf/index.md", base: "/repo", line: 3, col: 7 }),
				Option.some("vscode://file/repo/okf/index.md:3:7"),
			);
		}),
	);

	it.effect("a root base gives one slash, and a base with a trailing slash does too", () =>
		Effect.gen(function* () {
			const l = yield* links("file");
			assert.deepStrictEqual(l.target({ file: "a", base: "/" }), Option.some("file:///a"));
			assert.deepStrictEqual(l.target({ file: "a/b.md", base: "/repo/" }), Option.some("file:///repo/a/b.md"));
			// Control: the raw join this replaces is a UNC path, which has no link at all.
			assert.deepStrictEqual(l.target({ file: `${"/"}/a` }), Option.none());
		}),
	);

	it.effect("a layer with no working directory links it too: the base is what makes it absolute", () =>
		Effect.gen(function* () {
			const l = yield* fixed("file");
			assert.deepStrictEqual(l.target({ file: "a.md", base: "/repo" }), Option.some("file:///repo/a.md"));
			assert.deepStrictEqual(l.target({ file: "a.md" }), Option.none());
			assert.deepStrictEqual((yield* fixed("off")).target({ file: "a.md", base: "/repo" }), Option.none());
		}),
	);

	it.effect("a relative base is resolved against the working directory", () =>
		Effect.gen(function* () {
			const l = yield* links("file");
			assert.deepStrictEqual(l.target({ file: "a.md", base: "okf" }), Option.some("file:///work/okf/a.md"));
			assert.deepStrictEqual(l.target({ file: "a.md", base: "" }), Option.some("file:///work/a.md"));
			assert.deepStrictEqual((yield* fixed("file")).target({ file: "a.md", base: "okf" }), Option.none());
		}),
	);

	it.effect("a file that climbs out of the base, or is absolute elsewhere, has no link", () =>
		Effect.gen(function* () {
			const l = yield* links("file");
			for (const file of ["../etc/passwd", "a/../../x", "..", "/etc/passwd", "/repository/a", `C:${BS}x`]) {
				assert.deepStrictEqual(l.target({ file, base: "/repo" }), Option.none(), file);
			}
			assert.deepStrictEqual(l.target({ file: "../x", base: "okf" }), Option.none());
			assert.deepStrictEqual(l.target({ file: "../x", base: "" }), Option.none());
			// Controls: a `..` that stays inside links, and so does an absolute file that is under the base.
			assert.deepStrictEqual(l.target({ file: "a/../b.md", base: "/repo" }), Option.some("file:///repo/b.md"));
			assert.deepStrictEqual(l.target({ file: "/repo/b.md", base: "/repo" }), Option.some("file:///repo/b.md"));
			assert.deepStrictEqual(l.target({ file: ".", base: "/repo" }), Option.some("file:///repo"));
		}),
	);

	it.effect("on a POSIX reading a backslash is a character of the name, so it cannot climb", () =>
		Effect.gen(function* () {
			const l = yield* links("file");
			assert.deepStrictEqual(
				l.target({ file: `..${BS}..${BS}x`, base: "/repo" }),
				Option.some("file:///repo/..%5C..%5Cx"),
			);
		}),
	);

	it.effect("a drive base links under the drive, and a backslash climb out of it has no link", () =>
		Effect.gen(function* () {
			const l = yield* links("file");
			const base = `C:${BS}repo`;
			assert.deepStrictEqual(l.target({ file: "okf/a.md", base }), Option.some("file:///C:/repo/okf/a.md"));
			assert.deepStrictEqual(
				l.target({ file: `okf${BS}a.md`, base: `c:${BS}repo${BS}` }),
				Option.some("file:///c:/repo/okf/a.md"),
			);
			assert.deepStrictEqual(l.target({ file: `..${BS}x`, base }), Option.none());
			assert.deepStrictEqual(l.target({ file: `D:${BS}repo${BS}x`, base }), Option.none());
		}),
	);

	it.effect("a UNC base has no link, in either spelling", () =>
		Effect.gen(function* () {
			const l = yield* links("file");
			assert.deepStrictEqual(l.target({ file: "a.ts", base: `${BS}${BS}server${BS}share` }), Option.none());
			assert.deepStrictEqual(l.target({ file: "a.ts", base: "//server/share" }), Option.none());
			// Control: one leading slash is a local directory.
			assert.deepStrictEqual(
				l.target({ file: "a.ts", base: "/server/share" }),
				Option.some("file:///server/share/a.ts"),
			);
		}),
	);

	it.effect("control characters in the file or the base are encoded in the URL, never written raw", () =>
		Effect.gen(function* () {
			const l = yield* links("file");
			const url = Option.getOrThrow(l.target({ file: `a${ESC}]8;;x${BEL}${LF}.md`, base: `/re${ESC}po` }));
			assert.strictEqual(url, "file:///re%1Bpo/a%1B%5D8%3B%3Bx%07%0A.md");
		}),
	);
});

describe("a document link with a base", () => {
	const HUMAN = { audience: "human" } as const;

	it.effect("ansi writes the hyperlink to the resolved file, and plain shows it as the suffix", () =>
		Effect.gen(function* () {
			const link = CliLinks.linker({ links: yield* fixed("file"), hyperlinks: true, audience: "human" });
			const ctx = yield* contextOf({ ...HUMAN, color: "none", link });
			const doc = [Doc.line([Doc.link({ file: "okf/a.md", base: "/", line: 2 }, "here")])];
			assert.strictEqual(Render.plain(doc, ctx), "here (/okf/a.md:2)");
			assert.strictEqual(Render.ansi(doc, ctx), `${ESC}]8;;file:///okf/a.md${ESC}${BS}here${ESC}]8;;${ESC}${BS}`);
			// Control: the same file with no base has no working directory here, so no hyperlink is written.
			const bare = [Doc.line([Doc.link({ file: "okf/a.md", line: 2 }, "here", { suffix: false })])];
			assert.strictEqual(Render.ansi(bare, ctx), "here");
		}),
	);

	it.effect("the suffix follows displayPath, so a label that is the shown path needs none", () =>
		Effect.gen(function* () {
			const ctx = yield* contextOf({ ...HUMAN, displayPath: (absolute) => CliPath.shown("/repo", absolute) });
			const doc = [Doc.line([Doc.link({ file: "okf/a.md", base: "/repo" }, "okf/a.md")])];
			assert.strictEqual(Render.plain(doc, ctx), "okf/a.md");
		}),
	);

	it.effect("a file outside its base is shown as given and never linked", () =>
		Effect.gen(function* () {
			const ctx = yield* contextOf(HUMAN);
			const doc = [Doc.line([Doc.link({ file: "../x.md", base: "/repo" }, "x")])];
			assert.strictEqual(Render.plain(doc, ctx), "x (../x.md)");
			assert.strictEqual(Render.markdown(doc, ctx), "x (`../x.md`)");
		}),
	);

	it.effect("markdown links the resolved file, and a hostile base is sanitised before it is used", () =>
		Effect.gen(function* () {
			const ctx = yield* contextOf(HUMAN);
			const linked = [Doc.line([Doc.link({ file: "a.md", base: "/" }, "a")])];
			assert.strictEqual(Render.markdown(linked, ctx), "[a](file:///a.md)");
			const hostile = [Doc.line([Doc.link({ file: "a.md", base: `/re${ESC}[31mpo${LF}` }, "a")])];
			assert.strictEqual(Render.markdown(hostile, ctx), "[a](file:///repo/a.md)");
			assert.strictEqual(Render.plain(hostile, ctx), "a (/repo/a.md)");
		}),
	);

	it.effect("under a linkBase the display path of the resolved file is the repository path", () =>
		Effect.gen(function* () {
			const ctx = yield* contextOf({
				...HUMAN,
				linkBase: "https://example.test/blob/main/",
				displayPath: (absolute) => CliPath.shown("/repo", absolute),
			});
			const doc = [Doc.line([Doc.link({ file: "okf/a.md", base: "/repo", line: 4 }, "a")])];
			assert.strictEqual(Render.markdown(doc, ctx), "[a](https://example.test/blob/main/okf/a.md#L4)");
		}),
	);
});
