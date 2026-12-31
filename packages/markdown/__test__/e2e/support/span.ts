// Position helpers for hand-built trees.
//
// Every node schema requires a `position`, which is right for a parser (it
// always has one) but noisy for tests that care about shape rather than
// offsets. These helpers keep hand-built fixtures readable.

import * as MarkdownNode from "../../../src/MarkdownNode.js";

/**
 * A single-line span between two offsets. Line and column are synthesized;
 * nothing that consumes a hand-built tree looks at them.
 */
export const span = (startOffset = 0, endOffset = 0): MarkdownNode.Position =>
	MarkdownNode.Position.make({
		start: MarkdownNode.Point.make({ line: 1, column: 1, offset: startOffset }),
		end: MarkdownNode.Point.make({ line: 1, column: 1 + endOffset - startOffset, offset: endOffset }),
	});

/**
 * The same shape as {@link span}, as a plain object — for tests that decode
 * untyped JSON rather than constructing nodes.
 */
export const rawSpan = (startOffset = 0, endOffset = 0) => ({
	start: { line: 1, column: 1, offset: startOffset },
	end: { line: 1, column: 1 + endOffset - startOffset, offset: endOffset },
});
