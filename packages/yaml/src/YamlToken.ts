// The public positioned token stream over the lexer, for lint- and LSP-class
// consumers. The token itself is declared in `internal/yamlToken.ts`.

import * as LineIndex from "@effected/source/LineIndex";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import type { YamlToken } from "./internal/yamlToken.js";
import { tokensOf } from "./internal/yamlToken.js";
import type { YamlParseError } from "./Yaml.js";

export { YamlToken, YamlTokenKind } from "./internal/yamlToken.js";

/**
 * Tokenizes YAML text into positioned tokens, as a complete array or a lazy
 * `Stream`, for lint- and editor-class consumers. Never fails on malformed
 * input: lexical errors arrive as `"error"`-kind tokens. Not instantiable.
 *
 * @public
 */
export class YamlTokens {
	private constructor() {}

	/**
	 * Tokenize YAML text into the full positioned token array — the sync
	 * `Result` primitive (tokenizing is a pure batch transform; the
	 * {@link YamlTokens.stream} form is derived from this one).
	 *
	 * @remarks
	 * The failure channel is **reserved** for input-hardening guards and never
	 * fires today: the lexer is total, and lexical errors surface as
	 * `"error"`-kind tokens **in the success array** so that linting can run
	 * on malformed input — the `parse-validity` lint rule exists precisely for
	 * documents that do not parse. Do not "fix" this method to fail on
	 * `"error"` tokens; that would make malformed documents unlintable.
	 *
	 * @example
	 * ```ts
	 * import { YamlTokens } from "@effected/yaml";
	 * import { Result } from "effect";
	 *
	 * const result = YamlTokens.tokenize("a: 1\n");
	 * if (Result.isSuccess(result)) {
	 *   result.success.map((t) => t.kind); // ["scalar", "block-map-start", ...]
	 * }
	 * ```
	 *
	 * @param text - The YAML source to tokenize.
	 * @returns A `Result` succeeding with every token in source order.
	 */
	static tokenize(text: string): Result.Result<ReadonlyArray<YamlToken>, YamlParseError> {
		return Result.succeed(tokensOf(LineIndex.make(text)));
	}

	/**
	 * Tokenize YAML text as a lazy `Stream` of tokens — the derived form of
	 * {@link YamlTokens.tokenize} for genuinely incremental (SAX-style)
	 * consumers, parallel to `YamlVisitor.visit`.
	 *
	 * @remarks
	 * Derived from the sync primitive, so it shares its contract: lexical
	 * errors arrive as `"error"`-kind tokens in the stream, never as a stream
	 * failure. (The primitive's reserved failure channel would surface as a
	 * defect here; it never fires today.)
	 */
	static stream(text: string): Stream.Stream<YamlToken> {
		return Stream.suspend(() =>
			Result.match(YamlTokens.tokenize(text), {
				onSuccess: (tokens) => Stream.fromIterable(tokens),
				onFailure: (error) => Stream.die(error),
			}),
		);
	}
}
