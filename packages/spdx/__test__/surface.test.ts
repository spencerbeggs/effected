import { assert, describe, it } from "@effect/vitest";
import * as Index from "../src/index.js";
import * as License from "../src/License.js";
import * as LicenseException from "../src/LicenseException.js";
import * as SpdxExpression from "../src/SpdxExpression.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("License exports its class, its catalog, the predicates, the parses, make and the error", () => {
		assert.deepStrictEqual(keys(License), [
			"InvalidSpdxExpressionError",
			"License",
			"catalog",
			"isDeprecatedId",
			"isKnownId",
			"isLicenseRef",
			"make",
			"parse",
			"parseResult",
		]);
	});

	it("LicenseException exports its class, its catalog, the predicates, the parses and make", () => {
		assert.deepStrictEqual(keys(LicenseException), [
			"LicenseException",
			"catalog",
			"isDeprecatedId",
			"isKnownId",
			"make",
			"parse",
			"parseResult",
		]);
	});

	it("SpdxExpression exports the node classes, the union, the codec, the parses and the readers", () => {
		assert.deepStrictEqual(keys(SpdxExpression), [
			"AndNode",
			"FromString",
			"LicenseNode",
			"LicenseRefNode",
			"OrNode",
			"SpdxExpression",
			"WithExceptionNode",
			"isValid",
			"licensesOf",
			"parse",
			"parseResult",
			"primaryLicense",
		]);
	});

	it("the index lists the three modules", () => {
		assert.deepStrictEqual(keys(Index), ["License", "LicenseException", "SpdxExpression"]);
		assert.strictEqual(Index.License, License);
		assert.strictEqual(Index.LicenseException, LicenseException);
		assert.strictEqual(Index.SpdxExpression, SpdxExpression);
	});

	it("keeps every class identifier and tag", () => {
		assert.strictEqual(License.License.identifier, "License");
		assert.strictEqual(License.InvalidSpdxExpressionError.identifier, "InvalidSpdxExpressionError");
		assert.strictEqual(new License.InvalidSpdxExpressionError({ input: "x" })._tag, "InvalidSpdxExpressionError");
		assert.strictEqual(LicenseException.LicenseException.identifier, "LicenseException");
		assert.strictEqual(SpdxExpression.LicenseNode.identifier, "License");
		assert.strictEqual(SpdxExpression.LicenseRefNode.identifier, "LicenseRef");
		assert.strictEqual(SpdxExpression.WithExceptionNode.identifier, "WithException");
		assert.strictEqual(SpdxExpression.AndNode.identifier, "And");
		assert.strictEqual(SpdxExpression.OrNode.identifier, "Or");
	});

	it("make takes the deprecation flag by name and defaults it to false", () => {
		assert.strictEqual(License.make("MIT").deprecated, false);
		assert.strictEqual(License.make("GPL-3.0", { deprecated: true }).deprecated, true);
		assert.strictEqual(LicenseException.make("Classpath-exception-2.0").deprecated, false);
		assert.strictEqual(LicenseException.make("Nokia-Qt-exception-1.1", { deprecated: true }).deprecated, true);
	});
});
