// Every module's keys, the class identifiers a stored document or an error
// message may hold, and the encoded form of every class, pinned.

import { readFileSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as APIReference from "../src/APIReference.js";
import * as Conformance from "../src/Conformance.js";
import * as CreativeWork from "../src/CreativeWork.js";
import * as Index from "../src/index.js";
import * as JsonLdDocument from "../src/JsonLdDocument.js";
import * as NodeRef from "../src/NodeRef.js";
import * as Organization from "../src/Organization.js";
import * as Person from "../src/Person.js";
import * as SoftwareSourceCode from "../src/SoftwareSourceCode.js";
import * as TechArticle from "../src/TechArticle.js";
import * as Thing from "../src/Thing.js";
import * as Vocabulary from "../src/Vocabulary.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	APIReference,
	Conformance,
	CreativeWork,
	JsonLdDocument,
	NodeRef,
	Organization,
	Person,
	SoftwareSourceCode,
	TechArticle,
	Thing,
	Vocabulary,
};

interface PublicClass {
	// biome-ignore lint/suspicious/noExplicitAny: every class takes its own fields
	new (...args: Array<any>): object;
	readonly identifier: string;
	readonly fields: object;
}

const isClass = (value: unknown): value is PublicClass => typeof value === "function" && "fields" in value;

/** Every schema class the modules export, under its `<Module>.<name>`. */
const classes: ReadonlyArray<readonly [string, PublicClass]> = Object.entries(modules).flatMap(([module, members]) =>
	Object.entries(members).flatMap(([name, value]) => (isClass(value) ? [[`${module}.${name}`, value] as const] : [])),
);

describe("the module surfaces", () => {
	it("each node module of one concept exports its class", () => {
		for (const name of ["APIReference", "Organization", "Person", "SoftwareSourceCode"] as const) {
			assert.deepStrictEqual(keys(modules[name]), [name]);
		}
	});

	it("the modules with a shared field record export it as Fields", () => {
		assert.deepStrictEqual(keys(CreativeWork), ["CreativeWork", "Fields"]);
		assert.deepStrictEqual(keys(TechArticle), ["Fields", "TechArticle"]);
		assert.deepStrictEqual(keys(Thing), ["Fields"]);
	});

	it("the document, the reference and the conformance modules export their functions beside their classes", () => {
		assert.deepStrictEqual(keys(JsonLdDocument), [
			"ConflictingTermError",
			"DuplicateNodeIdError",
			"JsonLdDocument",
			"Node",
			"build",
			"buildResult",
		]);
		assert.deepStrictEqual(keys(NodeRef), [
			"InvalidNodeIdError",
			"NodeId",
			"NodeRef",
			"isValidId",
			"to",
			"toChecked",
			"toCheckedResult",
		]);
		assert.deepStrictEqual(keys(Conformance), [
			"DanglingReference",
			"DeprecatedProperty",
			"DeprecatedType",
			"Issue",
			"NonConformantGraphError",
			"PropertyNotOnType",
			"TermKind",
			"UnknownTerm",
			"check",
			"validate",
			"validateResult",
		]);
		assert.deepStrictEqual(keys(Vocabulary), [
			"VERSION",
			"ancestorsOf",
			"hasProperty",
			"hasType",
			"isPropertyOn",
			"propertiesOf",
			"supersededBy",
		]);
	});

	it("the index lists the eleven modules", () => {
		assert.deepStrictEqual(keys(Index), keys(modules));
		const listed = new Map<string, object>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
	});

	it("no class keeps a static that is now an export of its module", () => {
		for (const member of ["build", "buildResult"]) {
			assert.isFalse(Object.hasOwn(JsonLdDocument.JsonLdDocument, member), member);
		}
		for (const member of ["isValidId", "to", "toChecked", "toCheckedResult"]) {
			assert.isFalse(Object.hasOwn(NodeRef.NodeRef, member), member);
		}
	});

	it("an error is one class whichever way it is reached", () => {
		const failure = Result.getFailure(JsonLdDocument.buildResult([Person.Person.make({ "@id": "has space" })]));
		assert.isTrue(failure._tag === "Some" && failure.value instanceof Index.NodeRef.InvalidNodeIdError);
		assert.strictEqual(Index.Conformance.NonConformantGraphError, Conformance.NonConformantGraphError);
	});

	it.effect("the Effect and the Result form fail alike", () =>
		Effect.gen(function* () {
			const nodes = [Person.Person.make({ "@id": "#a" }), Person.Person.make({ "@id": "#a" })];
			const error = yield* Effect.flip(JsonLdDocument.build(nodes));
			assert.deepStrictEqual(JsonLdDocument.buildResult(nodes), Result.fail(error));
			assert.instanceOf(error, JsonLdDocument.DuplicateNodeIdError);
		}),
	);
});

/** What `Schema.Class` was given as its name: an error message holds it, and a stored schema may. */
const IDENTIFIERS: Readonly<Record<string, string>> = {
	"APIReference.APIReference": "APIReference",
	"Conformance.DanglingReference": "DanglingReference",
	"Conformance.DeprecatedProperty": "DeprecatedProperty",
	"Conformance.DeprecatedType": "DeprecatedType",
	"Conformance.NonConformantGraphError": "NonConformantGraphError",
	"Conformance.PropertyNotOnType": "PropertyNotOnType",
	"Conformance.UnknownTerm": "UnknownTerm",
	"CreativeWork.CreativeWork": "CreativeWork",
	"JsonLdDocument.ConflictingTermError": "ConflictingTermError",
	"JsonLdDocument.DuplicateNodeIdError": "DuplicateNodeIdError",
	"JsonLdDocument.JsonLdDocument": "JsonLdDocument",
	"NodeRef.InvalidNodeIdError": "InvalidNodeIdError",
	"NodeRef.NodeRef": "NodeRef",
	"Organization.Organization": "Organization",
	"Person.Person": "Person",
	"SoftwareSourceCode.SoftwareSourceCode": "SoftwareSourceCode",
	"TechArticle.TechArticle": "TechArticle",
};

/** One encoded instance of each class by its identifier, and the message of each that has one: see `fixtures/README.md`. */
const stored = JSON.parse(readFileSync(new URL("./fixtures/encoded-classes.json", import.meta.url), "utf8")) as {
	readonly classes: Readonly<Record<string, unknown>>;
	readonly messages: Readonly<Record<string, string>>;
};

describe("the schema classes", () => {
	it("keep every identifier", () => {
		assert.deepStrictEqual(Object.fromEntries(classes.map(([name, Class]) => [name, Class.identifier])), IDENTIFIERS);
	});

	it("each have a stored document", () => {
		assert.deepStrictEqual(keys(stored.classes), classes.map(([, Class]) => Class.identifier).sort());
	});

	for (const [name, Class] of classes) {
		it(`${name} decodes its stored document, encodes it back unchanged and says the same`, () => {
			const document = stored.classes[Class.identifier];
			const codec = Schema.toCodecJson(Class as unknown as Schema.Codec<object, unknown>);
			const decoded = Schema.decodeUnknownSync(codec)(document);
			assert.instanceOf(decoded, Class);
			assert.deepStrictEqual(Schema.encodeUnknownSync(codec)(decoded), document);
			const message = (decoded as { readonly message?: string }).message;
			assert.strictEqual(message, stored.messages[Class.identifier]);
		});
	}
});
