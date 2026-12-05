import { assert, describe, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import type { CliLinksShape, LinkTarget } from "../src/index.js";
import { CliLinks, Doc, Render } from "../src/index.js";

const ESC = String.fromCodePoint(0x1b);

describe("CliLinks.fileOf", () => {
	it("is the file as given with no base, and the file under the base when it stays there", () => {
		assert.deepStrictEqual(CliLinks.fileOf({ file: "docs/a.md" }), Option.some("docs/a.md"));
		assert.deepStrictEqual(CliLinks.fileOf({ file: "/elsewhere/a.md" }), Option.some("/elsewhere/a.md"));
		assert.deepStrictEqual(CliLinks.fileOf({ file: "docs/a.md", base: "/repo" }), Option.some("/repo/docs/a.md"));
		assert.deepStrictEqual(CliLinks.fileOf({ file: "docs/../a.md", base: "/repo" }), Option.some("/repo/a.md"));
		assert.deepStrictEqual(CliLinks.fileOf({ file: "/repo/a.md", base: "/repo" }), Option.some("/repo/a.md"));
		assert.deepStrictEqual(CliLinks.fileOf({ file: ".", base: "/repo" }), Option.some("/repo"));
		assert.deepStrictEqual(CliLinks.fileOf({ file: "a.md", base: "okf" }), Option.some("okf/a.md"));
		assert.deepStrictEqual(CliLinks.fileOf({ file: "a.md", base: undefined }), Option.some("a.md"));
	});

	it("is None for a file that leaves its base, and for a UNC base", () => {
		assert.deepStrictEqual(CliLinks.fileOf({ file: "../secret.md", base: "/repo" }), Option.none());
		assert.deepStrictEqual(CliLinks.fileOf({ file: "docs/../../secret.md", base: "/repo" }), Option.none());
		assert.deepStrictEqual(CliLinks.fileOf({ file: "/etc/passwd", base: "/repo" }), Option.none());
		assert.deepStrictEqual(CliLinks.fileOf({ file: "/repository/a.md", base: "/repo" }), Option.none());
		const share = `${String.fromCodePoint(0x5c).repeat(2)}host${String.fromCodePoint(0x5c)}share`;
		assert.deepStrictEqual(CliLinks.fileOf({ file: "a.md", base: share }), Option.none());
	});

	it.effect("agrees with the kit's own target on which files have a link", () =>
		Effect.gen(function* () {
			const links = yield* CliLinks;
			for (const file of ["docs/a.md", "../secret.md", "/etc/passwd", "/repo/a.md", "docs/../../x"]) {
				const target = { file, base: "/repo" };
				const own = links.target(target);
				const helper = CliLinks.fileOf(target);
				assert.strictEqual(Option.isSome(own), Option.isSome(helper), file);
				if (Option.isSome(own) && Option.isSome(helper)) assert.strictEqual(own.value, `file://${helper.value}`);
			}
		}).pipe(Effect.provide(CliLinks.layerTest("file"))),
	);

	it("a custom target receives file and base as the document holds them, and confines them with fileOf", () => {
		const seen: Array<LinkTarget> = [];
		const naive: CliLinksShape = {
			mode: "file",
			target: (target) => {
				seen.push(target);
				return "url" in target ? Option.none() : Option.some(`file://${target.file}`);
			},
		};
		const confined: CliLinksShape = {
			mode: "file",
			target: (target) =>
				"url" in target ? Option.none() : Option.map(CliLinks.fileOf(target), (file) => `file://${file}`),
		};
		const doc = [Doc.line(Doc.link({ file: "../secret.md", base: "/repo" }, "escape"))];
		const render = (links: CliLinksShape) => Render.ansi(doc, Render.contextOf({ audience: "human", links }));
		assert.include(render(naive), `${ESC}]8;;file://../secret.md`, "control: a mapper that trusts `file` links it");
		assert.isAbove(seen.length, 0);
		for (const target of seen)
			assert.deepStrictEqual(target, { file: "../secret.md", base: "/repo" }, "handed over unresolved and unconfined");
		assert.notInclude(render(confined), `${ESC}]8`, "the confined mapper writes no link");
		const inside = [Doc.line(Doc.link({ file: "docs/a.md", base: "/repo" }, "inside"))];
		assert.include(
			Render.ansi(inside, Render.contextOf({ audience: "human", links: confined })),
			`${ESC}]8;;file:///repo/docs/a.md`,
		);
	});
});
