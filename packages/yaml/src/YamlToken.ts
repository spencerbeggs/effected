/**
 * The positioned token, and YAML text as an array or a lazy `Stream` of them, for lint- and editor-class consumers.
 *
 * Tokenizing never fails on malformed input: a lexical error arrives as an `"error"`-kind token.
 *
 * @packageDocumentation
 */

import * as LineIndex from "@effected/source/LineIndex";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import type { YamlParseError } from "./internal/yamlError.js";
import type { YamlToken } from "./internal/yamlToken.js";
import { tokensOf } from "./internal/yamlToken.js";

export { Kind, YamlToken } from "./internal/yamlToken.js";

/**
 * Tokenize YAML text into the full positioned token array — the sync
 * `Result` primitive (tokenizing is a pure batch transform; the
 * {@link YamlToken.stream} form is derived from this one).
 *
 * @remarks
 * The failure channel is **reserved** for input-hardening guards and never
 * fires today: the lexer is total, and lexical errors surface as
 * `"error"`-kind tokens **in the success array** so that linting can run
 * on malformed input — the `parse-validity` lint rule exists precisely for
 * documents that do not parse. Do not "fix" this function to fail on
 * `"error"` tokens; that would make malformed documents unlintable.
 *
 * @example
 * ```ts
 * import { YamlToken } from "@effected/yaml";
 * import { Result } from "effect";
 *
 * const result = YamlToken.tokenizeResult("a: 1\n");
 * if (Result.isSuccess(result)) {
 *   result.success.map((t) => t.kind); // ["scalar", "block-map-start", ...]
 * }
 * ```
 *
 * @param text - The YAML source to tokenize.
 * @returns A `Result` succeeding with every token in source order.
 *
 * @public
 */
export function tokenizeResult(text: string): Result.Result<ReadonlyArray<YamlToken>, YamlParseError> {
	return Result.succeed(tokensOf(LineIndex.make(text)));
}

/**
 * Tokenize YAML text as a lazy `Stream` of tokens — the derived form of
 * {@link YamlToken.tokenizeResult} for genuinely incremental (SAX-style)
 * consumers, parallel to `YamlVisitor.visit`.
 *
 * @remarks
 * Derived from the sync primitive, so it shares its contract: lexical
 * errors arrive as `"error"`-kind tokens in the stream, never as a stream
 * failure. (The primitive's reserved failure channel would surface as a
 * defect here; it never fires today.)
 *
 * @public
 */
export function stream(text: string): Stream.Stream<YamlToken> {
	return Stream.suspend(() =>
		Result.match(tokenizeResult(text), {
			onSuccess: (tokens) => Stream.fromIterable(tokens),
			onFailure: (error) => Stream.die(error),
		}),
	);
}
