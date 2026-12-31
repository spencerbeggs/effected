// The options each document was parsed with, for an operation that has to read
// a piece of its source again. A side table rather than a field, as the line
// index of MarkdownDocument.ts is: it is no part of the document's schema, its
// equality or its encoded form. Keyed by `object`, so that this file does not
// import a public module.

import type { Dialect } from "./parsePass.js";
import { ParseOptions, dialectOf } from "./parsePass.js";

const recorded = new WeakMap<object, ParseOptions>();

/** Record the options `document` was parsed with. */
export const recordParseOptions = (document: object, options: ParseOptions | undefined): void => {
	recorded.set(document, options ?? ParseOptions.make({}));
};

/** The options `document` was parsed with, or `undefined` for one that was built or decoded. */
export const parseOptionsOfDocument = (document: object): ParseOptions | undefined => recorded.get(document);

/** The dialect `document` was parsed with, or the parse's default for one that was built or decoded. */
export const dialectOfDocument = (document: object): Dialect => dialectOf(parseOptionsOfDocument(document));
