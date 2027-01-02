import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import * as KeywordFamilies from "../src/KeywordFamilies.js";

describe("KeywordFamilies", () => {
	it("declares the vscode-json-languageservice set by exact name", () => {
		for (const key of [
			"allowTrailingCommas",
			"defaultSnippets",
			"enumDescriptions",
			"markdownDescription",
			"markdownEnumDescriptions",
		]) {
			assert.isTrue(KeywordFamilies.isDeclared(key), key);
		}
		// Exact names: a near-miss is not declared.
		assert.isFalse(KeywordFamilies.isDeclared("markdownDescriptions"));
		assert.isFalse(KeywordFamilies.isDeclared("AllowTrailingCommas"));
	});

	it("declares the taplo, tombi, IntelliJ and x-ai- prefixes", () => {
		for (const key of [
			"x-taplo",
			"x-taplo-info",
			"x-tombi-toml-version",
			"x-tombi-array-values-order",
			"x-tombi-array-values-order-by",
			"x-tombi-table-keys-order",
			"x-tombi-string-formats",
			"x-tombi-additional-key-label",
			"x-intellij-language-injection",
			"x-intellij-html-description",
			"x-intellij-enum-metadata",
			"x-ai-hint",
			"x-ai-",
		]) {
			assert.isTrue(KeywordFamilies.isDeclared(key), key);
		}
	});

	it("does not declare Draft-07 keywords, bare prefixed lookalikes or arbitrary keys", () => {
		for (const key of [
			"type",
			"properties",
			"$ref",
			"x-tombi",
			"x-intellij",
			"x-custom",
			"unevaluatedProperties",
			"x-ai",
			"x-aida-foo",
		]) {
			assert.isFalse(KeywordFamilies.isDeclared(key), key);
		}
	});

	it("names the family of each declared key and none for any other, agreeing with isDeclared", () => {
		const cases: ReadonlyArray<readonly [string, string | undefined]> = [
			["markdownDescription", "vscode"],
			["x-taplo-info", "taplo"],
			["x-tombi-toml-version", "tombi"],
			["x-intellij-html-description", "intellij"],
			["x-ai-hint", "ai"],
			["x-ai", undefined],
			["description", undefined],
			["type", undefined],
		];
		for (const [key, family] of cases) {
			assert.strictEqual(Option.getOrUndefined(KeywordFamilies.familyOf(key)), family, key);
			assert.strictEqual(KeywordFamilies.isDeclared(key), family !== undefined, key);
		}
	});
});
