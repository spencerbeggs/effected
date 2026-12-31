// The dialect each document was parsed with, for an operation that has to read
// a piece of its source again. A side table rather than a field, as the line
// index of MarkdownDocument.ts is: it is no part of the document's schema, its
// equality or its encoded form. Keyed by `object`, so that this file does not
// import a public module.

import type { Dialect } from "./parsePass.js";
import { dialectOf } from "./parsePass.js";

const dialects = new WeakMap<object, Dialect>();

/** Record the dialect `document` was parsed with. */
export const recordDialect = (document: object, dialect: Dialect): void => {
	dialects.set(document, dialect);
};

/** The dialect `document` was parsed with, or the parse's default for one that was built or decoded. */
export const dialectOfDocument = (document: object): Dialect => dialects.get(document) ?? dialectOf();
