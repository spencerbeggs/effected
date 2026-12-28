import type * as JsonSchema from "effect/JsonSchema";
import type { ServedTool } from "./McpWire.js";

/**
 * The policy {@link McpToolAudit.check} enforces.
 *
 * @public
 */
export interface McpToolAuditPolicy {
	/** `"closed"`: every object node rejects unknown keys. `"open"`: none with properties does. `"any"`: not checked. */
	readonly input: "open" | "closed" | "any";
	/** Every tool must carry a non-empty `title`, top-level or in `annotations.title`. */
	readonly requireTitle?: boolean | undefined;
	/**
	 * Every tool must serve an `outputSchema`. The stateful revisions drop a
	 * non-object one, so check the revision you serve; the violation names
	 * the likely cause, a union success schema, and `ToolOutputSchema.objectRooted`.
	 */
	readonly requireOutputSchema?: boolean | undefined;
	/**
	 * A served `outputSchema` must be rooted at `type: "object"`. Defaults to
	 * `true`. Only the stateless revision serves a non-object root, so
	 * only there does this fire; a union root (`anyOf` or `oneOf`) names
	 * `ToolOutputSchema.objectRooted` as the fix for a union whose members are
	 * all objects (a union with a primitive member needs an object envelope
	 * instead). On a stateful revision the
	 * same schema is dropped, and `requireOutputSchema` reports it instead.
	 */
	readonly objectRootedOutput?: boolean | undefined;
	/**
	 * The tools whose `ok: false` envelope may have a success member with no
	 * `ok: true`: the ones built with `ToolOutcome.envelope`'s
	 * `successWithoutOk`. Defaults to none, so every other envelope is checked;
	 * `"any"` switches the check off. A served `outputSchema` counts as an
	 * envelope when one member of its root union is `{ ok: false, error }`, and
	 * each other member must then declare a required `ok` that is exactly
	 * `true`. Core's encoder drops an undeclared `ok` from the result, so a
	 * client testing `!result.ok` would read such a success as a failure.
	 */
	readonly successWithoutOk?: ReadonlyArray<string> | "any" | undefined;
	/** The longest `description` allowed, in UTF-16 code units; a missing description counts as 0. */
	readonly maxDescription?: number | undefined;
	/** All four MCP annotation hints must be present as booleans. */
	readonly requireHints?: boolean | undefined;
}

interface Node {
	readonly [key: string]: unknown;
}

const isNode = (u: unknown): u is Node => typeof u === "object" && u !== null && !Array.isArray(u);
const HINTS = ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const;
/** Real branches whose members are separate object shapes, each worth its own report. `allOf` is not one of these: core emits it to merge keywords (declared `properties` plus a Record's `additionalProperties`) onto the SAME node, never to introduce a sibling shape. */
const BRANCHES = ["prefixItems", "anyOf", "oneOf"] as const;

interface ObjectNode {
	readonly path: string;
	/** Declared keys, folded in from every `allOf` member that carries a `properties` keyword. */
	readonly properties: Node | undefined;
	/**
	 * `true` iff this node — or any `allOf` member merged onto it — sets
	 * `additionalProperties: false`. Per JSON Schema, and matching
	 * `ToolInputSchema`'s documented rule: only an explicit `false` closes a
	 * node. Missing, `true`, or a schema value all leave it open.
	 */
	readonly closed: boolean;
	/**
	 * `true` when the node is a `Schema.Record` served open whose key schema
	 * carried a check core could not export: a schema-valued
	 * `additionalProperties` beside a `propertyNames`. A key pattern without the
	 * RegExp `u` flag is served this way.
	 */
	readonly droppedKeyCheck: boolean;
}

const objectNodes = (schema: JsonSchema.JsonSchema): ReadonlyArray<ObjectNode> => {
	const out: Array<ObjectNode> = [];
	const join = (path: string, key: string): string => (path === "" ? key : `${path}.${key}`);
	const visit = (node: unknown, path: string): void => {
		if (!isNode(node)) return;
		// `allOf` members from core are keyword-merge artifacts on THIS node, not a nested or sibling shape.
		const merged: ReadonlyArray<Node> = Array.isArray(node.allOf) ? [node, ...node.allOf.filter(isNode)] : [node];
		const declaredParts = merged.filter((part) => isNode(part.properties));
		// A null-prototype merge across EVERY part's `properties`, the same way `ToolInputSchema.ts`
		// folds `allOf` members: a single `.find` only sees the FIRST part's declared keys, so a
		// second allOf branch's properties (an ordinary hand-authored `allOf: [Base, Extension]`
		// idiom, even though core never emits it) go both unreported and unvisited.
		const properties: Node | undefined =
			declaredParts.length === 0
				? undefined
				: declaredParts.reduce<Record<string, unknown>>((acc, part) => {
						for (const [key, child] of Object.entries(part.properties as Node)) acc[key] = child;
						return acc;
					}, Object.create(null));
		const closed = merged.some((part) => part.additionalProperties === false);
		const droppedKeyCheck = merged.some((part) => isNode(part.additionalProperties) && isNode(part.propertyNames));
		if (isNode(properties) || merged.some((part) => part.type === "object")) {
			out.push({ path, properties, closed, droppedKeyCheck });
		}

		if (isNode(properties)) {
			for (const [key, child] of Object.entries(properties)) visit(child, join(path, key));
		}
		visit(node.items, join(path, "items"));
		visit(node.additionalProperties, join(path, "additionalProperties"));
		for (const keyword of BRANCHES) {
			const list = node[keyword];
			if (Array.isArray(list)) {
				for (const [index, child] of list.entries()) visit(child, join(path, `${keyword}[${index}]`));
			}
		}
		if (isNode(node.$defs)) {
			for (const [key, child] of Object.entries(node.$defs)) visit(child, `$defs.${key}`);
		}
	};
	visit(schema, "");
	return out;
};

const UNIONS = ["anyOf", "oneOf"] as const;
const REF = "#/$defs/";

interface UnionMember {
	readonly path: string;
	readonly node: Node;
}

/**
 * The object members of the union at a served schema's root: nested unions
 * flattened (core serves a union success member's own members beside the
 * failure member) and each `#/$defs/<name>` reference followed once.
 */
const unionMembers = (schema: JsonSchema.JsonSchema): ReadonlyArray<UnionMember> => {
	const out: Array<UnionMember> = [];
	const defs = isNode(schema.$defs) ? schema.$defs : undefined;
	const followed = new Set<string>();
	const visit = (node: unknown, path: string, root: boolean): void => {
		if (!isNode(node)) return;
		if (typeof node.$ref === "string") {
			const name = node.$ref.startsWith(REF) ? node.$ref.slice(REF.length) : undefined;
			if (name === undefined || defs === undefined || !Object.hasOwn(defs, name) || followed.has(name)) return;
			followed.add(name);
			visit(defs[name], `$defs.${name}`, false);
			return;
		}
		const lists = UNIONS.flatMap((keyword) => {
			const list = node[keyword];
			return Array.isArray(list) ? [[keyword, list as ReadonlyArray<unknown>] as const] : [];
		});
		if (lists.length === 0) {
			if (!root) out.push({ path, node });
			return;
		}
		for (const [keyword, list] of lists) {
			for (const [index, child] of list.entries()) {
				visit(child, path === "" ? `${keyword}[${index}]` : `${path}.${keyword}[${index}]`, false);
			}
		}
	};
	visit(schema, "", true);
	return out;
};

/** Whether `node` declares a required `ok` that is exactly `value`, as `const` or a one-value `enum`. */
const declaresOk = (node: Node, value: boolean): boolean => {
	const ok = isNode(node.properties) && Object.hasOwn(node.properties, "ok") ? node.properties.ok : undefined;
	if (!isNode(ok) || !Array.isArray(node.required) || !node.required.includes("ok")) return false;
	return ok.const === value || (Array.isArray(ok.enum) && ok.enum.length === 1 && ok.enum[0] === value);
};

const isEnvelopeFailure = (node: Node): boolean =>
	declaresOk(node, false) && isNode(node.properties) && Object.hasOwn(node.properties, "error");

/**
 * A pure sweep over a served `tools/list` that returns every policy
 * violation, as `"<tool>: <what>"` strings.
 *
 * @remarks
 * Run it against what a real server serves (`McpHarness.listTools`), not
 * against your own schemas: the served document is what a client sees, and
 * it differs by protocol revision. The stateless `2026-07-28` adapter passes a
 * non-object output through, while the stateful adapters drop it — which is
 * why `objectRootedOutput` defaults to `true`. A top-level string root is
 * the exception on every revision: core serves that tool's result as plain
 * text, with no `outputSchema` to flag.
 *
 * `"closed"` is only as sound as the walk. It follows `properties`,
 * `items`, a schema-valued `additionalProperties`, `prefixItems`, `anyOf`,
 * `oneOf` and `$defs`, and merges an `allOf` member's `properties` and
 * `additionalProperties: false` onto its node. It does not visit
 * `patternProperties` values, an `allOf` member's `items` or
 * `additionalProperties` schema, or an `allOf` nested inside another; and
 * a key declared in two `allOf` members is last-write-wins. A hand-authored
 * or `Tool.dynamic` schema can therefore pass `"closed"` with an open node
 * the walk never reached. Core-emitted strict schemas close every node, so
 * a strict `Tool.make` tool is reported faithfully.
 *
 * The envelope check runs by default, under every policy. It is the net
 * under `ToolOutcome.envelope`'s type error, for a success schema the
 * compiler could not see through (an `any`-typed one, a cast) and for a
 * hand-built union with an `{ ok: false, error }` member.
 *
 * @public
 */
export class McpToolAudit {
	private constructor() {}

	/**
	 * Every violation of `policy` across `tools`, as `"<tool>: <what>"`, in
	 * tool order. Empty means the sweep passed. A duplicate tool name is
	 * reported under every policy, `input: "any"` included.
	 */
	static readonly check = (tools: ReadonlyArray<ServedTool>, policy: McpToolAuditPolicy): ReadonlyArray<string> => {
		const violations: Array<string> = [];
		const seen = new Set<string>();
		for (const tool of tools) {
			const report = (what: string): void => {
				violations.push(`${tool.name}: ${what}`);
			};
			if (seen.has(tool.name)) report("duplicate tool name");
			seen.add(tool.name);

			if (policy.input !== "any") {
				for (const { path, properties, closed, droppedKeyCheck } of objectNodes(tool.inputSchema)) {
					const where = path === "" ? "the root" : path;
					if (policy.input === "closed" && !closed) {
						report(
							`input schema is open at ${where}${
								droppedKeyCheck
									? " (a Record whose key check was not served; a key pattern is served closed, as patternProperties, only when its RegExp has the u flag, e.g. Schema.isPattern(/^x-/u))"
									: ""
							}`,
						);
					}
					if (policy.input === "open" && isNode(properties) && closed) report(`input schema is closed at ${where}`);
				}
			}

			const title = tool.title ?? tool.annotations?.title;
			if (policy.requireTitle === true && (typeof title !== "string" || title === "")) report("no title");
			if (policy.requireOutputSchema === true && tool.outputSchema === undefined)
				report(
					"no outputSchema (a union success schema is dropped on stateful revisions; see ToolOutputSchema.objectRooted)",
				);
			if (
				(policy.objectRootedOutput ?? true) &&
				tool.outputSchema !== undefined &&
				tool.outputSchema.type !== "object"
			) {
				const union = Array.isArray(tool.outputSchema.anyOf) || Array.isArray(tool.outputSchema.oneOf);
				report(
					`outputSchema is not object-rooted (root type: ${String(tool.outputSchema.type ?? "none")})${
						union
							? "; if every union member is an object, wrap the union success schema in ToolOutputSchema.objectRooted"
							: ""
					}`,
				);
			}

			const exempt = policy.successWithoutOk ?? [];
			if (tool.outputSchema !== undefined && exempt !== "any" && !exempt.includes(tool.name)) {
				const members = unionMembers(tool.outputSchema);
				if (members.some(({ node }) => isEnvelopeFailure(node))) {
					for (const { path, node } of members) {
						if (isEnvelopeFailure(node) || declaresOk(node, true)) continue;
						report(
							`outputSchema is an ok: false envelope whose success member at ${path} declares no required ok: true, so a client testing !result.ok reads that success as a failure; spread ToolOutcome.ok into the success struct, or name the tool in the policy's successWithoutOk if it was built with that option`,
						);
					}
				}
			}

			const length = (tool.description ?? "").length;
			if (policy.maxDescription !== undefined && length > policy.maxDescription) {
				report(`description is ${length} characters, over the ${policy.maxDescription} limit`);
			}

			if (policy.requireHints === true) {
				const missing = HINTS.filter((hint) => typeof tool.annotations?.[hint] !== "boolean");
				if (missing.length > 0) report(`missing annotation hints: ${missing.join(", ")}`);
			}
		}
		return violations;
	};
}
