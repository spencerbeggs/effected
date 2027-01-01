// Every module's keys, and the strings a layer, an error or a stored value may
// hold: the service keys, the class identifiers and the messages, pinned.

import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Audience from "../src/Audience.js";
import * as CiName from "../src/CiName.js";
import * as ColorLevel from "../src/ColorLevel.js";
import * as EnvOverride from "../src/EnvOverride.js";
import * as InnermostAgent from "../src/InnermostAgent.js";
import * as Index from "../src/index.js";
import * as RuntimeEnv from "../src/RuntimeEnv.js";
import * as Sgr from "../src/Sgr.js";
import * as ShellExports from "../src/ShellExports.js";
import * as TerminalEnv from "../src/TerminalEnv.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	Audience,
	CiName,
	ColorLevel,
	EnvOverride,
	InnermostAgent,
	RuntimeEnv,
	Sgr,
	ShellExports,
	TerminalEnv,
};

describe("the module surfaces", () => {
	it("each service module exports its service, its layers and its pure functions", () => {
		assert.deepStrictEqual(keys(Audience), ["Audience", "detect", "layer", "layerTest"]);
		assert.deepStrictEqual(keys(InnermostAgent), ["InnermostAgent", "layer", "layerTest"]);
		assert.deepStrictEqual(keys(RuntimeEnv), [
			"CurrentRuntimeEnv",
			"RuntimeEnv",
			"fromRecord",
			"layer",
			"layerFromEnv",
			"layerTest",
		]);
		assert.deepStrictEqual(keys(TerminalEnv), [
			"TerminalEnv",
			"colorLevel",
			"colorLevelFrom",
			"layer",
			"layerStdio",
			"layerTest",
			"makeCapabilities",
		]);
	});

	it("the function modules export their functions, and ShellExports its two errors", () => {
		assert.deepStrictEqual(keys(EnvOverride), ["read", "readOutcome"]);
		assert.deepStrictEqual(keys(Sgr), ["paint", "strip"]);
		assert.deepStrictEqual(keys(ShellExports), [
			"ShellExportsError",
			"ShellQuoteError",
			"decodeResult",
			"format",
			"parse",
			"parseResult",
			"quoteResult",
			"quoteUnsafe",
		]);
	});

	it("CiName and ColorLevel hold types alone", () => {
		assert.deepStrictEqual(keys(CiName), []);
		assert.deepStrictEqual(keys(ColorLevel), []);
	});

	it("the index lists the nine modules", () => {
		assert.deepStrictEqual(keys(Index), keys(modules));
		const listed = new Map<string, object>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
	});

	it("no class keeps a static that is an export of its module", () => {
		const moved: ReadonlyArray<readonly [object, ReadonlyArray<string>]> = [
			[Audience.Audience, ["detect", "layer", "layerTest"]],
			[InnermostAgent.InnermostAgent, ["layer", "layerTest"]],
			[RuntimeEnv.CurrentRuntimeEnv, ["layer", "layerFrom", "layerTest"]],
			[RuntimeEnv.RuntimeEnv, ["fromRecord"]],
			[TerminalEnv.TerminalEnv, ["capabilities", "colorLevel", "colorLevelFrom", "layer", "layerStdio", "layerTest"]],
		];
		for (const [Class, members] of moved) {
			for (const member of members) assert.isFalse(Object.hasOwn(Class, member), member);
		}
	});
});

describe("the strings that outlive a build", () => {
	it("the services keep every key", () => {
		assert.deepStrictEqual(
			[
				Audience.Audience.key,
				InnermostAgent.InnermostAgent.key,
				RuntimeEnv.CurrentRuntimeEnv.key,
				TerminalEnv.TerminalEnv.key,
			],
			[
				"@effected/env/Audience",
				"@effected/env/InnermostAgent",
				"@effected/env/CurrentRuntimeEnv",
				"@effected/env/TerminalEnv",
			],
		);
	});

	it("the schema classes keep every identifier and tag", () => {
		assert.strictEqual(RuntimeEnv.RuntimeEnv.identifier, "@effected/env/RuntimeEnv");
		assert.strictEqual(ShellExports.ShellExportsError.identifier, "ShellExportsError");
		assert.strictEqual(ShellExports.ShellQuoteError.identifier, "ShellQuoteError");
		const parsed = new ShellExports.ShellExportsError({ line: 2, column: 3, reason: "expansion" });
		assert.strictEqual(parsed._tag, "ShellExportsError");
		assert.strictEqual(parsed.message, "Not a shell export file: expansion at line 2, column 3");
		const nul = new ShellExports.ShellQuoteError({ reason: "nul" });
		assert.strictEqual(nul._tag, "ShellQuoteError");
		assert.strictEqual(nul.message, "Cannot quote a value holding NUL");
	});

	// The prefix is `ShellExports.quote`, not the function's name: a message does not follow a renamed function.
	it("quoteUnsafe keeps the message of each RangeError", () => {
		const messageOf = (value: string): string => {
			try {
				ShellExports.quoteUnsafe(value);
			} catch (error) {
				assert.instanceOf(error, RangeError);
				return error.message;
			}
			return "no error";
		};
		assert.strictEqual(messageOf("a\0b"), "ShellExports.quote: the value holds NUL");
		assert.strictEqual(messageOf("a\uD800"), "ShellExports.quote: the value holds a lone surrogate");
		assert.strictEqual(messageOf("a"), "no error");
	});

	it.effect("the Effect and the Result form of parse fail alike", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(ShellExports.parse("export A=$B"));
			assert.instanceOf(error, ShellExports.ShellExportsError);
			assert.deepStrictEqual(ShellExports.parseResult("export A=$B"), Result.fail(error));
		}),
	);
});
