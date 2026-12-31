/**
 * The conformance corpora as documents to edit, and an arbitrary that joins examples of them into larger ones, so that
 * blocks meet neighbours no single example gives them.
 */

import { Arbitrary, Schema } from "effect";
import { loadGfmExtensionsExamples, loadGfmSpecExtensionExamples, loadSpecExamples } from "./corpus.js";

/** The markdown of every vendored CommonMark and GFM example. */
export const corpus: ReadonlyArray<string> = [
	...loadSpecExamples(),
	...loadGfmSpecExtensionExamples(),
	...loadGfmExtensionsExamples(),
].map((example) => example.markdown);

const Index = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: corpus.length - 1 }));

const Join = Schema.Tuple([
	Schema.Array(Index).check(Schema.isBetweenLength(2, 5)),
	Schema.Literals(["\n", "\n\n", "\n# H\n", "\n\nH\n--\n"]),
	Schema.Literals(["\n", "\r\n", "\r"]),
	Schema.Boolean,
]);

/** Which examples to join, with what between them, the line ending, and whether the text ends in one. */
export type Join = typeof Join.Type;

/** Random joins of corpus examples. */
export const joins = Arbitrary.schema(Join);

/** The document a {@link Join} describes. */
export const joinExamples = ([indexes, joiner, lineEnding, final]: Join): string => {
	const text = indexes.map((index) => (corpus[index] ?? "").replace(/\n$/, "")).join(joiner) + (final ? "\n" : "");
	return text.replace(/\r\n|\r|\n/g, lineEnding);
};
