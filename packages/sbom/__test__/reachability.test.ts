// The confinement invariant, as a test rather than a promise.
//
// This package is two independent capabilities in one: emitting an SBOM is pure
// computation over a manifest, and signing is network-bound cryptography
// against Fulcio and Rekor. A consumer that only wants an SBOM must not pull
// the signing clients into its bundle — the failure the package this replaces
// shipped, where one consumer carried an eleven-line bundler ignore list for
// XML libraries it never invoked.
//
// So the claim is checked structurally, by walking the RUNTIME import graph of
// `src`. `import type` is skipped because it is erased. What this does not
// prove is that a downstream bundler drops an unreferenced module; that rests
// on `"sideEffects": false` (asserted below) plus the module-per-file output
// the builder emits. What it does prove is the part we control: no edge exists.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src");

/** Every `from "..."` specifier in a module, ignoring type-only imports. */
const runtimeSpecifiers = (source: string): ReadonlyArray<string> => {
	// Doc comments carry `@example` blocks with real import statements in them,
	// so comments come out first or the walker "finds" edges that exist only in
	// prose — a trap the sibling suites hit for real.
	//
	// LINE comments must go FIRST, and that ordering is load-bearing rather than
	// stylistic. This package's own prose contains the token `@sigstore/*`, whose
	// `/*` opens a block comment as far as a regex is concerned; stripping blocks
	// first therefore deleted everything from that word to the end of the next
	// doc comment — imports included — and reported a module that imports
	// `effect` as importing nothing at all. It failed SILENTLY in the safe
	// direction, which is the worst direction for a confinement test.
	const code = source.replace(/(^|\n)\s*\/\/.*/g, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
	const pattern = /(?:^|\n)\s*(?:import|export)\b([^;]*?)\bfrom\s*["']([^"']+)["']/g;
	const specifiers: Array<string> = [];
	for (const match of code.matchAll(pattern)) {
		const clause = match[1] ?? "";
		const specifier = match[2];
		if (specifier === undefined) continue;
		if (/^\s*type\b/.test(clause)) continue;
		specifiers.push(specifier);
	}
	return specifiers;
};

/** What is reachable at runtime from `entry`: the package's own files, and every bare (non-relative) specifier. */
const reachable = (entry: string): { readonly files: ReadonlySet<string>; readonly bare: ReadonlySet<string> } => {
	const seen = new Set<string>();
	const bare = new Set<string>();
	const queue = [resolve(SRC, entry)];
	while (queue.length > 0) {
		const file = queue.pop();
		if (file === undefined || seen.has(file)) continue;
		seen.add(file);
		for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
			if (specifier.startsWith(".")) {
				queue.push(resolve(dirname(file), specifier.replace(/\.js$/, ".ts")));
			} else {
				// A core Effect module (`effect/Schema`) counts as `effect`; a grouped subpath (`effect/http`) keeps its name.
				bare.add(specifier.replace(/^effect\/[A-Z][^/]*$/, "effect"));
			}
		}
	}
	return { files: seen, bare };
};

const reachableBareImports = (entry: string): ReadonlySet<string> => reachable(entry).bare;

/** Whether `entry` reaches the clients that sign: Fulcio's and Rekor's, over HTTP. */
const reachesSigning = (entry: string): boolean => {
	const { files, bare } = reachable(entry);
	return bare.has("effect/http") || files.has(resolve(SRC, "internal", "send.ts"));
};

/** Everything a consumer can reach without ever naming the signer. */
const PURE_MODULES = [
	"SbomDocument.ts",
	"Sbom.ts",
	"SbomMetadataSource.ts",
	"NtiaReport.ts",
	"InTotoStatement.ts",
	"SlsaProvenance.ts",
	"SigstoreBundle.ts",
];

describe("bundle reachability", () => {
	it("the walker does not lose imports after a /*-bearing token in prose", () => {
		// The stripper's own regression test, self-contained rather than relying on
		// the real sources. Every other assertion here happens to discriminate only
		// because this package's prose contains `@sigstore/*` in a line comment;
		// reword those comments and the ordering bug becomes undetectable again,
		// with the suite still green. This fixture cannot be reworded away.
		//
		// The token must sit in a LINE comment. Inside a block comment a `/*` is
		// swallowed by its own container and cannot open anything, so a
		// block-comment fixture passes with or without the fix — a fixture that
		// proves nothing, which is the trap this test exists to avoid.
		const fixture = [
			"// Prose naming a scope like @sigstore/* and a glob like src/* here.",
			'import { Schema } from "effect";',
			"/** A real doc comment, whose close is the phantom comment's close. */",
			'import { License } from "@effected/spdx";',
			"export const x = [Schema, License];",
		].join("\n");
		assert.deepStrictEqual([...runtimeSpecifiers(fixture)], ["effect", "@effected/spdx"]);
	});

	it("the signer DOES reach the signing clients", () => {
		// The control. Without it, every assertion below could pass because the
		// walker is broken rather than because the edge is absent — the classic
		// test that cannot fail.
		assert.isTrue(reachesSigning("SigstoreSigner.ts"));
		const { files, bare } = reachable("SigstoreSigner.ts");
		for (const name of ["fulcio.ts", "rekor.ts", "send.ts"]) assert.isTrue(files.has(resolve(SRC, "internal", name)));
		assert.isTrue(bare.has("effect/http"));
	});

	it("no source module imports @sigstore/* or a node: module", () => {
		// The library is a devDependency, for tests to compare against. Every file
		// is read, so one that nothing imports is held too. Type-only imports
		// count here: a published declaration would name the package.
		const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
		assert.include(files, "SigstoreSigner.ts");
		for (const file of files) {
			const source = readFileSync(resolve(SRC, file), "utf8");
			assert.notMatch(source, /(?:from|import)\s*\(?\s*["'](?:@sigstore\/|node:)/, file);
		}
	});

	it("no pure module reaches the signing clients", () => {
		for (const entry of PURE_MODULES) {
			assert.isFalse(reachesSigning(entry), `${entry} reaches the signing clients`);
		}
	});

	it("the bundle VALUE is reachable without the signer", () => {
		// `SigstoreBundle` is its own module precisely so a verifier — or anything
		// that merely stores or forwards a bundle — can name the shape without
		// loading Fulcio's client.
		assert.deepStrictEqual([...reachableBareImports("SigstoreBundle.ts")].sort(), ["effect"]);
	});

	it("only the signer reaches the identity contract, and it is @effected/jwt/IdentityToken alone", () => {
		// `@effected/jwt/IdentityToken` reaches nothing but `effect` (pinned by jwt's
		// own reachability suite), so the signer links no JWT code through it, as
		// long as it names no other specifier of jwt. The root would bring all of
		// it. The pure half must not reach jwt at all.
		const jwtOf = (entry: string) =>
			[...reachableBareImports(entry)].filter((specifier) => /^@effected\/jwt(?:\/|$)/.test(specifier));
		assert.deepStrictEqual(jwtOf("SigstoreSigner.ts"), ["@effected/jwt/IdentityToken"]);
		for (const entry of PURE_MODULES) {
			assert.deepStrictEqual(jwtOf(entry), [], `${entry} reaches @effected/jwt`);
		}
	});

	it("the SBOM half reaches only effect and the kit packages it derives from", () => {
		assert.deepStrictEqual([...reachableBareImports("Sbom.ts")].sort(), [
			"@effected/spdx/License",
			"@effected/spdx/SpdxExpression",
			"@effected/telemetry/SpanSeal",
			"effect",
		]);
		assert.deepStrictEqual(
			[...reachableBareImports("SbomMetadataSource.ts")].sort(),
			["@effected/spdx/License", "@effected/spdx/SpdxExpression", "effect"],
			"SbomMetadataSource reads `Package` as a TYPE only — a value import would drag package-json's IO in",
		);
	});

	it("the statement and provenance models reach nothing but effect, crypto's digest schema and telemetry", () => {
		// This is what lets a VERIFIER depend on the shapes alone. `Sha256Digest`
		// is `@effected/crypto`'s `Sha256Hex`; crypto and `@effected/telemetry`, which seals
		// the spans, peer only `effect`.
		assert.deepStrictEqual(
			[...reachableBareImports("InTotoStatement.ts")].sort(),
			["@effected/crypto/Sha256Hex", "@effected/telemetry/SpanSeal", "effect"],
			"InTotoStatement.ts",
		);
		for (const entry of ["SlsaProvenance.ts", "NtiaReport.ts"]) {
			assert.deepStrictEqual([...reachableBareImports(entry)].sort(), ["effect"], entry);
		}
	});

	it("the entry point reaches the signer, and that is correct", () => {
		// `src/index.ts` re-exports `SigstoreSigner`, so of course it reaches the
		// signing clients. Asserting otherwise would be asserting the package does not
		// ship its own signer. The property that matters is the one above: the
		// pure modules are reachable WITHOUT it, so a bundler that sees only
		// `Sbom.generate` can drop the rest.
		assert.isTrue(reachesSigning("index.ts"));
	});

	it("the package declares itself side-effect free", () => {
		// The other half of the mechanism: without this a bundler must assume
		// evaluating an unreferenced module matters, and keeps it.
		const manifest = JSON.parse(readFileSync(resolve(SRC, "..", "package.json"), "utf8")) as {
			sideEffects?: unknown;
		};
		assert.strictEqual(manifest.sideEffects, false);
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
		for (const specifier of reachableBareImports("index.ts")) {
			// A `node:` builtin is not a package and can never appear in a manifest.
			if (specifier.startsWith("node:")) continue;
			const packageName = specifier.startsWith("@")
				? specifier.split("/").slice(0, 2).join("/")
				: specifier.split("/")[0];
			assert.isTrue(declared.has(packageName ?? specifier), `${specifier} is imported but not declared`);
		}
	});

	it("no module reaches a namespace object that would collapse the split", () => {
		// The single easiest way to destroy this property is a convenience object
		// — `Sbom = { generate, sign }` — which makes every SBOM consumer reachable
		// to Fulcio's client silently. The entry point re-exports free-standing
		// names; nothing may re-export the signer from a module a pure consumer
		// imports.
		// Deliberately RAW source, not the stripped `code` the walker uses, and
		// safe in the direction that matters: this is a `notInclude`, so a
		// specifier appearing only in a comment fails the test — a spurious
		// ALARM, never a silent pass. Over-strict is the correct bias here.
		//
		// It sees only DIRECT imports, so a two-hop leak (pure → mid → signer)
		// would slip past. That case is covered by the transitive
		// `reachesSigning` assertions over the same PURE_MODULES above — do not
		// delete those on the assumption this one subsumes them.
		for (const entry of PURE_MODULES) {
			const source = readFileSync(resolve(SRC, entry), "utf8");
			assert.notInclude(source, "./SigstoreSigner.js", `${entry} imports the signer module`);
		}
	});
});
