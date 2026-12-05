// @module-tag hostile
// An LSP server converts every diagnostic of a document through one index. A lookup that rescanned its line would
// make a minified one-line file quadratic in its diagnostics; the checkpoints keep each lookup O(log n), so one build
// plus a lookup per hundred characters stays linear in the text.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import type { LspPositionEncoding } from "../src/index.js";
import { LspPositionIndex } from "../src/index.js";

const ENCODINGS: ReadonlyArray<LspPositionEncoding> = ["utf-8", "utf-16", "utf-32"];

describe("LspPositionIndex on one long line", () => {
	for (const encoding of ENCODINGS) {
		it(`${encoding}: a build plus a lookup per hundred characters grows linearly with the line`, () => {
			Growth.assertOrder(
				(count) => {
					const text = "aé€\u{1F600}".repeat(count);
					return () => {
						const index = LspPositionIndex.make(text, encoding);
						let sum = 0;
						for (let offset = 0; offset < text.length; offset += 100) {
							const position = index.positionAt(offset);
							sum += position.character + index.offsetAt(position);
						}
						return sum;
					};
				},
				{ from: 20_000, order: 1 },
			);
		});
	}
});
