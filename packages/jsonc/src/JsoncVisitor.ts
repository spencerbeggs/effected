/**
 * A lazy `Stream` of typed events over JSONC text (objects, properties, values, separators, comments and recovered
 * errors) that builds no AST, so a consumer can stop early with `Stream.take`.
 *
 * Malformed input arrives as `Error` events inside the union, so the stream cannot fail. There is no collecting
 * variant: `Stream.filter` with `Stream.runCollect` covers it.
 *
 * @packageDocumentation
 */

import * as Data from "effect/Data";
import * as Stream from "effect/Stream";
import { MAX_NESTING_DEPTH } from "./internal/limits.js";
import type { Path, Segment } from "./internal/node.js";
import { scanErrorToCode } from "./internal/parser.js";
import type { SyntaxKind } from "./internal/scanner.js";
import { createScanner } from "./internal/scanner.js";
import type { SkipCursor } from "./internal/skip.js";
import { skipBalancedValue } from "./internal/skip.js";
import type * as Jsonc from "./Jsonc.js";

/**
 * The discriminated union of JSONC visitor events. Every variant carries
 * `offset` and `length`; `ObjectBegin`, `ArrayBegin`, `ObjectProperty` and
 * `LiteralValue` also carry `path` context (the location being entered).
 *
 * - `ObjectBegin` / `ObjectEnd` — an object's opening `{` / closing `}`.
 * - `ObjectProperty` — an object key, ahead of its value; `property` is the
 *   key string.
 * - `ArrayBegin` / `ArrayEnd` — an array's opening `[` / closing `]`.
 * - `LiteralValue` — a scalar value (`string`/`number`/`boolean`/`null`);
 *   `value` is the decoded JS value.
 * - `Separator` — a `,` or `:` token; `character` is which one.
 * - `Comment` — a line or block comment span.
 * - `Error` — a recovered parse error; `code` is its `Jsonc.ParseErrorCode`.
 *
 * @public
 */
export type Event = Data.TaggedEnum<{
	ObjectBegin: { readonly offset: number; readonly length: number; readonly path: Path };
	ObjectEnd: { readonly offset: number; readonly length: number };
	ObjectProperty: {
		readonly property: string;
		readonly offset: number;
		readonly length: number;
		readonly path: Path;
	};
	ArrayBegin: { readonly offset: number; readonly length: number; readonly path: Path };
	ArrayEnd: { readonly offset: number; readonly length: number };
	LiteralValue: { readonly value: unknown; readonly offset: number; readonly length: number; readonly path: Path };
	Separator: { readonly character: string; readonly offset: number; readonly length: number };
	Comment: { readonly offset: number; readonly length: number };
	Error: { readonly code: Jsonc.ParseErrorCode; readonly offset: number; readonly length: number };
}>;

/**
 * Constructors and matchers for the `JsoncVisitor.Event` union (e.g.
 * `JsoncVisitor.Event.ObjectBegin({ offset, length, path })`,
 * `JsoncVisitor.Event.$is("LiteralValue")`).
 *
 * @public
 */
export const Event = Data.taggedEnum<Event>();

/**
 * Create a lazy `Stream` of `JsoncVisitor.Event` from JSONC text. Events
 * are produced on demand, so combining with `Stream.take` allows efficient
 * partial scans of large documents.
 *
 * @example
 * ```ts
 * import { JsoncVisitor } from "@effected/jsonc";
 * import { Effect, Stream } from "effect";
 *
 * const keys = JsoncVisitor.visit('{ "a": 1, "b": 2 }').pipe(
 *   Stream.filter(JsoncVisitor.Event.$is("ObjectProperty")),
 *   Stream.map((event) => event.property),
 *   Stream.runCollect,
 * );
 * // Effect.runSync(keys) // => ["a", "b"]
 * ```
 *
 * @param text - The JSONC source to visit.
 * @param options - Optional {@link Jsonc.ParseOptions}; only comment handling
 *   is consulted.
 * @returns A lazy `Stream` of `JsoncVisitor.Event`, infallible at the type
 *   level — malformed input surfaces as in-band `Error` events rather than
 *   failing the stream.
 *
 * @public
 */
export function visit(text: string, options?: Jsonc.ParseOptions): Stream.Stream<Event> {
	return Stream.fromIterable(visitGen(text, options?.disallowComments ?? false));
}

function* visitGen(text: string, disallowComments: boolean): Generator<Event> {
	const scanner = createScanner(text, false);
	const path: Array<Segment> = [];
	// Current collection-nesting depth. Deeply-nested input would otherwise
	// overflow the stack via visitObject/visitArray recursion — a defect when the
	// stream is pulled. At the cap the visitor emits one in-band Error event and
	// skips the over-deep subtree iteratively (see MAX_NESTING_DEPTH).
	let depth = 0;

	// Cursor adapter for the shared iterative bracket-balance skip (see
	// internal/skip.ts). `advance` is the raw scanner.scan — not the
	// event-emitting scanNext — so nothing is emitted while a too-deep
	// container is consumed.
	const skipCursor: SkipCursor = {
		getToken: () => scanner.getToken(),
		advance: () => {
			scanner.scan();
		},
		tokenStart: () => scanner.getTokenOffset(),
		tokenEnd: () => scanner.getTokenOffset() + scanner.getTokenLength(),
	};

	// Consume a balanced container (current token is its opener) — never
	// recursing, never emitting.
	function skipDeepContainer(): void {
		skipBalancedValue(skipCursor);
	}

	function* scanNext(): Generator<Event, SyntaxKind> {
		for (;;) {
			const t = scanner.scan();

			const code = scanErrorToCode(scanner.getTokenError());
			if (code !== undefined) {
				yield Event.Error({
					code,
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
			}

			switch (t) {
				case "LineComment":
				case "BlockComment":
					if (disallowComments) {
						yield Event.Error({
							code: "InvalidCommentToken",
							offset: scanner.getTokenOffset(),
							length: scanner.getTokenLength(),
						});
					} else {
						yield Event.Comment({
							offset: scanner.getTokenOffset(),
							length: scanner.getTokenLength(),
						});
					}
					break;
				case "Trivia":
				case "LineBreak":
					break;
				default:
					return t;
			}
		}
	}

	function literalValue(kind: SyntaxKind, tokenValue: string): unknown {
		switch (kind) {
			case "String":
				return tokenValue;
			case "Number":
				return Number.parseFloat(tokenValue);
			case "True":
				return true;
			case "False":
				return false;
			case "Null":
				return null;
			default:
				return undefined;
		}
	}

	function* visitValue(): Generator<Event, boolean> {
		const t = scanner.getToken();
		switch (t) {
			case "OpenBrace": {
				if (depth >= MAX_NESTING_DEPTH) {
					yield Event.Error({
						code: "NestingDepthExceeded",
						offset: scanner.getTokenOffset(),
						length: scanner.getTokenLength(),
					});
					skipDeepContainer();
					return false;
				}
				depth++;
				try {
					return yield* visitObject();
				} finally {
					depth--;
				}
			}
			case "OpenBracket": {
				if (depth >= MAX_NESTING_DEPTH) {
					yield Event.Error({
						code: "NestingDepthExceeded",
						offset: scanner.getTokenOffset(),
						length: scanner.getTokenLength(),
					});
					skipDeepContainer();
					return false;
				}
				depth++;
				try {
					return yield* visitArray();
				} finally {
					depth--;
				}
			}
			case "String":
			case "Number":
			case "True":
			case "False":
			case "Null":
				yield Event.LiteralValue({
					value: literalValue(t, scanner.getTokenValue()),
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
					path: [...path],
				});
				yield* scanNext();
				return true;
			default: {
				yield Event.Error({
					code: "ValueExpected",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
				// Consume the offending token so recovery always makes progress —
				// leaving it in place loops forever on inputs like `[bad]`. Container
				// closers stay put so the enclosing visit can close normally.
				if (t !== "CloseBrace" && t !== "CloseBracket" && t !== "EOF") {
					yield* scanNext();
				}
				return false;
			}
		}
	}

	function* visitObject(): Generator<Event, boolean> {
		yield Event.ObjectBegin({
			offset: scanner.getTokenOffset(),
			length: scanner.getTokenLength(),
			path: [...path],
		});

		yield* scanNext(); // skip {
		let needsComma = false;

		while (scanner.getToken() !== "CloseBrace" && scanner.getToken() !== "EOF") {
			if (scanner.getToken() === "Comma") {
				yield Event.Separator({
					character: ",",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
				yield* scanNext();
				if (scanner.getToken() === "CloseBrace") {
					break; // trailing comma
				}
			} else if (needsComma) {
				yield Event.Error({
					code: "CommaExpected",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
			}

			if (scanner.getToken() !== "String") {
				yield Event.Error({
					code: "PropertyNameExpected",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
				yield* scanNext();
				continue;
			}

			const key = scanner.getTokenValue();
			yield Event.ObjectProperty({
				property: key,
				offset: scanner.getTokenOffset(),
				length: scanner.getTokenLength(),
				path: [...path],
			});
			path.push(key);

			yield* scanNext(); // skip key
			if (scanner.getToken() === "Colon") {
				yield Event.Separator({
					character: ":",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
				yield* scanNext(); // skip colon
			} else {
				yield Event.Error({
					code: "ColonExpected",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
			}

			yield* visitValue();
			path.pop();
			needsComma = true;
		}

		if (scanner.getToken() === "CloseBrace") {
			yield Event.ObjectEnd({
				offset: scanner.getTokenOffset(),
				length: scanner.getTokenLength(),
			});
			yield* scanNext();
		} else {
			yield Event.Error({
				code: "CloseBraceExpected",
				offset: scanner.getTokenOffset(),
				length: scanner.getTokenLength(),
			});
		}

		return true;
	}

	function* visitArray(): Generator<Event, boolean> {
		yield Event.ArrayBegin({
			offset: scanner.getTokenOffset(),
			length: scanner.getTokenLength(),
			path: [...path],
		});

		yield* scanNext(); // skip [
		let index = 0;
		let needsComma = false;

		while (scanner.getToken() !== "CloseBracket" && scanner.getToken() !== "EOF") {
			if (scanner.getToken() === "Comma") {
				yield Event.Separator({
					character: ",",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
				yield* scanNext();
				if (scanner.getToken() === "CloseBracket") {
					break; // trailing comma
				}
			} else if (needsComma) {
				yield Event.Error({
					code: "CommaExpected",
					offset: scanner.getTokenOffset(),
					length: scanner.getTokenLength(),
				});
			}

			path.push(index);
			yield* visitValue();
			path.pop();
			index++;
			needsComma = true;
		}

		if (scanner.getToken() === "CloseBracket") {
			yield Event.ArrayEnd({
				offset: scanner.getTokenOffset(),
				length: scanner.getTokenLength(),
			});
			yield* scanNext();
		} else {
			yield Event.Error({
				code: "CloseBracketExpected",
				offset: scanner.getTokenOffset(),
				length: scanner.getTokenLength(),
			});
		}

		return true;
	}

	yield* scanNext();
	if (scanner.getToken() !== "EOF") {
		yield* visitValue();
		if (scanner.getToken() !== "EOF") {
			yield Event.Error({
				code: "EndOfFileExpected",
				offset: scanner.getTokenOffset(),
				length: scanner.getTokenLength(),
			});
		}
	}
}
