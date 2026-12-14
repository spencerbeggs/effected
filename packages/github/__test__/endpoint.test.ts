import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { endpoint as octokitEndpoint } from "@octokit/endpoint";
import type { EndpointDefaults } from "../src/internal/endpoint.js";
import { DEFAULT_ACCEPT, endpoint, expandTemplate } from "../src/internal/endpoint.js";

/**
 * Route expansion against its oracle.
 *
 * @remarks
 * `src/internal/endpoint.ts` is a port of `@octokit/endpoint`, which this
 * package sent every request through until it dropped octokit's runtime. The
 * oracle stays as a devDependency, as `tweetnacl` does for the sealed box, and
 * this suite compares the two over every route string the package sends
 * (derived from the source, so a new route is covered the day it is written)
 * and over the template forms and parameter shapes the routes can carry: the
 * method, the URL with its percent-encoding, the headers and the body must
 * match exactly.
 */

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src");
const USER_AGENT = "probe/1.0 @effected/github";

/** Both expansions over the same defaults. */
const both = (baseUrl: string) => {
	const defaults: EndpointDefaults = { baseUrl, headers: { accept: DEFAULT_ACCEPT, "user-agent": USER_AGENT } };
	const oracle = octokitEndpoint.defaults({
		baseUrl,
		headers: { "user-agent": USER_AGENT },
		mediaType: { previews: [], format: "" },
	});
	return {
		ours: (route: string, params: Record<string, unknown>) => endpoint(defaults, route, params),
		theirs: (route: string, params: Record<string, unknown>) => {
			const { method, url, headers, body } = oracle(route, params as never) as unknown as Record<string, unknown>;
			return body === undefined ? { method, url, headers } : { method, url, headers, body };
		},
	};
};

/** A comparable rendering: a null-prototype body compares by its entries. */
const plain = (value: unknown): unknown =>
	JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? `${v}n` : v)));

const assertSame = (baseUrl: string, route: string, params: Record<string, unknown>, label = route) => {
	const { ours, theirs } = both(baseUrl);
	assert.deepStrictEqual(plain(ours(route, params)), plain(theirs(route, params)), label);
};

/** Every `"<METHOD> <path>"` route literal under src/, prose excluded by the closing quote. */
const routesInSource = (): ReadonlyArray<string> => {
	const routes = new Set<string>();
	const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"));
	for (const file of files) {
		const text = readFileSync(join(SRC, file), "utf8");
		for (const match of text.matchAll(/["'`]((?:GET|POST|PUT|PATCH|DELETE|HEAD) (?:\/|https?:)[^"'`\s]*)["'`]/g)) {
			if (match[1] !== undefined && !match[1].includes("${")) routes.add(match[1]);
		}
	}
	return [...routes].sort();
};

/** The values a path parameter is filled with, cycled, chosen to exercise the encoder. */
const PATH_VALUES: ReadonlyArray<unknown> = [
	"acme",
	"wid get",
	"heads/fé@t#1?x",
	"a+b&c=d;e,f",
	"100%",
	42,
	"Ünï/cödé ✓",
	"x(y)*!'~",
	"sha256:ab",
	"refs/tags/v1.0.0[bot]",
];

const paramsFor = (route: string, offset: number, extra: Record<string, unknown>): Record<string, unknown> => {
	const names = (route.match(/\{[^{}]+\}/g) ?? []).flatMap((expression) =>
		expression.replace(/^\{[+#./;?&]?|\}$/g, "").split(","),
	);
	const params: Record<string, unknown> = {};
	names.forEach((name, index) => {
		params[name.replace(/[:*].*$/, "")] = PATH_VALUES[(index + offset) % PATH_VALUES.length];
	});
	return { ...params, ...extra };
};

const QUERY_EXTRAS = { state: "open", labels: "a,b c", per_page: 100, page: 2, sort: "created", flag: false };
const BODY_EXTRAS = { title: "t é + & = ?", body: "line\nline", nested: { a: [1, null, "x"] }, draft: false };

describe("route expansion matches @octokit/endpoint", () => {
	const routes = routesInSource();

	it("the inventory sees the package's routes", () => {
		// The control: an empty or truncated inventory would pass every comparison below.
		assert.isAbove(routes.length, 100);
		for (const route of [
			"GET /repos/{owner}/{repo}",
			"PATCH /repos/{owner}/{repo}",
			"DELETE /repos/{owner}/{repo}/git/refs/{ref}",
			"POST /repos/{owner}/{repo}/releases/{release_id}/assets{?name,label}",
			"POST /graphql",
		]) {
			assert.include(routes, route);
		}
	});

	it("every route the package sends, with tricky path values and the extras its method takes", () => {
		for (const [index, route] of routes.entries()) {
			const isQuery = /^(GET|HEAD) /.test(route);
			for (const offset of [0, 3, 6]) {
				assertSame(
					"https://api.github.com",
					route,
					paramsFor(route, index + offset, isQuery ? QUERY_EXTRAS : BODY_EXTRAS),
				);
			}
			assertSame("https://api.github.com", route, paramsFor(route, index, {}), `${route} with no extras`);
			assertSame("https://ghe.example/api/v3/", route, paramsFor(route, index, QUERY_EXTRAS), `${route} on GHES`);
		}
	});

	it("every route, with a data body, call headers and a media-type format", () => {
		for (const [index, route] of routes.entries()) {
			assertSame(
				"https://api.github.com",
				route,
				paramsFor(route, index, {
					data: { name: "x", owner: "inside data stays", config: { url: "https://hook.example" } },
					headers: { "Content-Type": "application/zip", "X-GitHub-Api-Version": "2022-11-28", "x-num": 7 },
					mediaType: { format: "raw" },
				}),
				`${route} with options`,
			);
		}
	});
});

describe("template forms and parameter shapes", () => {
	const cases: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
		["GET /x/{a}", { a: "" }],
		["GET /x/{a}", { a: null }],
		["GET /x/{a}", { a: undefined, b: undefined }],
		["GET /x/{a}", { a: 12345678901234567890n }],
		["GET /x/{a}", { a: true }],
		["GET /x/{+path}", { path: "dir/sub dir/file%20name.md?#[x]" }],
		["GET /x{#frag}", { frag: "a b/c" }],
		["GET /x/file{.ext}", { ext: "tar gz" }],
		["GET /x{/seg}", { seg: "a/b" }],
		["GET /x{;p,q}", { p: "1 2", q: "" }],
		["GET /x{?a,b,c}", { a: "1 2", b: "" }],
		["GET /x{?a,b}", {}],
		["GET /x?fixed=1{&c}", { c: "z&y" }],
		["GET /x{?list*}", { list: ["a b", null, "c"] }],
		["GET /x{?list}", { list: ["a", "b c"] }],
		["GET /x{?obj}", { obj: { k: "v w", n: null } }],
		["GET /x{?obj*}", { obj: { k: "v w", z: 1 } }],
		["GET /x{/list*}", { list: ["a", "b"] }],
		["GET /x/{a:3}", { a: "abcdef" }],
		["GET /x/:owner/:repo", { owner: "o p", repo: "r" }],
		["GET /x/{a}/", { a: "b" }],
		["GET /", {}],
		["/repos/{owner}", { owner: "only-a-path" }],
		["GET https://api.github.com/x/{a}", { a: "b c" }],
		["GET /search/issues", { q: "repo:o/r is:pr+label:bug x&y", per_page: 3 }],
		["GET /x", { arr: ["a", "b c"], obj: { k: 1 }, num: 1.5, nul: null }],
		["HEAD /x/{a}", { a: "b", extra: "q" }],
		["DELETE /x/{a}", { a: "b", extra: "in the body" }],
		["DELETE /x/{a}", { a: "b" }],
		["PUT /x/{a}", { a: "b" }],
		["PATCH /x", {}],
		["POST /x", { data: "raw string body" }],
		["POST /x", { data: [1, 2] }],
		["POST /x", { data: undefined }],
		["POST /x", { __proto__: null, a: 1 } as Record<string, unknown>],
		["GET /x", { method: "DELETE", extra: 1 }],
		["GET /x", { url: "/y/{z}", z: "w v" }],
		["GET /x", { baseUrl: "https://other.example" }],
		["POST /x", { headers: { Accept: "application/octet-stream" }, mediaType: { format: "raw" } }],
		[
			"POST /x",
			{
				headers: { accept: "application/vnd.github.v3+json,application/vnd.github.foo+json" },
				mediaType: { format: "diff" },
			},
		],
		["POST /graphql", { mediaType: { previews: ["merge-info-preview", "bane"] }, data: { query: "q" } }],
		["POST /graphql", { mediaType: { previews: ["bane"], format: "raw" } }],
		["POST /graphql", { headers: { accept: "application/vnd.github.merge-info-preview+json" }, data: { query: "q" } }],
		["POST /x", { headers: { "content-type": "text/plain", "X-Undefined": undefined } }],
	];

	for (const [route, params] of cases) {
		it(`${route} ${JSON.stringify(params, (_k, v) => (typeof v === "bigint" ? `${v}n` : v))}`, () => {
			assertSame("https://api.github.com", route, params);
		});
	}

	it("expandTemplate encodes path values with encodeURIComponent plus !'()*", () => {
		// Pinned literally as well as against the oracle, so the oracle and the
		// port cannot drift together.
		assert.strictEqual(expandTemplate("/r/{ref}", { ref: "heads/a b(1)*!'" }), "/r/heads%2Fa%20b%281%29%2A%21%27");
		assert.strictEqual(expandTemplate("/r/{+path}", { path: "a b/c%20d" }), "/r/a%20b/c%20d");
	});
});
