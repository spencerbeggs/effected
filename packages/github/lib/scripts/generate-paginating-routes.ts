// Regenerates src/internal/paginatingRoutes.ts:
//   pnpm --filter @effected/github exec tsx lib/scripts/generate-paginating-routes.ts
//
// Which REST routes paginate, and which key of a route's envelope holds its
// items, is a fact GitHub's OpenAPI description carries. This script reads it
// from `@octokit/openapi-types`, the package `@octokit/types` builds its route
// table from, and emits the route-to-namespace map `Rest.PaginatingRoute` and
// `Rest.Item` are typed from: `null` for a route whose body is the array
// itself, the envelope key (`"items"`, `"repositories"`, …) for one whose array
// sits inside an object.
//
// `@octokit/plugin-paginate-rest` publishes the same map, but from the
// description it was last built against, which can trail the installed one: it
// then misses new routes and lists retired ones. It is the oracle instead:
// __test__/paginatingRoutes.test.ts checks the two agree on every route both
// describe, and names the ones only one of them has.
//
// `@octokit/openapi-types`, `@octokit/plugin-paginate-rest` and `oxc-parser`
// are devDependencies used ONLY here and in the tests; nothing under src/**
// imports any of them. The test also re-runs `generate` in memory and fails
// when the committed file differs.

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "oxc-parser";

const require = createRequire(import.meta.url);

/** Where the generated module lives, relative to this script. */
export const OUTPUT = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/internal/paginatingRoutes.ts");

/** The plugin's package root, found through its one exported entry. */
const PLUGIN_ROOT = resolve(dirname(require.resolve("@octokit/plugin-paginate-rest")), "..");

/** The plugin's own map, the oracle the tests compare against. */
export const PLUGIN_SOURCE: string = resolve(PLUGIN_ROOT, "dist-types/generated/paginating-endpoints.d.ts");

/** The declaration file the map is read from. */
export const SOURCE: string = require.resolve("@octokit/openapi-types/types.d.ts");

/**
 * Routes that take a page size and answer an object holding several arrays,
 * where the description does not say which one the pages walk: the envelope
 * key, or `null` for a single resource that is no list. A route of this shape
 * missing here fails the generator rather than being guessed.
 */
const SEVERAL_ARRAYS: Readonly<Record<string, string | null>> = {
	"GET /repos/{owner}/{repo}/commits/{ref}": null,
	"GET /repos/{owner}/{repo}/compare/{basehead}": "commits",
	"GET /repos/{owner}/{repo}/compare/{base}...{head}": "commits",
	"GET /search/issues": "items",
};

/** Query parameters that walk a list without a page size. */
const CURSORS: ReadonlyArray<string> = ["before", "after", "since"];

interface Node {
	readonly type: string;
	readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
	typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

const keyOf = (member: Node): string | undefined => {
	const key = member.key;
	if (!isNode(key)) return undefined;
	if (key.type === "Identifier" && typeof key.name === "string") return key.name;
	// A response is keyed by its status, written as a number.
	if (key.type === "Literal" && (typeof key.value === "string" || typeof key.value === "number")) {
		return String(key.value);
	}
	return undefined;
};

const annotationOf = (member: Node): Node | undefined => {
	const annotation = member.typeAnnotation;
	return isNode(annotation) && isNode(annotation.typeAnnotation) ? annotation.typeAnnotation : undefined;
};

/**
 * The envelope key a route's `response` narrows `data` to, or `null` when it
 * does not: `Endpoints[R]["response"] & { data: Endpoints[R]["response"]["data"]["<key>"] }`.
 */
const namespaceOf = (route: string, response: Node | undefined): string | null => {
	if (response === undefined) throw new Error(`${route}: no response type`);
	if (response.type === "TSIndexedAccessType") return null;
	if (response.type !== "TSIntersectionType" || !Array.isArray(response.types)) {
		throw new Error(`${route}: unexpected response type ${response.type}`);
	}
	const literal = (response.types as ReadonlyArray<unknown>).find(
		(type): type is Node => isNode(type) && type.type === "TSTypeLiteral",
	);
	const data = (literal?.members as ReadonlyArray<unknown> | undefined)
		?.filter(isNode)
		.find((member) => keyOf(member) === "data");
	const access = data === undefined ? undefined : annotationOf(data);
	const index = access?.indexType;
	const literalType = isNode(index) && index.type === "TSLiteralType" ? index.literal : undefined;
	if (!isNode(literalType) || typeof literalType.value !== "string") {
		throw new Error(`${route}: the response narrows data to something other than an envelope key`);
	}
	return literalType.value;
};

/**
 * Every route the plugin lists and its envelope key, in source order.
 *
 * @param source - The text of the plugin's `paginating-endpoints.d.ts`.
 */
export const extractPlugin = (source: string): ReadonlyArray<readonly [string, string | null]> => {
	const result = parseSync("paginating-endpoints.d.ts", source);
	if (result.errors.length > 0) throw new Error(result.errors.map((e) => e.message).join("; "));
	const program = result.program as unknown as { readonly body: ReadonlyArray<Node> };
	const declaration = program.body
		.map((statement) => (statement.type === "ExportNamedDeclaration" ? statement.declaration : statement))
		.find(
			(node): node is Node =>
				isNode(node) &&
				node.type === "TSInterfaceDeclaration" &&
				isNode(node.id) &&
				node.id.name === "PaginatingEndpoints",
		);
	if (declaration === undefined || !isNode(declaration.body)) throw new Error("no `PaginatingEndpoints` interface");
	const entries: Array<readonly [string, string | null]> = [];
	for (const member of (declaration.body.body as ReadonlyArray<unknown>).filter(isNode)) {
		const route = keyOf(member);
		const shape = annotationOf(member);
		if (route === undefined || shape === undefined || !Array.isArray(shape.members)) {
			throw new Error("a PaginatingEndpoints member is not a route with an inline shape");
		}
		const response = (shape.members as ReadonlyArray<unknown>)
			.filter(isNode)
			.find((field) => keyOf(field) === "response");
		entries.push([route, namespaceOf(route, response === undefined ? undefined : annotationOf(response))]);
	}
	if (entries.length === 0) throw new Error("PaginatingEndpoints declares no routes");
	return entries;
};

/** The members of the exported interface `name`. */
const interfaceMembers = (body: ReadonlyArray<Node>, name: string): ReadonlyArray<Node> => {
	const declaration = body
		.map((statement) => (statement.type === "ExportNamedDeclaration" ? statement.declaration : statement))
		.find(
			(node): node is Node =>
				isNode(node) && node.type === "TSInterfaceDeclaration" && isNode(node.id) && node.id.name === name,
		);
	if (declaration === undefined || !isNode(declaration.body)) throw new Error(`no \`${name}\` interface`);
	return (declaration.body.body as ReadonlyArray<unknown>).filter(isNode);
};

const membersOf = (node: Node | undefined): ReadonlyArray<Node> =>
	node?.type === "TSTypeLiteral" && Array.isArray(node.members) ? node.members.filter(isNode) : [];

const propertyType = (members: ReadonlyArray<Node>, name: string): Node | undefined => {
	const member = members.find((candidate) => keyOf(candidate) === name);
	return member === undefined ? undefined : annotationOf(member);
};

/** The string keys of `root["a"]["b"]…`, or `undefined` when `node` is not such an access into `root`. */
const accessPath = (node: Node | undefined, root: string): ReadonlyArray<string> | undefined => {
	const keys: Array<string> = [];
	let at: unknown = node;
	while (isNode(at) && at.type === "TSIndexedAccessType") {
		const literal = isNode(at.indexType) ? at.indexType.literal : undefined;
		if (!isNode(literal) || typeof literal.value !== "string") return undefined;
		keys.unshift(literal.value);
		at = at.objectType;
	}
	return keys.length > 0 && isNode(at) && isNode(at.typeName) && at.typeName.name === root ? keys : undefined;
};

/**
 * Every paginating route and its envelope key, in source order.
 *
 * @remarks
 * A GET paginates when it takes `per_page` and answers a list, or when it
 * answers a bare array with a `Link` header and takes a cursor. A list is an
 * array body, or an object body with one array property. A route GitHub has
 * retired declares no `200`, so it is no list and drops out.
 *
 * @param source - The text of `@octokit/openapi-types`' `types.d.ts`.
 */
export const extract = (source: string): ReadonlyArray<readonly [string, string | null]> => {
	const result = parseSync("types.d.ts", source);
	if (result.errors.length > 0) throw new Error(result.errors.map((e) => e.message).join("; "));
	const { body } = result.program as unknown as { readonly body: ReadonlyArray<Node> };
	const components = interfaceMembers(body, "components");
	const operations = new Map(interfaceMembers(body, "operations").map((member) => [keyOf(member), member]));

	/** Follow `components[…]` references to the type they name. */
	const follow = (node: Node | undefined): Node | undefined => {
		let at = node;
		for (let path = accessPath(at, "components"); path !== undefined; path = accessPath(at, "components")) {
			let members = components;
			for (const key of path) {
				at = propertyType(members, key);
				members = membersOf(at);
			}
			if (at === undefined) throw new Error(`components.${path.join(".")} is not declared`);
		}
		return at;
	};
	const isArray = (node: Node | undefined): boolean => {
		const type = follow(node);
		if (type?.type === "TSArrayType") return true;
		return (
			type?.type === "TSUnionType" &&
			Array.isArray(type.types) &&
			type.types.filter(isNode).some((member) => follow(member)?.type === "TSArrayType")
		);
	};

	const entries: Array<readonly [string, string | null]> = [];
	for (const path of interfaceMembers(body, "paths")) {
		const id = accessPath(propertyType(membersOf(annotationOf(path)), "get"), "operations")?.[0];
		if (id === undefined) continue;
		const route = `GET ${keyOf(path)}`;
		const operation = operations.get(id);
		if (operation === undefined) throw new Error(`${route}: operation ${id} is not declared`);
		const members = membersOf(annotationOf(operation));
		const query = membersOf(follow(propertyType(membersOf(propertyType(members, "parameters")), "query"))).map(keyOf);
		const ok = membersOf(follow(propertyType(membersOf(propertyType(members, "responses")), "200")));
		const json = follow(propertyType(membersOf(propertyType(ok, "content")), "application/json"));

		if (isArray(json)) {
			const linked = propertyType(membersOf(propertyType(ok, "headers")), "Link") !== undefined;
			if (query.includes("per_page") || (linked && CURSORS.some((cursor) => query.includes(cursor)))) {
				entries.push([route, null]);
			}
			continue;
		}
		if (!query.includes("per_page")) continue;
		const arrays = membersOf(json).filter((member) => isArray(annotationOf(member)));
		const only = arrays[0] === undefined ? undefined : keyOf(arrays[0]);
		if (only === undefined) continue;
		if (arrays.length === 1) {
			entries.push([route, only]);
			continue;
		}
		const chosen = SEVERAL_ARRAYS[route];
		if (chosen === undefined) {
			throw new Error(
				`${route}: several arrays (${arrays.map(keyOf).join(", ")}); name the paged one in SEVERAL_ARRAYS`,
			);
		}
		if (chosen !== null) entries.push([route, chosen]);
	}
	if (entries.length === 0) throw new Error("the description declares no paginating routes");
	return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
};

/** The generated module's full text. */
export const render = (entries: ReadonlyArray<readonly [string, string | null]>, version: string): string =>
	`// GENERATED FILE — do not edit by hand.
// Regenerate with: pnpm --filter @effected/github exec tsx lib/scripts/generate-paginating-routes.ts
//
// Every REST route that paginates, and the envelope key holding its items,
// read at build time from @octokit/openapi-types@${version} (types.d.ts).
// __test__/paginatingRoutes.test.ts fails when this file drifts from it.

/**
 * Every REST route that paginates, mapped to the key of its response envelope
 * that holds the page's items, or \`null\` when the response body is the array
 * itself.
 *
 * @remarks
 * Generated from GitHub's OpenAPI description. A paginated read of a route
 * with an envelope (\`{ total_count, items }\` and its kin) returns the inner
 * array's elements.
 *
 * @public
 */
export interface PaginatingRouteNamespaces {
${entries.map(([route, namespace]) => `\treadonly ${JSON.stringify(route)}: ${namespace === null ? "null" : JSON.stringify(namespace)};`).join("\n")}
}
`;

/** The generated text for the installed `@octokit/openapi-types`. */
export const generate = (): string => {
	const version = (require("@octokit/openapi-types/package.json") as { readonly version: string }).version;
	return render(extract(readFileSync(SOURCE, "utf8")), version);
};

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	writeFileSync(OUTPUT, generate());
	console.log(`wrote ${OUTPUT}`);
}
