import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

/**
 * The tree-shaking invariant, as a test rather than a promise.
 *
 * @remarks
 * The package this replaces put octokit, `@octokit/auth-app`'s OAuth arm,
 * CycloneDX and Sigstore behind one entry point, and the cost was real and
 * measured: one consumer whose only GitHub dependency was that package shipped
 * an eleven-line bundler ignore list for XML libraries it never invoked. The
 * failure was invisible until somebody measured a bundle.
 *
 * So the claim "a token-only consumer cannot reach the GitHub App JWT signer" is
 * checked here, structurally, by walking the **runtime** import graph of `src`.
 * `import type` is skipped because it is erased — which is also what makes the
 * generous use of `@octokit/types` free, and that is asserted too, as is the
 * absence of every other `@octokit/*` package from the runtime graph.
 *
 * What this does not prove is that a downstream bundler drops the unreferenced
 * module; that rests on `"sideEffects": false` (asserted below) plus the
 * module-per-file output the builder emits. What it does prove is the part we
 * control: no edge exists.
 */

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src");

/** Every `from "..."` specifier in a module, ignoring type-only imports. */
const runtimeSpecifiers = (source: string): ReadonlyArray<string> => {
	const specifiers: Array<string> = [];
	// Doc comments carry `@example` blocks with real import statements in them.
	// Stripping comments first is what stops this walker from "finding" an edge
	// that only exists in prose — which it did, on the first run.
	//
	// LINE comments must go FIRST, and the ordering is load-bearing rather than
	// stylistic. Prose containing a `/*`-bearing token — a glob like `src/*`, or
	// a scope like `@octokit/*` — opens a block comment as far as a regex is
	// concerned. Stripping blocks first therefore deletes everything from that
	// word to the end of the NEXT doc comment, imports included, and reports a
	// module as importing less than it does. That fails SILENTLY in the
	// permissive direction, which for a confinement test means passing for the
	// wrong reason. Blocks cannot nest, so once the fake openers are gone a real
	// `/*` inside a real block comment is harmless.
	const code = source.replace(/(^|\n)\s*\/\/.*/g, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
	const pattern = /(?:^|\n)\s*(?:import|export)\b([^;]*?)\bfrom\s*["']([^"']+)["']/g;
	for (const match of code.matchAll(pattern)) {
		const clause = match[1] ?? "";
		const specifier = match[2];
		if (specifier === undefined) continue;
		// `import type { X } from "y"` and `export type { X } from "y"` are erased.
		if (/^\s*type\b/.test(clause)) continue;
		specifiers.push(specifier);
	}
	return specifiers;
};

/** Every `src` file reachable at runtime from `entry`, `entry` included. */
const walk = (entry: string): ReadonlySet<string> => {
	const seen = new Set<string>();
	const queue = [resolve(SRC, entry)];
	while (queue.length > 0) {
		const file = queue.pop();
		if (file === undefined || seen.has(file)) continue;
		seen.add(file);
		for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
			if (specifier.startsWith(".")) queue.push(resolve(dirname(file), specifier.replace(/\.js$/, ".ts")));
		}
	}
	return seen;
};

/** Every bare (non-relative) specifier reachable at runtime from `entry`. */
const reachableBareImports = (entry: string): ReadonlySet<string> => {
	const bare = new Set<string>();
	for (const file of walk(entry)) {
		for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
			if (!specifier.startsWith(".")) bare.add(ModuleGraph.foldCoreModule(specifier));
		}
	}
	return bare;
};

// The signer is `@effected/jwt`, whose modules are reached by subpath: any of them counts.
const SIGNER = "@effected/jwt";
const reachesSigner = (entry: string): boolean =>
	[...reachableBareImports(entry)].some((specifier) => specifier === SIGNER || specifier.startsWith(`${SIGNER}/`));
// The in-house sealed-box primitives (copied `@noble` code) and the module that composes them.
const SEALED_BOX = ["crypto", "blake2b", "x25519", "xsalsa20poly1305"].map((name) => join("internal", `${name}.ts`));
const reachesSealedBox = (entry: string): ReadonlyArray<string> => {
	const files = [...walk(entry)].map((file) => file.slice(SRC.length + 1));
	return SEALED_BOX.filter((module) => files.includes(module));
};

describe("bundle reachability", () => {
	it("the walker does not lose imports after a /*-bearing token in prose", () => {
		// The discriminating case for the comment stripper, and the reason LINE
		// comments are removed first. `@octokit/*` in a doc comment opens a
		// phantom block comment; stripping blocks first ran that phantom to the
		// close of the NEXT doc comment and ate every import between. The walker
		// then reported FEWER edges than exist — and every assertion in this file
		// is of the form "does not reach", so a lost edge is a false PASS.
		// The token must sit in a LINE comment: inside a block comment a `/*` is
		// swallowed by its own comment and is harmless, so a fixture built that
		// way passes with or without the fix.
		const fixture = [
			"// Prose naming a scope like @octokit/* and a glob like src/* here.",
			'import { Octokit } from "@octokit/core";',
			"/** A real doc comment, whose close is the phantom's close. */",
			'import { sign } from "universal-github-app-jwt";',
			"export const x = [Octokit, sign];",
		].join("\n");
		assert.deepStrictEqual([...runtimeSpecifiers(fixture)], ["@octokit/core", "universal-github-app-jwt"]);
	});

	it("the App module DOES reach the JWT signer", () => {
		// The control. Without it, the assertion below could pass because the
		// walker is broken rather than because the edge is absent.
		assert.isTrue(reachesSigner("GitHubApp.ts"));
	});

	it("the secret writer DOES reach the sealed-box primitives", () => {
		// The control for the confinement below: without it that assertion could
		// pass because the walker is broken rather than because the edge is absent.
		assert.deepStrictEqual(reachesSealedBox("RepositorySecret.ts"), SEALED_BOX);
	});

	it("nothing but the secret writer reaches the sealed-box primitives", () => {
		// The X25519, HSalsa20/XSalsa20-Poly1305 and BLAKE2b copies exist for one
		// member: encrypting a secret before PUT. Every other resource service must
		// stay clear of them, or a consumer who never writes a secret still pays for
		// the crypto in their graph.
		//
		// Derived from the directory rather than hardcoded: a NEW module that
		// imports the crypto would otherwise pass this test until someone
		// remembered to add it to a list, which is the failure mode a
		// confinement assertion exists to remove.
		const others = readdirSync(SRC)
			.filter((name) => name.endsWith(".ts") && name !== "index.ts" && name !== "RepositorySecret.ts")
			.sort();
		for (const entry of others) {
			assert.deepStrictEqual(
				reachesSealedBox(entry),
				[],
				`${entry} reaches the sealed box — it has leaked out of RepositorySecret`,
			);
		}
	});

	it("the sealed box reaches no third-party package and no builtin", () => {
		// The primitives are in-house copies; `tweetnacl` and `blakejs` are test
		// oracles. A runtime import of either, or of any `node:` module, would
		// undo the point of copying and tie the module to a runtime.
		const sealedBoxFiles = SEALED_BOX.map((module) => resolve(SRC, module));
		for (const file of sealedBoxFiles) {
			const bare = runtimeSpecifiers(readFileSync(file, "utf8")).filter((specifier) => !specifier.startsWith("."));
			assert.isFalse(
				bare.some((specifier) => /^(tweetnacl|blakejs)$/.test(specifier) || specifier.startsWith("node:")),
				`${file} imports ${bare.join(", ")}`,
			);
		}
		assert.deepStrictEqual(
			[...reachableBareImports("RepositorySecret.ts")].filter((specifier) => /tweetnacl|blakejs/.test(specifier)),
			[],
		);
		const manifest = JSON.parse(readFileSync(resolve(SRC, "..", "package.json"), "utf8")) as {
			dependencies?: Record<string, string>;
			devDependencies?: Record<string, string>;
		};
		for (const oracle of ["tweetnacl", "blakejs"]) {
			assert.isUndefined(manifest.dependencies?.[oracle], `${oracle} must not be a runtime dependency`);
			assert.isDefined(manifest.devDependencies?.[oracle], `${oracle} is the test oracle`);
		}
	});

	it("a token-only client does NOT reach the JWT signer", () => {
		const reachable = reachableBareImports("GitHubClient.ts");
		assert.isFalse(
			reachesSigner("GitHubClient.ts"),
			`GitHubClient reaches ${SIGNER} — layerFromApp's dependency has leaked into the token path`,
		);
		assert.isTrue(reachable.has("@effected/http/HttpMetrics"), "but it does reach the transport it needs");
	});

	it("no octokit runtime: a one-import of GitHubClient.layerFromToken reaches no @octokit/* module", () => {
		// The route expansion, the request call and the Link-header walk are the
		// package's own (`internal/endpoint.ts`, `internal/transport.ts`); octokit
		// survives as `@octokit/types`, which is types only. A one-import bundle
		// of the token layer starts at the module that defines it, so the walk
		// from `GitHubClient.ts` is that bundle's graph, and the entry point and
		// the App module cover every other construct.
		const octokit = (entry: string) =>
			[...reachableBareImports(entry)].filter((specifier) => specifier.startsWith("@octokit/")).sort();
		// The control: the same predicate over the same walker finds a runtime
		// octokit import, and the walker does see `@octokit/types` as an import
		// (type-only, so erased), so an empty answer below is not a blind walk.
		assert.deepStrictEqual(
			[
				...runtimeSpecifiers(
					'import { Octokit } from "@octokit/core";\nimport type { Endpoints } from "@octokit/types";',
				),
			],
			["@octokit/core"],
		);
		assert.include(readFileSync(resolve(SRC, "internal", "transport.ts"), "utf8"), 'from "@octokit/types"');
		assert.isTrue(
			[...walk("GitHubClient.ts")].some((file) => file.endsWith(join("internal", "transport.ts"))),
			"control: the walk reaches the transport that replaced octokit",
		);
		assert.deepStrictEqual(octokit("GitHubClient.ts"), [], "GitHubClient.ts");
		assert.deepStrictEqual(octokit("index.ts"), [], "index.ts");
		assert.deepStrictEqual(octokit("GitHubApp.ts"), [], "GitHubApp.ts");
		// Every module, internal/ included, so a new one cannot bring it back
		// through a file the entry walks have not reached yet.
		const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"));
		assert.include(files, join("internal", "endpoint.ts"), "control: the scan sees internal/");
		const offenders = files.filter((name) =>
			runtimeSpecifiers(readFileSync(resolve(SRC, name), "utf8")).some((specifier) =>
				specifier.startsWith("@octokit/"),
			),
		);
		assert.deepStrictEqual(offenders, [], "src module(s) importing an @octokit/* package at runtime");
		// The runtime packages are test oracles and generator inputs only.
		const manifest = JSON.parse(readFileSync(resolve(SRC, "..", "package.json"), "utf8")) as {
			dependencies?: Record<string, string>;
			devDependencies?: Record<string, string>;
		};
		for (const oracle of ["@octokit/core", "@octokit/endpoint", "@octokit/plugin-paginate-rest"]) {
			assert.isUndefined(manifest.dependencies?.[oracle], `${oracle} must not be a runtime dependency`);
			assert.isDefined(manifest.devDependencies?.[oracle], `${oracle} is a test oracle`);
		}
		assert.deepStrictEqual(
			Object.keys(manifest.dependencies ?? {}).filter((name) => name.startsWith("@octokit/")),
			["@octokit/types"],
		);
	});

	it("the Actions OIDC verifier reaches @effected/jwt but not the REST transport", () => {
		// A service that only verifies runner tokens must not link the REST
		// client. The first assertion is the control: it proves the walker sees
		// this module's edges, so the absence after it is not a broken walker.
		// `@effected/telemetry` seals its span, with no graph beyond `effect`.
		const reachable = reachableBareImports("ActionsOidc.ts");
		assert.isTrue(reachesSigner("ActionsOidc.ts"), "ActionsOidc reaches @effected/jwt");
		assert.isFalse(
			[...reachable].some((specifier) => /^@effected\/http(?:\/|$)/.test(specifier)),
			"ActionsOidc reaches the REST transport",
		);
		assert.deepStrictEqual([...reachable].sort(), ["@effected/jwt/Oidc", "@effected/telemetry/SpanSeal", "effect"]);
	});

	it("the installation token store reaches neither the JWT signer nor the App module", () => {
		// A store implementation (KV, a Durable Object, D1) imports this module to
		// implement the seam; it must not drag in the signer to do so. The App
		// module reaching the store is the control: it proves the walker sees the
		// edge between the two, so the absence below is not a broken walker.
		assert.isTrue(
			[...walk("GitHubApp.ts")].some((file) => file.endsWith("InstallationTokenStore.ts")),
			"control: GitHubApp imports the store",
		);
		assert.isFalse(reachesSigner("InstallationTokenStore.ts"));
		const reached = walk("InstallationTokenStore.ts");
		assert.isFalse(
			[...reached].some((file) => file.endsWith("GitHubApp.ts")),
			"InstallationTokenStore reaches GitHubApp.ts",
		);
		assert.deepStrictEqual([...reachableBareImports("InstallationTokenStore.ts")].sort(), ["effect"]);
	});

	it("the OAuth user flow reaches neither the REST transport nor the JWT signer", () => {
		// A Worker that only signs users in imports this module; it must link
		// neither the REST transport nor the App signer. The client module
		// reaching the transport is the control: it proves the walker sees that
		// edge, so its absence here is not a broken walker. `effect/http` is core's
		// `HttpClient`, the application's transport, which the flow requires;
		// `@effected/http` counts its attempts and keeps trace context in, with no
		// graph beyond `effect`, and `@effected/telemetry`, which seals the spans,
		// has none either.
		assert.isTrue(
			[...walk("GitHubClient.ts")].some((file) => file.endsWith(join("internal", "transport.ts"))),
			"control: the client reaches the REST transport",
		);
		assert.isFalse(
			[...walk("GitHubUserAuth.ts")].some((file) => file.endsWith(join("internal", "transport.ts"))),
			"GitHubUserAuth reaches the REST transport",
		);
		assert.deepStrictEqual(
			[...reachableBareImports("GitHubUserAuth.ts")].sort(),
			[
				"@effected/crypto/HttpRedaction",
				"@effected/http/HttpMetrics",
				"@effected/http/HttpTracing",
				"@effected/http/ResponseBody",
				"@effected/telemetry/SpanSeal",
				"effect",
				"effect/encoding",
				"effect/http",
			],
			"GitHubUserAuth.ts",
		);
	});

	it("the octokit type package is reachable only as types", () => {
		// `@octokit/types` ships no JavaScript at all, and the paginating-route map
		// generated from `plugin-paginate-rest` is an interface. Leaning on them
		// costs zero runtime bytes, which is why this package types every endpoint
		// rather than none.
		// `Rest.ts` holds types alone, so nothing of it is left at run time.
		const source = readFileSync(resolve(SRC, "Rest.ts"), "utf8");
		assert.include(source, 'from "@octokit/types"', "control: the module does name the package");
		assert.deepStrictEqual([...reachableBareImports("Rest.ts")], []);
	});

	it("the retry policy, the page options and the bot identity each reach effect alone", () => {
		// Each is a value a consumer builds without a client, so importing one
		// module must bring no sibling with it. The client reaching the policy is
		// the control that the walk follows an edge to such a module.
		assert.include([...walk("GitHubClient.ts")], resolve(SRC, "RetryPolicy.ts"), "control: the client reaches it");
		for (const entry of ["RetryPolicy.ts", "PageOptions.ts", "BotIdentity.ts"]) {
			assert.deepStrictEqual([...walk(entry)], [resolve(SRC, entry)], `${entry} reaches a sibling`);
			assert.deepStrictEqual([...reachableBareImports(entry)], ["effect"], entry);
		}
	});

	it("the repository patch builder reaches effect alone, and never the repository service", () => {
		// The service sends the patch and its module publishes the GraphQL-only
		// settings the builder refuses; an import back to it would be a cycle, and
		// would link the client into a module that only builds a value. The
		// service reaching the shared record is the control.
		const settings = resolve(SRC, "internal", "graphqlOnlySettings.ts");
		assert.include([...walk("GitHubRepository.ts")], settings, "control: the service reaches the record");
		const reached = [...walk("RepositoryPatch.ts")];
		assert.include(reached, settings);
		assert.deepStrictEqual(
			reached.filter((file) => !file.startsWith(join(SRC, "internal"))),
			[resolve(SRC, "RepositoryPatch.ts")],
		);
		assert.deepStrictEqual([...reachableBareImports("RepositoryPatch.ts")], ["effect"]);
	});

	it("the pure classes reach nothing but effect", () => {
		// `effect/http/Headers` reads a `retry-after` date. Core's own `Schema`
		// imports it, so a module that declares a schema carries it already.
		assert.deepStrictEqual(
			[...reachableBareImports("GitHubError.ts")].sort(),
			["effect", "effect/http/Headers"],
			"GitHubError.ts",
		);
		// `@effected/crypto` for `HttpRedaction`, which the kept-cause scrubber
		// builds on; it is pure, with an `effect` peer and nothing else.
		assert.deepStrictEqual(
			[...reachableBareImports("GraphQL.ts")].sort(),
			["@effected/crypto/HttpRedaction", "effect", "effect/http/Headers"],
			"GraphQL.ts",
		);
	});

	it("the issue reference grammar reaches nothing but effect", () => {
		// A commit-message rule or a changeset harvester imports the grammar and
		// calls no API, so the module must bring it no client code. The walk
		// visiting one file says the module has no sibling either; the client
		// reaching several is the control that the walk follows relative imports.
		assert.isAbove(walk("GitHubClient.ts").size, 1, "control: the walk follows relative imports");
		// Every specifier the module's own text names: a type-only import, a bare
		// `import "..."` and a dynamic `import(...)` count too.
		const named = ModuleGraph.specifiers(readFileSync(resolve(SRC, "IssueReferences.ts"), "utf8"));
		assert.isNotEmpty(named, "control: the scan finds the module's imports");
		assert.deepStrictEqual([...new Set(named.map(ModuleGraph.foldCoreModule))], ["effect"]);
		assert.deepStrictEqual([...walk("IssueReferences.ts")], [resolve(SRC, "IssueReferences.ts")]);
		assert.deepStrictEqual([...reachableBareImports("IssueReferences.ts")], ["effect"]);
	});

	it("no module but the entrypoint imports the issue reference grammar", () => {
		// The other direction: a consumer of the client does not pay for the
		// grammar. The entrypoint is the control that the filter finds an importer.
		const importers = readdirSync(SRC, { recursive: true, encoding: "utf8" })
			.filter((name) => name.endsWith(".ts"))
			.filter((name) =>
				runtimeSpecifiers(readFileSync(resolve(SRC, name), "utf8")).some((specifier) =>
					specifier.endsWith("/IssueReferences.js"),
				),
			);
		assert.deepStrictEqual(importers, ["index.ts"]);
	});

	it("the entrypoint exports every name of the issue reference grammar", async () => {
		const values = [
			"CLOSING_KEYWORDS",
			"REFERENCE_KEYWORDS",
			"collectReferenceLists",
			"harvestIssueReferences",
			"harvestReferenceLists",
			"keywordFamily",
			"parseBareLineReference",
			"parseBareLines",
			"parseClosingList",
			"parseClosingLists",
			"parseReferenceList",
			"parseReferenceLists",
		];
		const types = [
			"BareLineReference",
			"ClosingKeyword",
			"ClosingList",
			"HarvestedReferenceList",
			"IssueKeywordFamily",
			"IssueReference",
			"ReferenceKeyword",
			"ReferenceList",
		];
		const entry: Record<string, unknown> = await import("../src/index.js");
		assert.deepStrictEqual(
			values.filter((name) => entry[name] === undefined),
			[],
			"value(s) the entrypoint does not export",
		);
		// A type leaves nothing to look up at run time, so the export clause is read instead.
		const [, clause = ""] =
			/export \{([^}]*)\} from "\.\/IssueReferences\.js"/.exec(readFileSync(resolve(SRC, "index.ts"), "utf8")) ?? [];
		const named = clause.split(",").map((name) => name.trim());
		assert.sameMembers(
			named.filter((name) => name !== ""),
			[...values, ...types.map((name) => `type ${name}`)],
		);
	});

	it("the package declares itself side-effect free", () => {
		// The other half of the mechanism: without this a bundler must assume
		// evaluating an unreferenced module matters, and keeps it.
		const manifest = JSON.parse(readFileSync(resolve(SRC, "..", "package.json"), "utf8")) as {
			sideEffects?: unknown;
		};
		assert.strictEqual(manifest.sideEffects, false);
	});

	it("reaches no node: builtin, and a future one fails HERE rather than as a fake missing dependency", () => {
		// Two properties in one assertion. First, this package's source reaches no
		// builtin, which is worth pinning rather than assuming: a `node:` import is
		// the smell the consolidated-core rule warns about, so a new one should be
		// a deliberate edit to this line.
		//
		// Second, the declared-dependency check below now SKIPS builtins. It used
		// to classify any non-relative specifier as a package, so the first builtin
		// to appear anywhere in the reachable graph would have failed that check
		// with "node:x is imported but not declared" — blaming the manifest for a
		// package that did nothing wrong. It had simply never happened, because
		// nothing reachable had imported one. Reported by @spencerbeggs/reposets
		// (2026-08-13) while porting modules that would have.
		const builtins = [...reachableBareImports("index.ts"), ...reachableBareImports("GitHubApp.ts")]
			.filter((specifier) => specifier.startsWith("node:"))
			.sort();
		assert.deepStrictEqual(builtins, []);
	});

	it("names no Node Buffer anywhere in src, so it runs on a Worker without nodejs_compat", () => {
		// `Buffer` is a Node global, not an import, so neither the bare-import
		// walk nor the node: check above can see it. A Worker without the
		// nodejs_compat flag throws a ReferenceError the first time such a line
		// runs, which for CheckRun's byte cap was the first update or complete.
		// The fixture is the positive control: it proves the pattern finds a real
		// use and ignores one that only exists in a comment.
		const usesBuffer = (source: string): boolean =>
			/\bBuffer\b/.test(source.replace(/(^|\n)\s*\/\/.*/g, "$1").replace(/\/\*[\s\S]*?\*\//g, ""));
		assert.isTrue(usesBuffer('const n = Buffer.byteLength(value, "utf8");'), "control: a real use is found");
		assert.isFalse(usesBuffer("/** Unlike Buffer, this is portable. */\n// Buffer\nconst n = 1;"), "prose is not");
		const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
			.filter((name) => name.endsWith(".ts"))
			.sort();
		assert.isAbove(files.length, 20, "control: the walk sees the source tree, internal/ included");
		assert.include(files, join("internal", "ids.ts"));
		const offenders = files.filter((name) => usesBuffer(readFileSync(resolve(SRC, name), "utf8")));
		assert.deepStrictEqual(offenders, [], "src module(s) that name the Node Buffer global");
	});

	it("every module in src/ is reachable from the entrypoint", () => {
		// The gap this closes: a module can exist, compile, build warning-free and
		// pass its own tests while being importable by nobody, because 18 of this
		// package's 19 test files import `../src/<Module>.js` directly and only one
		// goes through `../src/index.js`. A suite is therefore no evidence at all
		// that an export is reachable.
		//
		// It bit for real: a ported `RepositorySettings` module was never added to
		// the entrypoint, because a `type RepositorySettings` was already exported
		// there and the collision was silent — tsc, the bundler and API Extractor
		// all said nothing, since a valid export with that name existed. Ten green
		// tests, zero warnings, unreachable. Found by @spencerbeggs/reposets,
		// 2026-08-13, only by trying to consume it.
		const modules = readdirSync(SRC)
			.filter((name) => name.endsWith(".ts") && name !== "index.ts")
			.map((name) => name.replace(/\.ts$/, ""))
			.sort();
		const entry = readFileSync(resolve(SRC, "index.ts"), "utf8");
		const unreachable = modules.filter((name) => !entry.includes(`"./${name}.js"`));
		assert.deepStrictEqual(unreachable, [], "module(s) in src/ that the entrypoint never re-exports");
	});

	it("every runtime dependency is declared", () => {
		// A package you import but do not declare is how a peer closure rots.
		const manifest = JSON.parse(readFileSync(resolve(SRC, "..", "package.json"), "utf8")) as {
			dependencies?: Record<string, string>;
			peerDependencies?: Record<string, string>;
		};
		const declared = new Set([
			...Object.keys(manifest.dependencies ?? {}),
			...Object.keys(manifest.peerDependencies ?? {}),
		]);
		const used = new Set([...reachableBareImports("index.ts"), ...reachableBareImports("GitHubApp.ts")]);
		for (const specifier of used) {
			// A `node:` builtin is not a package and can never appear in a manifest.
			// Treating one as a package failed this check for a package that did
			// nothing wrong; it had simply never happened, because nothing in the
			// reachable graph had imported a builtin yet. Reported by
			// @spencerbeggs/reposets (2026-08-13) while porting modules that would.
			if (specifier.startsWith("node:")) continue;
			const packageName = specifier.startsWith("@")
				? specifier.split("/").slice(0, 2).join("/")
				: specifier.split("/")[0];
			assert.isTrue(declared.has(packageName ?? specifier), `${specifier} is imported but not declared`);
		}
	});
});
