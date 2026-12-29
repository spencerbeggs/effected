// #1695: a compiled pattern exposes the options it was compiled with and a stable key (source plus normalised
// effective options) for a Map of compiled patterns.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Schema } from "effect";
import * as GlobPattern from "../src/GlobPattern.js";

const compiled = (source: string, options?: GlobPattern.Options): GlobPattern.GlobPattern =>
	Result.getOrThrow(GlobPattern.compileResult(source, options));

describe("GlobPattern.GlobPattern.options", () => {
	it.effect("is the options instance the pattern was compiled with", () =>
		Effect.gen(function* () {
			const options = GlobPattern.Options.make({ dot: true, nocase: true });
			assert.strictEqual(compiled("*.ts", options).options, options);
			assert.strictEqual((yield* GlobPattern.compile("*.ts", options)).options, options);
		}),
	);

	it("is empty for a pattern built with no options, by make or by decode", () => {
		const built = [
			compiled("*.ts"),
			GlobPattern.GlobPattern.make({ source: "*.ts" }),
			Schema.decodeUnknownSync(GlobPattern.FromString)("*.ts"),
		];
		for (const pattern of built) assert.deepStrictEqual({ ...pattern.options }, {});
	});
});

describe("GlobPattern.GlobPattern.key", () => {
	it("is the source and the kept options, as JSON", () => {
		assert.strictEqual(compiled("src/*.ts").key, '["src/*.ts",{}]');
		assert.strictEqual(
			compiled("src/*.ts", GlobPattern.Options.make({ nocase: true, dot: true })).key,
			'["src/*.ts",{"dot":true,"nocase":true}]',
		);
	});

	it("does not depend on the order the options were written in", () => {
		const a = compiled("*", GlobPattern.Options.make({ dot: true, nocase: true, braceExpandMax: 10 }));
		const b = compiled("*", GlobPattern.Options.make({ braceExpandMax: 10, nocase: true, dot: true }));
		assert.strictEqual(a.key, b.key);
	});

	it("drops an option spelled at its default", () => {
		const plain = compiled("*").key;
		const defaults = GlobPattern.Options.make({
			dot: false,
			nocase: false,
			nobrace: false,
			optimizationLevel: 1,
			braceExpandMax: 100_000,
			maxGlobstarRecursion: 200,
			maxExtglobRecursion: 5,
			platform: "linux",
			windowsNoMagicRoot: true,
		});
		assert.strictEqual(compiled("*", defaults).key, plain);
		assert.strictEqual(GlobPattern.GlobPattern.make({ source: "*" }).key, plain);
	});

	it("keeps every option that changes the matcher", () => {
		const plain = compiled("*").key;
		const changed = [
			GlobPattern.Options.make({ dot: true }),
			GlobPattern.Options.make({ optimizationLevel: 2 }),
			GlobPattern.Options.make({ braceExpandMax: 100 }),
			GlobPattern.Options.make({ maxGlobstarRecursion: 50 }),
			GlobPattern.Options.make({ platform: "win32" }),
		];
		const keys = changed.map((options) => compiled("*", options).key);
		for (const key of keys) assert.notStrictEqual(key, plain);
		assert.strictEqual(new Set(keys).size, keys.length);
		assert.notStrictEqual(compiled("a").key, compiled("b").key);
	});

	it("reads windowsNoMagicRoot on win32 against its nocase default", () => {
		const win = (options: Omit<typeof GlobPattern.Options.Type, "platform">) =>
			compiled("C:/*", GlobPattern.Options.make({ platform: "win32", ...options })).key;
		assert.strictEqual(win({ nocase: true, windowsNoMagicRoot: true }), win({ nocase: true }));
		assert.notStrictEqual(win({ nocase: true, windowsNoMagicRoot: false }), win({ nocase: true }));
		assert.strictEqual(win({ windowsNoMagicRoot: false }), win({}));
		assert.notStrictEqual(win({ windowsNoMagicRoot: true }), win({}));
	});

	it("is a usable Map key across separately compiled patterns", () => {
		const cache = new Map<string, GlobPattern.GlobPattern>();
		const first = compiled("**/*.md", GlobPattern.Options.make({ dot: true }));
		cache.set(first.key, first);
		const again = compiled("**/*.md", GlobPattern.Options.make({ dot: true, nonegate: false }));
		assert.strictEqual(cache.get(again.key), first);
	});
});
