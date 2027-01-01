// Every module's keys, the class identifiers a stored document or an error
// message may hold, and the encoded form of every class, pinned.

import { readFileSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import * as Index from "../src/index.js";
import * as ShellAssignment from "../src/ShellAssignment.js";
import * as ShellAssignmentBuiltin from "../src/ShellAssignmentBuiltin.js";
import * as ShellCommand from "../src/ShellCommand.js";
import * as ShellComment from "../src/ShellComment.js";
import * as ShellDiagnostic from "../src/ShellDiagnostic.js";
import * as ShellFunction from "../src/ShellFunction.js";
import * as ShellGroup from "../src/ShellGroup.js";
import * as ShellHeredoc from "../src/ShellHeredoc.js";
import * as ShellRedirection from "../src/ShellRedirection.js";
import * as ShellScript from "../src/ShellScript.js";
import * as ShellSegment from "../src/ShellSegment.js";
import * as ShellSyntax from "../src/ShellSyntax.js";
import * as ShellWord from "../src/ShellWord.js";
import * as ShellWordPart from "../src/ShellWordPart.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	ShellAssignment,
	ShellAssignmentBuiltin,
	ShellCommand,
	ShellComment,
	ShellDiagnostic,
	ShellFunction,
	ShellGroup,
	ShellHeredoc,
	ShellRedirection,
	ShellScript,
	ShellSegment,
	ShellSyntax,
	ShellWord,
	ShellWordPart,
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
	it("each module of one concept exports its class", () => {
		for (const name of [
			"ShellAssignmentBuiltin",
			"ShellComment",
			"ShellFunction",
			"ShellGroup",
			"ShellHeredoc",
		] as const) {
			assert.deepStrictEqual(keys(modules[name]), [name]);
		}
	});

	it("the modules with members beside their class export them", () => {
		assert.deepStrictEqual(keys(ShellAssignment), ["ShellAssignment", "valueWith"]);
		assert.deepStrictEqual(keys(ShellCommand), [
			"ShellCommand",
			"commandString",
			"fromSegment",
			"reservedWords",
			"splitString",
			"wrapperNames",
		]);
		assert.deepStrictEqual(keys(ShellDiagnostic), ["Code", "ShellDiagnostic"]);
		assert.deepStrictEqual(keys(ShellRedirection), ["Mode", "Operator", "ShellRedirection"]);
		assert.deepStrictEqual(keys(ShellScript), [
			"CommandWalk",
			"DEFAULT_MAX_DEPTH",
			"NestedScript",
			"ShellScript",
			"Truncation",
			"WALK_CHARACTER_LIMIT",
			"WALK_RECORD_LIMIT",
		]);
		assert.deepStrictEqual(keys(ShellSegment), ["Operator", "Role", "ShellSegment"]);
		assert.deepStrictEqual(keys(ShellSyntax), ["parse", "parseEffect"]);
		assert.deepStrictEqual(keys(ShellWord), ["ShellWord", "literalWith"]);
		assert.deepStrictEqual(keys(ShellWordPart), [
			"ExpansionPart",
			"ShellAnsiCPart",
			"ShellArithmeticPart",
			"ShellBarePart",
			"ShellBracePart",
			"ShellCommandSubstitutionPart",
			"ShellDoubleQuotedPart",
			"ShellGlobPart",
			"ShellOpaquePart",
			"ShellProcessSubstitutionPart",
			"ShellSingleQuotedPart",
			"ShellTildePart",
			"ShellVariablePart",
			"ShellWordPart",
			"SubstitutionPart",
		]);
	});

	it("the index lists the fourteen modules", () => {
		assert.deepStrictEqual(keys(Index), keys(modules));
		const listed = new Map<string, object>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
	});

	it("keeps the walk's limits", () => {
		assert.strictEqual(ShellScript.DEFAULT_MAX_DEPTH, 16);
		assert.strictEqual(ShellScript.WALK_RECORD_LIMIT, 10_000);
		assert.strictEqual(ShellScript.WALK_CHARACTER_LIMIT, 64 * 1024 * 1024);
	});

	it("no class keeps a static that is now an export of its module", () => {
		for (const [name, statics] of [
			["ShellAssignment", ["valueWith"]],
			["ShellCommand", ["commandString", "fromSegment", "reservedWords", "splitString", "wrapperNames"]],
			["ShellScript", ["defaultMaxDepth", "walkCharacterLimit", "walkRecordLimit"]],
			["ShellWord", ["literalWith"]],
		] as const) {
			const [, Class] = classes.find(([path]) => path === `${name}.${name}`) as (typeof classes)[number];
			for (const member of statics) assert.isFalse(Object.hasOwn(Class, member), `${name}.${member}`);
		}
	});
});

/** What `Schema.Class` was given as its name, which an error message holds and a stored schema may. */
const IDENTIFIERS: Readonly<Record<string, string>> = {
	"ShellAssignment.ShellAssignment": "ShellAssignment",
	"ShellAssignmentBuiltin.ShellAssignmentBuiltin": "ShellAssignmentBuiltin",
	"ShellCommand.ShellCommand": "ShellCommand",
	"ShellComment.ShellComment": "ShellComment",
	"ShellDiagnostic.ShellDiagnostic": "ShellDiagnostic",
	"ShellFunction.ShellFunction": "ShellFunction",
	"ShellGroup.ShellGroup": "ShellGroup",
	"ShellHeredoc.ShellHeredoc": "ShellHeredoc",
	"ShellRedirection.ShellRedirection": "ShellRedirection",
	"ShellScript.CommandWalk": "ShellCommandWalk",
	"ShellScript.NestedScript": "ShellNestedScript",
	"ShellScript.ShellScript": "ShellScript",
	"ShellScript.Truncation": "ShellTruncation",
	"ShellSegment.ShellSegment": "ShellSegment",
	"ShellWord.ShellWord": "ShellWord",
	"ShellWordPart.ShellAnsiCPart": "ShellAnsiCPart",
	"ShellWordPart.ShellArithmeticPart": "ShellArithmeticPart",
	"ShellWordPart.ShellBarePart": "ShellBarePart",
	"ShellWordPart.ShellBracePart": "ShellBracePart",
	"ShellWordPart.ShellCommandSubstitutionPart": "ShellCommandSubstitutionPart",
	"ShellWordPart.ShellDoubleQuotedPart": "ShellDoubleQuotedPart",
	"ShellWordPart.ShellGlobPart": "ShellGlobPart",
	"ShellWordPart.ShellOpaquePart": "ShellOpaquePart",
	"ShellWordPart.ShellProcessSubstitutionPart": "ShellProcessSubstitutionPart",
	"ShellWordPart.ShellSingleQuotedPart": "ShellSingleQuotedPart",
	"ShellWordPart.ShellTildePart": "ShellTildePart",
	"ShellWordPart.ShellVariablePart": "ShellVariablePart",
};

/** One encoded instance of each class, by its identifier: see `fixtures/README.md`. */
const stored = JSON.parse(
	readFileSync(new URL("./fixtures/encoded-classes.json", import.meta.url), "utf8"),
) as Readonly<Record<string, unknown>>;

describe("the schema classes", () => {
	it("keep every identifier", () => {
		assert.deepStrictEqual(Object.fromEntries(classes.map(([name, Class]) => [name, Class.identifier])), IDENTIFIERS);
	});

	it("each have a stored document", () => {
		assert.deepStrictEqual(keys(stored), classes.map(([, Class]) => Class.identifier).sort());
	});

	for (const [name, Class] of classes) {
		it(`${name} decodes its stored document and encodes it back unchanged`, () => {
			const document = stored[Class.identifier];
			const codec = Schema.toCodecJson(Class as unknown as Schema.Codec<object, unknown>);
			const decoded = Schema.decodeUnknownSync(codec)(document);
			assert.instanceOf(decoded, Class);
			assert.deepStrictEqual(Schema.encodeUnknownSync(codec)(decoded), document);
		});
	}

	it("a script parsed now encodes as the stored walk", () => {
		const walk = ShellSyntax.parse("a $(b) $(c $(d))").allCommands({ maxDepth: 1, commandStrings: true });
		const codec = Schema.toCodecJson(ShellScript.CommandWalk);
		assert.deepStrictEqual(Schema.encodeSync(codec)(walk), stored.ShellCommandWalk);
	});
});
