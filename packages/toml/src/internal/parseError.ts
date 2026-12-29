// The parse error and its making from an engine throw. The class sits here,
// behind Toml.ts, because `Toml`, `TomlDocument` and `TomlVisitor` all fail
// with it through `toParseError`, which is not public.

import * as Schema from "effect/Schema";
import { isRawTomlError } from "./diagnostics.js";
import { isGuardExceeded } from "./limits.js";
import type { DescribeOptions } from "./tomlDiagnostic.js";
import { TomlDiagnostic, fromRaw } from "./tomlDiagnostic.js";

/**
 * Parse failure: the {@link TomlDiagnostic.TomlDiagnostic} entries describing why the
 * document was rejected (first violation wins, so there is one today; the
 * array shape matches `@effected/yaml`'s aggregate contract). Raised by
 * {@link Toml.parse} and the decode direction of the schema factories.
 *
 * @remarks
 * The `message` renders the first diagnostic's position 1-based
 * (`line + 1:character + 1`) for human readers — a CLI printing this string
 * shows the line/column a person counts in their editor. The structured
 * {@link TomlDiagnostic.TomlDiagnostic} `line`/`character` fields stay 0-based (LSP
 * convention); the offset applies to the rendered message only.
 *
 * The `message` can quote the source: an invalid value, a number, a key. A
 * caller that parsed a file it did not choose, and reports the failure to a
 * person, an agent or a log, reports {@link Toml.TomlParseError.describe} with
 * `{ content: false }` instead. The error itself still carries the quoted text
 * in `message` and `diagnostics`, so print the described string, not the
 * error. The schema factories fold the `message` into their `SchemaError`, so
 * parse such a file with {@link Toml.parse} and decode the value after.
 *
 * @public
 */
export class TomlParseError extends Schema.TaggedError<TomlParseError>()("TomlParseError", {
	diagnostics: Schema.Array(TomlDiagnostic),
}) {
	override get message(): string {
		return this.describe();
	}

	/**
	 * The failure as one line: the `message`, or with `content: false` the
	 * same line cut to the code and the 1-based position, which quotes nothing
	 * of the source.
	 *
	 * @example
	 * ```ts
	 * import { Toml } from "@effected/toml";
	 * import { Effect } from "effect";
	 *
	 * const program = Toml.parse("API_TOKEN = sk-live-ABCDEF123456").pipe(
	 *   Effect.catchTag("TomlParseError", (error) => Effect.logError(error.describe({ content: false }))),
	 *   // TOML parse failed with 1 error: InvalidValue at 1:13
	 * );
	 * ```
	 *
	 * @param options - Optional {@link TomlDiagnostic.DescribeOptions}; `content`
	 *   defaults to `true`, which is the `message`.
	 * @returns The rendered line.
	 */
	describe(options?: DescribeOptions): string {
		const count = this.diagnostics.length;
		const first = this.diagnostics[0];
		const detail = first === undefined ? "" : `: ${first.describe(options)}`;
		return `TOML parse failed with ${count} error${count === 1 ? "" : "s"}${detail}`;
	}
}

/**
 * Materialize an engine throw into the typed {@link Toml.TomlParseError}:
 * `RawTomlError` becomes a positioned diagnostic and a `GuardExceeded` depth
 * trip becomes a `NestingDepthExceeded` diagnostic (never an unhandled
 * defect). Anything else is a genuine defect and rethrows — synchronously to a
 * `Result` caller, and as a `Die` through the `Effect` forms, which evaluate
 * it inside the effect.
 *
 * The one mapping shared by every parse path — `Toml.parse`/`parseResult`,
 * `TomlDocument.parseResult`/`toValueResult` and `TomlVisitor.visit` — so a
 * given input fails identically through each of them.
 *
 * @internal
 */
export const toParseError = (text: string, defect: unknown): TomlParseError => {
	if (isRawTomlError(defect)) {
		return new TomlParseError({ diagnostics: [fromRaw(text, defect.diagnostic)] });
	}
	if (isGuardExceeded(defect)) {
		return new TomlParseError({
			diagnostics: [
				fromRaw(text, {
					code: "NestingDepthExceeded",
					message: defect.message,
					offset: defect.offset,
					length: 0,
				}),
			],
		});
	}
	throw defect;
};
