// @module-tag e2e
/**
 * Format properties over the full yaml-test-suite corpus.
 *
 * The conformance harness (yaml-test-suite.e2e.test.ts) is parse-side: it
 * validates parse success/failure, JSON equivalence and canonical output. It
 * never runs the FORMAT path, so a format-round-trip defect — the keep-chomp
 * scalar that grew a newline on every pass, the original P0's write side, the
 * %TAG orphaning — is invisible to it by construction. These two properties
 * close that gap over the same corpus:
 *
 *   1. IDEMPOTENCE: formatToString(formatToString(x)) === formatToString(x).
 *      `format` is pure and total (refusal returns the input byte-identical),
 *      so this property is well-defined for EVERY input, valid or malformed.
 *   2. MEANING PRESERVATION: when x parses, formatToString(x) must parse to
 *      the same value stream. A parse failure on the formatted output of a
 *      parseable input is corruption and fails outright.
 *
 * Both run as aggregate assertions (one loop per property) so the corpus adds
 * two tests, not two-per-case, and a failure lists every offending case id.
 */

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../../src/Yaml.js";
import * as YamlDocument from "../../src/YamlDocument.js";
import * as YamlFormat from "../../src/YamlFormat.js";
import { loadAllTestCases } from "./support/suite.js";

const allCases = loadAllTestCases();

/**
 * The values of a stream, or `undefined` when it does not parse. A document
 * with a mapping or a sequence as a key has no plain value, so its nodes'
 * total reading stands in: the formatter must keep such a document too.
 */
function meaning(text: string): ReadonlyArray<unknown> | undefined {
	const values = Yaml.parseAllResult(text);
	if (Result.isSuccess(values)) return values.success;
	if (values.failure.diagnostics.some((d) => d.code !== "CollectionKey")) return undefined;
	return Result.getOrThrow(YamlDocument.parseAllResult(text)).map((d) => d.toValue());
}

/** Deep comparison that treats NaN as equal to itself (parity with the conformance harness). */
function deepEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) {
		return true;
	}
	if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
	if (Array.isArray(a) && Array.isArray(b)) {
		if (a.length !== b.length) return false;
		return a.every((v, i) => deepEqual(v, b[i]));
	}
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	const keysA = Object.keys(a as Record<string, unknown>);
	const keysB = Object.keys(b as Record<string, unknown>);
	if (keysA.length !== keysB.length) return false;
	return keysA.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

describe("format properties over the yaml-test-suite corpus", () => {
	it("format is idempotent on every corpus input", () => {
		const failures: string[] = [];
		for (const tc of allCases) {
			const once = YamlFormat.formatToString(tc.yaml);
			const twice = YamlFormat.formatToString(once);
			if (twice !== once) failures.push(tc.id);
		}
		assert.deepStrictEqual(failures, []);
	});

	it("format preserves meaning on every parseable corpus input", () => {
		const failures: string[] = [];
		for (const tc of allCases) {
			const before = meaning(tc.yaml);
			if (before === undefined) continue; // unparseable input — idempotence above still covers it
			const formatted = YamlFormat.formatToString(tc.yaml);
			const after = meaning(formatted);
			if (after === undefined || !deepEqual(after, before)) {
				failures.push(tc.id);
			}
		}
		assert.deepStrictEqual(failures, []);
	});
});
