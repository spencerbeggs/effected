// Regenerates src/internal/paginatingRoutes.ts:
//   pnpm --filter @effected/github exec tsx lib/scripts/generate-paginating-routes.ts
//
// Which REST routes paginate, and which key of a route's envelope holds its
// items, is a fact GitHub's OpenAPI description carries and
// `@octokit/plugin-paginate-rest` publishes as a generated declaration file
// (`PaginatingEndpoints`). This package no longer runs that plugin, so this
// script reads the declaration at build time and emits the route-to-namespace
// map `Rest.PaginatingRoute` and `Rest.Item` are typed from: `null` for a route
// whose body is the array itself, the envelope key (`"items"`,
// `"repositories"`, …) for one whose array sits inside an object.
//
// `@octokit/plugin-paginate-rest` and `oxc-parser` are devDependencies used
// ONLY here and in the tests; nothing under src/** imports either.
// __test__/paginatingRoutes.test.ts re-runs `generate` in memory and fails
// when the committed file differs, and checks the derived types against the
// plugin's own map route by route.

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

/** The declaration file the map is read from. */
export const SOURCE: string = resolve(PLUGIN_ROOT, "dist-types/generated/paginating-endpoints.d.ts");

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
	if (key.type === "Literal" && typeof key.value === "string") return key.value;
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
 * Every paginating route and its envelope key, in source order.
 *
 * @param source - The text of the plugin's `paginating-endpoints.d.ts`.
 */
export const extract = (source: string): ReadonlyArray<readonly [string, string | null]> => {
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

/** The generated module's full text. */
export const render = (entries: ReadonlyArray<readonly [string, string | null]>, version: string): string =>
	`// GENERATED FILE — do not edit by hand.
// Regenerate with: pnpm --filter @effected/github exec tsx lib/scripts/generate-paginating-routes.ts
//
// Every REST route that paginates, and the envelope key holding its items,
// read at build time from @octokit/plugin-paginate-rest@${version}
// (dist-types/generated/paginating-endpoints.d.ts, \`PaginatingEndpoints\`).
// __test__/paginatingRoutes.test.ts fails when this file drifts from it.

/**
 * Every REST route that paginates, mapped to the key of its response envelope
 * that holds the page's items, or \`null\` when the response body is the array
 * itself.
 *
 * @remarks
 * Generated from GitHub's OpenAPI description, through the route map
 * \`@octokit/plugin-paginate-rest\` publishes. A paginated read of a route
 * with an envelope (\`{ total_count, items }\` and its kin) returns the inner
 * array's elements.
 *
 * @public
 */
export interface PaginatingRouteNamespaces {
${entries.map(([route, namespace]) => `\treadonly ${JSON.stringify(route)}: ${namespace === null ? "null" : JSON.stringify(namespace)};`).join("\n")}
}
`;

/** The generated text for the installed plugin. */
export const generate = (): string => {
	const version = (
		JSON.parse(readFileSync(resolve(PLUGIN_ROOT, "package.json"), "utf8")) as { readonly version: string }
	).version;
	return render(extract(readFileSync(SOURCE, "utf8")), version);
};

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	writeFileSync(OUTPUT, generate());
	console.log(`wrote ${OUTPUT}`);
}
