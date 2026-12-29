/**
 * The JSONC AST: the node `Jsonc.parseTree` builds, its type vocabulary, and the path that names a place in a document.
 *
 * A node carries no parent pointer, because a circular reference would break structural equality, serialization and
 * Schema encode and decode. Its navigation methods answer an `Option`, never a "not found" error.
 *
 * @packageDocumentation
 */

export type { Path, Segment } from "./internal/node.js";
export { JsoncNode, Type } from "./internal/node.js";
