import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { McpProtocol } from "effect/ai";
import type { McpToolAuditPolicy, ServedTool } from "../src/testing.js";
import { McpHarness, McpToolAudit } from "../src/testing.js";
import { fixtureServer } from "./fixtures/server.js";

const clean: ServedTool = {
	name: "get_thing",
	title: "Get a thing",
	description: "Fetch one thing by id.",
	inputSchema: {
		type: "object",
		properties: { id: { type: "string" } },
		required: ["id"],
		additionalProperties: false,
	},
	outputSchema: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
	annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};
const strictest: McpToolAuditPolicy = {
	input: "closed",
	requireTitle: true,
	requireOutputSchema: true,
	maxDescription: 400,
	requireHints: true,
};

describe("McpToolAudit.check fixtures, each wrong in exactly one way", () => {
	it("the clean fixture passes the strictest policy — or every case below proves nothing", () => {
		assert.deepStrictEqual(McpToolAudit.check([clean], strictest), []);
	});

	const cases: ReadonlyArray<readonly [string, ServedTool, McpToolAuditPolicy, ReadonlyArray<string>]> = [
		[
			"an open nested object under the closed policy",
			{
				...clean,
				inputSchema: {
					...clean.inputSchema,
					properties: { id: { type: "string" }, filter: { type: "object", properties: { tag: { type: "string" } } } },
				},
			},
			strictest,
			["get_thing: input schema is open at filter"],
		],
		[
			"a closed root under the open policy",
			clean,
			{ input: "open" },
			["get_thing: input schema is closed at the root"],
		],
		[
			"a zero-parameter tool is not 'closed' under the open policy",
			{ ...clean, inputSchema: { type: "object", additionalProperties: false } },
			{ input: "open" },
			[],
		],
		["a missing title", { ...clean, title: undefined }, strictest, ["get_thing: no title"]],
		[
			"a title carried only in annotations counts",
			{ ...clean, title: undefined, annotations: { ...clean.annotations, title: "T" } },
			strictest,
			[],
		],
		[
			"a missing outputSchema",
			{ ...clean, outputSchema: undefined },
			strictest,
			[
				"get_thing: no outputSchema (a union success schema is dropped on stateful revisions; see ToolOutputSchema.objectRooted)",
			],
		],
		[
			"a non-object output root, by default (D10)",
			{ ...clean, outputSchema: { type: "string" } },
			{ input: "any" },
			["get_thing: outputSchema is not object-rooted (root type: string)"],
		],
		[
			"a union output root names the ToolOutputSchema.objectRooted fix",
			{ ...clean, outputSchema: { anyOf: [{ type: "object" }, { type: "object" }] } },
			{ input: "any" },
			[
				"get_thing: outputSchema is not object-rooted (root type: none); if every union member is an object, wrap the union success schema in ToolOutputSchema.objectRooted",
			],
		],
		[
			"a oneOf output root names the ToolOutputSchema.objectRooted fix too",
			{ ...clean, outputSchema: { oneOf: [{ type: "object" }, { type: "object" }] } },
			{ input: "any" },
			[
				"get_thing: outputSchema is not object-rooted (root type: none); if every union member is an object, wrap the union success schema in ToolOutputSchema.objectRooted",
			],
		],
		[
			"the same output root with objectRootedOutput opted out",
			{ ...clean, outputSchema: { type: "string" } },
			{ input: "any", objectRootedOutput: false },
			[],
		],
		[
			"a description over the limit",
			{ ...clean, description: "d".repeat(401) },
			strictest,
			["get_thing: description is 401 characters, over the 400 limit"],
		],
		[
			"a missing hint",
			{ ...clean, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } },
			strictest,
			["get_thing: missing annotation hints: openWorldHint"],
		],
		[
			"input any ignores openness",
			{ ...clean, inputSchema: { type: "object", properties: { id: { type: "string" } } } },
			{ input: "any" },
			[],
		],
		[
			// Core serves exactly this shape for a Struct field typed `Schema.Record(Schema.String, X)`
			// (`toJsonSchemaDocument.ts` ~495-508): no `properties` key on the field's own node, and
			// `additionalProperties` set to the value schema rather than to `true`/`false`. Only an
			// explicit `false` may close a node — a schema value is open, the same as a missing key.
			"a field shaped like a Schema.Record is open even though its own additionalProperties is a schema, not a boolean",
			{
				...clean,
				inputSchema: {
					type: "object",
					properties: { id: { type: "string" }, tags: { type: "object", additionalProperties: { type: "string" } } },
					required: ["id"],
					additionalProperties: false,
				},
			},
			strictest,
			["get_thing: input schema is open at tags"],
		],
		[
			// Core never emits two `allOf` members that EACH declare `properties`, but `allOf: [Base,
			// Extension]` is an ordinary hand-authored idiom, and McpToolAudit sweeps any served server,
			// not just core-generated ones. `wrapper` itself stays closed (its own `additionalProperties`
			// is `false`), isolating the assertion to whether the SECOND branch's `b` is found at all.
			"properties declared in a SECOND allOf branch are folded in and recursed into, not lost to the first",
			{
				...clean,
				inputSchema: {
					...clean.inputSchema,
					properties: {
						id: { type: "string" },
						wrapper: {
							type: "object",
							additionalProperties: false,
							allOf: [{ properties: { a: { type: "string" } } }, { properties: { b: { type: "object" } } }],
						},
					},
				},
			},
			strictest,
			["get_thing: input schema is open at wrapper.b"],
		],
	];
	const failure = {
		type: "object",
		properties: { ok: { type: "boolean", enum: [false] }, error: { type: "object" } },
		required: ["ok", "error"],
	};
	const okMember = { type: "object", properties: { ok: { type: "boolean", enum: [true] } }, required: ["ok"] };
	const bare = { type: "object", properties: { name: { type: "string" } }, required: ["name"] };
	const noOk = (path: string): string =>
		`get_thing: outputSchema is an ok: false envelope whose success member at ${path} declares no required ok: true, so a client testing !result.ok reads that success as a failure; spread ToolOutcome.ok into the success struct, or name the tool in the policy's successWithoutOk if it was built with that option`;
	const envelopes: typeof cases = [
		[
			"an envelope whose success member carries ok: true is clean — or the envelope cases below prove nothing",
			{ ...clean, outputSchema: { type: "object", anyOf: [okMember, failure] } },
			strictest,
			[],
		],
		[
			"an envelope whose success member has no ok",
			{ ...clean, outputSchema: { type: "object", anyOf: [bare, failure] } },
			{ input: "any" },
			[noOk("anyOf[0]")],
		],
		[
			"a success member that spells ok as const: true passes, and so does a oneOf root",
			{
				...clean,
				outputSchema: { type: "object", oneOf: [{ ...okMember, properties: { ok: { const: true } } }, failure] },
			},
			{ input: "any" },
			[],
		],
		[
			"an ok that is declared but not required",
			{ ...clean, outputSchema: { type: "object", anyOf: [{ ...okMember, required: [] }, failure] } },
			{ input: "any" },
			[noOk("anyOf[0]")],
		],
		[
			"an ok that is a plain boolean, which collides with the failure member's false",
			{
				...clean,
				outputSchema: { type: "object", anyOf: [{ ...okMember, properties: { ok: { type: "boolean" } } }, failure] },
			},
			{ input: "any" },
			[noOk("anyOf[0]")],
		],
		[
			"a named failure member and a named success member are followed through $defs",
			{
				...clean,
				outputSchema: {
					type: "object",
					anyOf: [{ $ref: "#/$defs/Found" }, { $ref: "#/$defs/Failure" }],
					$defs: { Found: bare, Failure: failure },
				},
			},
			{ input: "any" },
			[noOk("$defs.Found")],
		],
		[
			"each member of a flattened or nested union success is checked on its own",
			{ ...clean, outputSchema: { type: "object", anyOf: [okMember, { anyOf: [okMember, bare] }, failure] } },
			{ input: "any" },
			[noOk("anyOf[1].anyOf[1]")],
		],
		[
			"a tool named in successWithoutOk is not checked",
			{ ...clean, outputSchema: { type: "object", anyOf: [bare, failure] } },
			{ input: "any", successWithoutOk: ["get_thing"] },
			[],
		],
		[
			"naming another tool in successWithoutOk exempts nothing here",
			{ ...clean, outputSchema: { type: "object", anyOf: [bare, failure] } },
			{ input: "any", successWithoutOk: ["other"] },
			[noOk("anyOf[0]")],
		],
		[
			'successWithoutOk: "any" switches the check off',
			{ ...clean, outputSchema: { type: "object", anyOf: [bare, failure] } },
			{ input: "any", successWithoutOk: "any" },
			[],
		],
		[
			"a union with no { ok: false, error } member is not an envelope, whatever its members carry",
			{
				...clean,
				outputSchema: { type: "object", anyOf: [bare, { ...failure, properties: { ok: failure.properties.ok } }] },
			},
			{ input: "any" },
			[],
		],
		[
			"a $ref that names itself is followed once, not forever",
			{
				...clean,
				outputSchema: {
					type: "object",
					anyOf: [{ $ref: "#/$defs/Loop" }, failure],
					$defs: { Loop: { $ref: "#/$defs/Loop" } },
				},
			},
			{ input: "any" },
			[],
		],
	];
	for (const [label, tool, policy, expected] of [...cases, ...envelopes]) {
		it(label, () => {
			assert.deepStrictEqual(McpToolAudit.check([tool], policy), expected);
		});
	}

	it("a duplicate tool name is reported under every policy", () => {
		assert.deepStrictEqual(McpToolAudit.check([clean, clean], { input: "any" }), ["get_thing: duplicate tool name"]);
	});

	it("a Struct + Record merged at the SAME level — core's allOf wrapper — is open, and only once", () => {
		// `Schema.StructWithRest` merges declared `properties` with a Record's `additionalProperties`
		// via `allOf` (`toJsonSchemaDocument.ts` ~509-510) rather than putting `additionalProperties`
		// directly on the root node. The allOf member is a keyword-merge artifact on the SAME object,
		// not a second shape — it must not be reported as its own open node alongside the root.
		const merged = Schema.toJsonSchemaDocument(
			Schema.StructWithRest(Schema.Struct({ id: Schema.String }), [Schema.Record(Schema.String, Schema.String)]),
		).schema;
		assert.deepStrictEqual(
			McpToolAudit.check([{ ...clean, name: "merged_thing", inputSchema: merged }], { input: "closed" }),
			["merged_thing: input schema is open at the root"],
		);
	});
});

describe("McpToolAudit.check against a real served tools/list", () => {
	it.effect("flags the lenient tools and the bare-array output served by the stateless adapter", () =>
		Effect.gen(function* () {
			const harness = yield* McpHarness.make(fixtureServer(), { protocol: McpProtocol.v2026_07_28 });
			const tools = yield* harness.listTools;
			assert.deepStrictEqual([...McpToolAudit.check(tools, { input: "closed" })].sort(), [
				"echo: input schema is open at the root",
				"lookup: input schema is open at the root",
				"tags: outputSchema is not object-rooted (root type: array)",
			]);
			assert.deepStrictEqual(
				McpToolAudit.check(
					tools.filter((tool) => tool.name === "tags"),
					{ input: "any", objectRootedOutput: false },
				),
				[],
			);
		}),
	);
});

describe("McpToolAudit.check on a pattern-keyed Record", () => {
	const served = (pattern: RegExp): ServedTool => ({
		...clean,
		inputSchema: Schema.toJsonSchemaDocument(
			Schema.Struct({ env: Schema.Record(Schema.String.check(Schema.isPattern(pattern)), Schema.String) }),
			{ onExcessProperty: "error" },
		).schema as ServedTool["inputSchema"],
	});

	it("reports a key pattern without the u flag as open, and suggests the flag", () => {
		assert.deepStrictEqual(McpToolAudit.check([served(/^X_[A-Z]+$/)], { input: "closed" }), [
			"get_thing: input schema is open at env (a Record whose key check was not served; a key pattern is served closed, as patternProperties, only when its RegExp has the u flag, e.g. Schema.isPattern(/^x-/u))",
		]);
	});

	it("passes the same Record once the pattern has the u flag", () => {
		assert.deepStrictEqual(McpToolAudit.check([served(/^X_[A-Z]+$/u)], { input: "closed" }), []);
	});
});
