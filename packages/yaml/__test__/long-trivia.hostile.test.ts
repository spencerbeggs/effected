// @module-tag hostile
// How reading a long run of blank and comment lines grows with the run: each
// line is read once, wherever in the document the run stands.
// `long-trivia.test.ts` holds what such a document reads as.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import { PLACES, RUNS } from "./support/long-trivia.js";

/** Whether both readers read the text. */
const reads = (text: string): boolean =>
	Result.isSuccess(Yaml.parseResult(text)) && Result.isSuccess(YamlDocument.parseResult(text));

describe("a long run of blank and comment lines", () => {
	for (const [place, put] of PLACES) {
		it(`is read in linear time ${place}`, () => {
			for (const [run, build] of RUNS) {
				assert.isTrue(reads(put(build(200_000))), run);
				Growth.assertOrder(
					(lines) => {
						const text = put(build(lines));
						return () => reads(text);
					},
					{ from: 5000, order: 1, label: `${run} ${place}` },
				);
			}
		});
	}
});
