import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Option } from "effect";
import type { ConfigCodec } from "../src/ConfigCodec.js";
import { ConfigCodecError } from "../src/ConfigCodec.js";
import { ConfigMigration, ConfigMigrationError } from "../src/ConfigMigration.js";
import { EncryptedCodec, EncryptedCodecKey } from "../src/EncryptedCodec.js";
import { JsonCodec } from "../src/JsonCodec.js";
import { JsoncCodec } from "../src/JsoncCodec.js";
import { TomlCodec } from "../src/TomlCodec.js";
import { YamlCodec } from "../src/YamlCodec.js";

const salt = new Uint8Array(16).fill(7);
const key = () => EncryptedCodecKey.fromPassphrase("correct horse battery staple", salt);
const SECRET = "hunter2secret";

/** A codec that parses nothing but passes its raw input to the wrapped codec. */
const passthrough: ConfigCodec = {
	name: "passthrough",
	parse: (raw) => Effect.succeed(raw),
	stringify: (value) => Effect.succeed(String(value)),
};

/** Encrypt `plaintext` as an envelope that decrypts back to exactly that text. */
const envelope = (plaintext: string) => EncryptedCodec(passthrough, key()).stringify(plaintext);

const failure = <E>(exit: Exit.Exit<unknown, E>): E => {
	if (Exit.isSuccess(exit)) return assert.fail("expected the parse to fail");
	const error = Cause.findErrorOption(exit.cause);
	if (Option.isNone(error)) return assert.fail("expected a typed failure");
	return error.value;
};

const assertNoSecret = (exit: Exit.Exit<unknown, unknown>, error: unknown) => {
	assert.notInclude(inspect(error, { depth: Infinity }), SECRET);
	assert.notInclude(JSON.stringify(error), SECRET);
	assert.notInclude(String((error as Error).message), SECRET);
	assert.notInclude(Cause.pretty((exit as Exit.Failure<unknown, unknown>).cause), SECRET);
};

describe("EncryptedCodec keeps decrypted plaintext out of an inner codec's error", () => {
	// `quotes`: whether the inner codec's own error quotes its input. Where it
	// does, that control is what makes the redaction assertion mean something;
	// JSON's does not today, and is checked anyway in case it starts to.
	const cases: ReadonlyArray<readonly [string, ConfigCodec, string, boolean]> = [
		["toml", TomlCodec, `token = ${SECRET}\n`, true],
		["yaml", YamlCodec, `token: "${SECRET}\n  : [\n`, true],
		["jsonc", JsoncCodec, `{"token": ${SECRET}}`, true],
		["json", JsonCodec, `{"token": ${SECRET}}`, false],
	];

	for (const [name, inner, plaintext, quotes] of cases) {
		it.effect(`${name}: the parse error carries no plaintext`, () =>
			Effect.gen(function* () {
				// Control: the inner codec's own error does quote the input, so the
				// assertion below means something.
				if (quotes) {
					const direct = failure(yield* Effect.exit(inner.parse(plaintext)));
					assert.include(inspect(direct, { depth: Infinity }), SECRET, `${name} control must quote its input`);
				}

				const exit = yield* Effect.exit(EncryptedCodec(inner, key()).parse(yield* envelope(plaintext)));
				const error = failure(exit);
				assert.instanceOf(error, ConfigCodecError);
				assert.strictEqual((error as ConfigCodecError).codec, inner.name);
				assert.strictEqual((error as ConfigCodecError).operation, "parse");
				assertNoSecret(exit, error);
			}),
		);
	}

	it.effect("a positioned diagnostic keeps its position without its text", () =>
		Effect.gen(function* () {
			const plaintext = `a = 1\ntoken = ${SECRET}\n`;
			const direct = failure(yield* Effect.exit(TomlCodec.parse(plaintext))) as ConfigCodecError;
			const expected = Option.getOrThrow(direct.diagnostic);

			const error = failure(
				yield* Effect.exit(EncryptedCodec(TomlCodec, key()).parse(yield* envelope(plaintext))),
			) as ConfigCodecError;
			const diagnostic = Option.getOrThrow(error.diagnostic);
			assert.deepStrictEqual(
				{ ...diagnostic, message: undefined },
				{ ...expected, message: undefined },
				"position and code survive",
			);
			assert.strictEqual(diagnostic.message, diagnostic.code);
			assert.strictEqual(error.message, direct.message);
		}),
	);

	it.effect("a migration step's failure carries no plaintext", () =>
		Effect.gen(function* () {
			const migrating = ConfigMigration.make({
				codec: JsonCodec,
				migrations: [
					{
						version: 2,
						name: "explode",
						up: (doc) => Effect.fail(new Error(`cannot migrate ${JSON.stringify(doc)}`)),
					},
				],
			});
			const exit = yield* Effect.exit(
				EncryptedCodec(migrating, key()).parse(yield* envelope(`{"version":1,"token":"${SECRET}"}`)),
			);
			const error = failure(exit);
			assert.instanceOf(error, ConfigMigrationError);
			// Control: the step's own failure quotes the document.
			assert.strictEqual((error as ConfigMigrationError).phase, "apply");
			assert.strictEqual((error as ConfigMigrationError).name, "explode");
			assertNoSecret(exit, error);
		}),
	);
});
