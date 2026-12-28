import { assert, describe, it } from "@effect/vitest";
import type { DeclarationFiles } from "../src/declarations.js";
import { BuiltDeclarations } from "../src/declarations.js";

const PACKAGE = {
	name: "@x/pkg",
	type: "module",
	exports: {
		".": { types: "./index.d.ts", import: "./index.js" },
		"./testing": { types: "./testing.d.ts", import: "./testing.js" },
		"./env": "./env.d.ts",
	},
};

const VAULT = [
	"/** The shape. @public */\nexport interface VaultShape {\n\treadonly read: () => string;\n}",
	"declare const Vault_base: abstract new () => VaultShape;",
	"/**\n * A vault.\n *\n * @public\n */\nexport declare class Vault extends Vault_base {\n\tstatic readonly open: () => Vault;\n\treadonly size: number;\n}",
	"export {};",
].join("\n");

/** The package as one file per module, `./testing` naming the root through the package's own name. */
const MODULES: DeclarationFiles = {
	"package.json": JSON.stringify(PACKAGE),
	"index.d.ts": 'export { Vault, type VaultShape } from "./Vault.js";',
	"testing.d.ts": 'export { type Fake, Fixture } from "./testing/Fixture.js";',
	"env.d.ts": "interface Ambient {}",
	"Vault.d.ts": VAULT,
	"testing/Fixture.d.ts": [
		'import { Vault } from "@x/pkg";',
		"/** What a fixture answers. @public */\nexport type Fake = { readonly vault: Vault };",
		"/** A fixture. @public */\nexport declare class Fixture {\n\tstatic readonly make: <A>(a: A) => Fake;\n}",
	].join("\n"),
};

/** The same package as one rolled-up file per entry, each with its own copy of `Vault`. */
const COPIES: DeclarationFiles = {
	"package.json": JSON.stringify(PACKAGE),
	"index.d.ts": VAULT,
	"testing.d.ts": `${VAULT.replaceAll("export declare", "declare").replaceAll("export interface", "interface")}\n/** A fixture. @public */\ndeclare class Fixture$1 {\n\tstatic readonly make: () => Vault;\n}\nexport { Fixture$1 as Fixture };`,
};

describe("BuiltDeclarations", () => {
	const modules = BuiltDeclarations.of(MODULES);
	const copies = BuiltDeclarations.of(COPIES);

	it("reads an entry's exports through its re-exports, and from an entry that declares them", () => {
		assert.deepStrictEqual(modules.exportsOf("index.d.ts"), ["Vault", "VaultShape"]);
		assert.deepStrictEqual(modules.exportsOf("testing.d.ts"), ["Fake", "Fixture"]);
		assert.deepStrictEqual(copies.exportsOf("index.d.ts"), ["Vault", "VaultShape"]);
		assert.deepStrictEqual(copies.exportsOf("testing.d.ts"), ["Fixture"], "by its public name");
		assert.throws(() => modules.exportsOf("absent.d.ts"), /absent\.d\.ts/);
	});

	it("names the file a declaration is in, and every file that declares a name", () => {
		assert.deepStrictEqual(modules.declarationOf("index.d.ts", "Vault"), ["Vault.d.ts"]);
		assert.deepStrictEqual(modules.declarationOf("index.d.ts", "Absent"), []);
		assert.deepStrictEqual(modules.filesDeclaring("Vault"), ["Vault.d.ts"]);
		assert.deepStrictEqual(copies.filesDeclaring("Vault"), ["index.d.ts", "testing.d.ts"], "a copy is a second file");
	});

	it("reads an export's text with its doc comment, and no more", () => {
		assert.deepStrictEqual(modules.textOf("testing.d.ts", "Fake"), [
			"/** What a fixture answers. @public */\nexport type Fake = { readonly vault: Vault };",
		]);
		assert.deepStrictEqual(modules.textOf("testing.d.ts", "Absent"), []);
	});

	it("reads a class's own members, statics included", () => {
		assert.includeMembers([...modules.membersOf("index.d.ts", "Vault")], ["open", "size"]);
		assert.deepStrictEqual(modules.membersOf("index.d.ts", "Absent"), []);
	});

	it("reports what a signature names and no entry exports, but a class's base and what another entry exports", () => {
		assert.deepStrictEqual(modules.forgottenBy("index.d.ts"), []);
		assert.deepStrictEqual(modules.forgottenBy("testing.d.ts"), [], "Vault is the root's");
		assert.deepStrictEqual(copies.forgottenBy("testing.d.ts"), ["Vault (testing.d.ts)", "VaultShape (testing.d.ts)"]);
		// Only through the base: a consumer meets it on the class all the same.
		const unlisted = { ...MODULES, "index.d.ts": 'export { Vault } from "./Vault.js";' };
		assert.deepStrictEqual(BuiltDeclarations.of(unlisted).forgottenBy("index.d.ts"), ["VaultShape (Vault.d.ts)"]);
		const unreached = { ...MODULES, "Vault.d.ts": `${VAULT}\ninterface Private {}\n` };
		assert.deepStrictEqual(BuiltDeclarations.of(unreached).forgottenBy("index.d.ts"), [], "nothing names Private");
	});

	it("fails on a relative import that leads to no file, wherever the entry reaches it", () => {
		const without = (missing: string, changed: DeclarationFiles = {}): BuiltDeclarations =>
			BuiltDeclarations.of(
				Object.fromEntries(Object.entries({ ...MODULES, ...changed }).filter(([file]) => file !== missing)),
			);
		assert.throws(() => without("Vault.d.ts").forgottenBy("index.d.ts"), /index\.d\.ts .*"\.\/Vault\.js"/);
		// Through the package's own name, which leads to the root.
		assert.throws(() => without("Vault.d.ts").forgottenBy("testing.d.ts"), /index\.d\.ts .*"\.\/Vault\.js"/);
		const fixture = (text: string): DeclarationFiles => ({ "testing/Fixture.d.ts": text });
		const named = fixture(
			'import { Vault } from "../Vault.js";\nexport type Fake = Vault;\nexport declare class Fixture {}',
		);
		assert.throws(
			() => without("Vault.d.ts", named).forgottenBy("testing.d.ts"),
			/testing\/Fixture\.d\.ts .*"\.\.\/Vault\.js"/,
		);
		const inline = fixture('export type Fake = import("../Vault.js").Vault;\nexport declare class Fixture {}');
		assert.throws(
			() => without("Vault.d.ts", inline).forgottenBy("testing.d.ts"),
			/testing\/Fixture\.d\.ts .*"\.\.\/Vault\.js"/,
		);
		// Another package's module, and an import that names nothing, are not the package's to answer for.
		const elsewhere = fixture(
			'import type { Effect } from "effect";\nimport "./styles.css";\nexport type Fake = Effect;\nexport declare class Fixture {}',
		);
		assert.deepStrictEqual(without("", elsewhere).forgottenBy("testing.d.ts"), []);
	});

	it("reports an export with a declaration no release tag immediately precedes", () => {
		assert.deepStrictEqual(modules.untaggedBy("index.d.ts"), []);
		assert.deepStrictEqual(copies.untaggedBy("testing.d.ts"), [], "a renamed export resolves to its declaration");
		const untagged = (declaration: string): ReadonlyArray<string> =>
			BuiltDeclarations.of({ "index.d.ts": `/** A. @public */\nexport declare class A {}\n${declaration}` }).untaggedBy(
				"index.d.ts",
			);
		assert.deepStrictEqual(untagged(""), []);
		assert.deepStrictEqual(modules.untaggedBy("index.d.ts", "public"), []);
		assert.deepStrictEqual(modules.untaggedBy("index.d.ts", "beta"), ["Vault", "VaultShape"], "only the tag asked for");
		assert.deepStrictEqual(untagged("export declare const D: number;"), ["D"]);
		assert.deepStrictEqual(untagged("/** Documented, untagged. */\nexport declare function E(): void;"), ["E"]);
		assert.deepStrictEqual(
			untagged("/** C. @public */\nexport type C = string;\nexport declare const C: unknown;"),
			["C"],
			"every declaration of a name needs its own tag",
		);
		assert.deepStrictEqual(
			untagged("/** B. @public */\n// spacer\nexport interface B {}"),
			["B"],
			"a tag in a block that does not immediately precede the declaration does not count",
		);
		assert.deepStrictEqual(untagged("export declare const a$b: number;"), ["a$b"]);
	});
});
