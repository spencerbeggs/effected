// The blob-transport invariant, as a test rather than a promise.
//
// The package ships no Azure SDK: the blob transfer is `internal/blobTransport.ts`
// over `HttpClient` and `FileSystem`. Two claims are checked. No module reaches
// any `@azure/*` package — the SDK's install closure is what the transport
// replaced, and it must not come back. And a consumer that imports only
// `ActionOutputs` — a module that writes `::set-output::` to a file — must be
// unable to link the transport: only the three modules that move bytes against a
// signed url (`ActionCache`, `Artifact` and `BlobStore.githubCache`) reach it.
//
// So the claim is checked by walking the RUNTIME import graph of `src`. `import
// type` is skipped because it is erased. What this does not prove is that a
// downstream bundler drops an unreferenced module; that rests on
// `"sideEffects": false` (asserted below) plus the module-per-file output the
// builder emits. What it does prove is the part we control: no edge exists.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src");

/**
 * Every specifier a module loads at run time: `from "..."`, a bare `import "..."` and a literal `import("...")`.
 * A statement the compiler erases, `import type` or `export type`, is none.
 */
const runtimeSpecifiers = (source: string): ReadonlyArray<string> =>
	ModuleGraph.specifiers(source, { typeImports: false });

/** Every bare (non-relative) specifier reachable at runtime from `entry`. */
const reachableBareImports = (entry: string): ReadonlySet<string> => walk(entry).bare;

/** Whether the module at `target` is on the runtime import graph of `entry`. */
const reachesFile = (entry: string, target: string): boolean => walk(entry).files.has(resolve(SRC, target));

const walk = (
	entry: string,
	read?: (file: string) => string,
): { readonly files: ReadonlySet<string>; readonly bare: ReadonlySet<string> } => {
	const { modules, imports } = ModuleGraph.walk(resolve(SRC, entry), {
		extension: ".ts",
		typeImports: false,
		...(read === undefined ? {} : { read }),
	});
	// A core module keeps its own subpath name, so a light module that took up `effect/FileSystem` would show.
	const bare = [...imports.values()]
		.flat()
		.filter((specifier) => !specifier.startsWith("."))
		.map(ModuleGraph.foldCoreModule);
	return { files: new Set(modules), bare: new Set(bare) };
};

/** Whether `name` is `@effected/github` or a module of it. `@effected/github-commands` is another package. */
const isGitHub = (name: string): boolean => name === "@effected/github" || name.startsWith("@effected/github/");

const reachesAzure = (entry: string): boolean =>
	[...reachableBareImports(entry)].some((specifier) => specifier.startsWith("@azure/"));

/** The three modules that move bytes against a signed url, and only these three. */
const TRANSPORT_MODULES = ["ActionCache.ts", "Artifact.ts", "BlobStore.githubCache.ts"];

/** The checkout's implementation, every module under `internal/checkout/`. */
const CHECKOUT_INTERNALS = (readdirSync(resolve(SRC, "internal", "checkout")) as Array<string>)
	.filter((file) => file.endsWith(".ts"))
	.map((file) => `internal/checkout/${file}`)
	.sort();

/** Everything else a consumer can name. */
const LIGHT_MODULES = [
	"Action.ts",
	"ActionEnvironment.ts",
	"ActionInput.ts",
	"ActionLogger.ts",
	"ActionManifest.ts",
	"ActionManifestInput.ts",
	"ActionOutputs.ts",
	"ActionState.ts",
	"BlobEnvelope.ts",
	"BlobStore.ts",
	"BlobStore.s3.ts",
	"BlobTransfer.ts",
	"CacheKey.ts",
	"ChildEnv.ts",
	"ChildSpawn.ts",
	"CheckDocument.ts",
	"CheckState.ts",
	"CheckoutError.ts",
	"CheckoutResult.ts",
	"GitHubMarkdown.ts",
	"GitHubToken.ts",
	"ManagedDocument.ts",
	"ActionsIdentityToken.ts",
	"ActionsProvenance.ts",
	"DetachedProcess.ts",
	"DryRun.ts",
	"OidcTokenIssuer.ts",
	"PackageManagerInstaller.ts",
	"Secret.ts",
	"TestActionCacheService.ts",
	"TestOidcRunner.ts",
	"ToolInstaller.ts",
	"internal/actionsResults.ts",
	"internal/archiveCommands.ts",
	"internal/blobTransport.ts",
	"internal/blobCause.ts",
	"internal/cacheService.ts",
	"internal/digest.ts",
	"internal/fsProbe.ts",
	"internal/helperEnvironment.ts",
	"internal/runner.ts",
	"internal/runnerFile.ts",
	"internal/showLine.ts",
	"internal/spawn.ts",
	"internal/twirp.ts",
	"internal/unstubbed.ts",
];

describe("bundle reachability", () => {
	it("the walker follows each of the three ways a module loads another", () => {
		// Every confinement below says "does not reach", so a form the walker missed would pass it. A type-only
		// statement is the counter-control: it is erased, and reading it as an edge would fail the exact sets.
		const read = ModuleGraph.files({
			"/p/entry.ts": [
				'import { a } from "./from.js";',
				'import "./effect-only.js";',
				'export const late = () => import("./late.js");',
				'import type { T } from "./erased.js";',
			].join("\n"),
			"/p/from.ts": 'export { a } from "by-from";',
			"/p/effect-only.ts": 'import "by-side-effect";',
			"/p/late.ts": 'export const more = import("by-dynamic");',
			"/p/erased.ts": 'import "by-type-only";',
		});
		assert.deepStrictEqual([...walk("/p/entry.ts", read).bare].sort(), ["by-dynamic", "by-from", "by-side-effect"]);
	});

	it("the three transfer modules DO reach the blob transport", () => {
		// The control. Without it the assertions below could pass because the
		// walker is broken rather than because the edge is absent — the classic
		// test that cannot fail.
		for (const entry of TRANSPORT_MODULES) {
			assert.isTrue(
				reachesFile(entry, "internal/blobTransport.ts"),
				`${entry} does not reach the transport — the walker is blind`,
			);
		}
	});

	it("no module reaches @azure/*", () => {
		for (const entry of [...TRANSPORT_MODULES, ...LIGHT_MODULES]) {
			assert.isFalse(reachesAzure(entry), `${entry} reaches an @azure/* package`);
		}
	});

	it("no other module reaches the blob transport", () => {
		for (const entry of LIGHT_MODULES.filter((module) => module !== "internal/blobTransport.ts")) {
			assert.isFalse(
				reachesFile(entry, "internal/blobTransport.ts"),
				`${entry} reaches the blob transport — the confinement has leaked`,
			);
		}
	});

	it("the comment stripper removes prose and keeps code", () => {
		// The stripper is load-bearing the moment the scan depends on it, and a
		// blinded scan is a silent false green — so it gets its own discriminating
		// test rather than being trusted.
		const source = [
			'// import { BlockBlobClient } from "@azure/storage-blob";',
			"/**",
			" * A doc comment whose @example imports the client:",
			' * import { BlobClient } from "@azure/storage-blob";',
			" */",
			'import { Effect } from "effect";',
			'export { thing } from "./thing.js";',
		].join("\n");
		assert.deepStrictEqual([...runtimeSpecifiers(source)], ["effect", "./thing.js"]);
	});

	it("the stripper survives prose that opens a block comment", () => {
		// `@azure/*` in prose is a `/*` to a regex. Stripping blocks BEFORE lines
		// eats the real import that follows and reports nothing at all.
		const source = ["// Confined to @azure/* and nothing else.", 'import { Effect } from "effect";'].join("\n");
		assert.deepStrictEqual([...runtimeSpecifiers(source)], ["effect"]);
	});

	it("the light half reaches only effect and the kit packages it derives from", () => {
		// Exact edge sets, so a stray value import fails here rather than in a
		// consumer's bundle — and so a stripper that blinded the walker shows up as
		// an empty set rather than as a pass.
		assert.deepStrictEqual([...reachableBareImports("ActionOutputs.ts")].sort(), [
			"@effected/github-commands/CommandNeutralizer",
			"@effected/github-commands/WorkflowCommand",
			"effect",
		]);
		assert.deepStrictEqual([...reachableBareImports("BlobEnvelope.ts")].sort(), ["effect"]);
		// `node:crypto` arrives through `internal/digest.ts`, its one sanctioned
		// home: `CacheKey`'s digests are synchronous, and moving them onto core
		// `Crypto.digest` would make them effectful with `Crypto` in `R`.
		// `@effected/walker` is the file walker under `matchingFiles`; its own
		// graph is `effect` and `@effected/glob`, both already here.
		// `@effected/crypto` is `StableJson`, the sorted-key text `digest` hashes
		// an object as: a pure module whose own graph is `effect` alone.
		// `@effected/telemetry` is the span seal, on `effect` alone too.
		assert.deepStrictEqual([...reachableBareImports("CacheKey.ts")].sort(), [
			"@effected/crypto/StableJson",
			"@effected/glob/GlobSet",
			"@effected/telemetry/SpanSeal",
			"@effected/walker/Descend",
			"effect",
			"effect/encoding/Hex",
			"node:crypto",
		]);
		// The service tag reaches `effect` alone: no backend's protocol rides on it.
		assert.deepStrictEqual([...reachableBareImports("BlobStore.ts")].sort(), ["effect"]);
		// SigV4 is `@effected/crypto`'s (HMACs through core `Mac.Mac` and digests
		// through core `Digest.Digest`, both in `R`), so the S3 store reaches no
		// `node:crypto` at all. `@effected/http` is the outbound HTTP family and the
		// propagation-off client (`internal/outbound.ts`): effect-only, no `node:`.
		assert.deepStrictEqual([...reachableBareImports("BlobStore.s3.ts")].sort(), [
			"@effected/crypto/HttpRedaction",
			"@effected/crypto/SigV4",
			"@effected/github-commands/CommandNeutralizer",
			"@effected/github-commands/WorkflowCommand",
			"@effected/http/HttpMetrics",
			"@effected/http/HttpTracing",
			"effect",
			"effect/crypto",
			"effect/http",
		]);
		// The workflow-command protocol is not in this package any more: it lives in the pure
		// `@effected/github-commands` (which imports only `@effected/source`, not even `effect`). The modules
		// that write commands reach its modules by subpath. `@effected/source` is the line splitter behind
		// `ActionLogger.command`: pure, with no dependency of its own. `@effected/telemetry` is the subprocess recording
		// rule: pure, on `effect` alone.
		assert.deepStrictEqual(
			[...reachableBareImports("ActionLogger.ts")].filter((name) => name.startsWith("@effected/")).sort(),
			[
				"@effected/github-commands/CommandNeutralizer",
				"@effected/github-commands/WorkflowCommand",
				"@effected/source/LineSplitter",
				"@effected/telemetry/CauseMessage",
				"@effected/telemetry/SpawnMetrics",
			],
		);
		// Same posture for the child-env helper: a pure value builder for core's
		// CommandOptions contract, importing nothing — not even `effect`.
		assert.deepStrictEqual([...reachableBareImports("ChildEnv.ts")], []);
		// Its spawning companion adds `effect` for the scoped runner files and
		// `@effected/telemetry` for its spans' seal, and nothing else: no
		// `@effected/commands`, whose `Run` composes with the options without
		// being reached by them.
		assert.deepStrictEqual([...reachableBareImports("ChildSpawn.ts")].sort(), [
			"@effected/telemetry/SpanSeal",
			"effect",
		]);
		// The default runtime does NOT reach the blob transport, and that is part of
		// the reason the cache, artifact and blob services are left out of it: folding
		// them in would put the Twirp protocols and the transport in the bundle of
		// every action that merely sets an output.
		assert.deepStrictEqual([...reachableBareImports("Action.ts")].sort(), [
			"@effect/platform-node/NodeCrypto",
			"@effect/platform-node/NodeServices",
			"@effected/github-commands/CommandNeutralizer",
			"@effected/github-commands/WorkflowCommand",
			"@effected/source/LineSplitter",
			"@effected/telemetry/CauseMessage",
			"@effected/telemetry/SpawnMetrics",
			"effect",
			"effect/http",
			"effect/process",
		]);
	});

	it("the markdown engine is confined to the writer", () => {
		// `@effected/markdown` is the second-heaviest engine this package can
		// reach, and only the fluent writer earns it, by module and never by the
		// root. The control comes first: a blinded walker must fail here, not
		// pass everything below.
		const reachesMarkdown = (entry: string): boolean =>
			[...reachableBareImports(entry)].some(
				(name) => name === "@effected/markdown" || name.startsWith("@effected/markdown/"),
			);
		assert.isTrue(
			reachesMarkdown("GitHubMarkdown.ts"),
			"GitHubMarkdown does not reach the engine — the walker is blind",
		);
		for (const entry of LIGHT_MODULES.filter((module) => module !== "GitHubMarkdown.ts")) {
			assert.isFalse(reachesMarkdown(entry), `${entry} reaches @effected/markdown — the writer confinement has leaked`);
		}
		// Exact edge sets for the new modules, same discipline as the light half:
		// the vocabulary reaches nothing but effect (in particular NOT
		// `@effected/github`, whose conclusion set it mirrors structurally), and
		// the document modules reach the templates region engine, the span seal
		// (`@effected/telemetry`, on `effect` alone) and no more.
		assert.deepStrictEqual([...reachableBareImports("CheckState.ts")].sort(), ["effect"]);
		for (const entry of ["ManagedDocument.ts", "CheckDocument.ts"]) {
			assert.deepStrictEqual([...reachableBareImports(entry)].sort(), [
				"@effected/telemetry/SpanSeal",
				"@effected/templates/CommentStyle",
				"@effected/templates/Section",
				"@effected/templates/SectionDialect",
				"@effected/templates/SectionDocument",
				"effect",
			]);
		}
		assert.deepStrictEqual([...reachableBareImports("GitHubMarkdown.ts")].sort(), [
			"@effected/markdown/MarkdownNode",
			"@effected/markdown/MarkdownStringify",
			"effect",
		]);
	});

	it("the yaml engine is confined to the manifest decoder", () => {
		// `@effected/yaml` arrives for one construct, `ActionManifest`, and must not
		// ride into the runtime or any other light module. Control first, so a
		// blinded walker fails here rather than passing everything below.
		assert.deepStrictEqual([...reachableBareImports("ActionManifest.ts")].sort(), [
			"@effected/telemetry/SpanSeal",
			"@effected/yaml/Yaml",
			"effect",
		]);
		// The checkout builds `ActionManifestInput` declarations for `Checkout.inputs()`: the class lives apart from
		// the reader, so every action that checks out does not bundle the YAML engine.
		for (const entry of [
			...LIGHT_MODULES.filter((module) => module !== "ActionManifest.ts"),
			"Checkout.ts",
			...CHECKOUT_INTERNALS,
		]) {
			assert.isFalse(
				[...reachableBareImports(entry)].some(
					(name) => name === "@effected/yaml" || name.startsWith("@effected/yaml/"),
				),
				`${entry} reaches @effected/yaml — the manifest confinement has leaked`,
			);
		}
	});

	it("the @effected/npm edge is confined to the installer", () => {
		// `PackageManagerInstaller` consumes `@effected/npm`'s pin vocabulary and
		// is the ONLY module allowed to: the edge exists for one service a
		// consumer takes with one explicit layer line, and it must not ride into
		// the runtime or any light module's graph. The control comes first, so a
		// blinded walker fails here rather than passing everything below.
		assert.isTrue(
			[...reachableBareImports("PackageManagerInstaller.ts")].includes("@effected/npm"),
			"PackageManagerInstaller does not reach @effected/npm — the walker is blind",
		);
		for (const entry of LIGHT_MODULES.filter((module) => module !== "PackageManagerInstaller.ts")) {
			assert.isFalse(
				[...reachableBareImports(entry)].includes("@effected/npm"),
				`${entry} reaches @effected/npm — the installer confinement has leaked`,
			);
		}
		// The exact edge set: the pin vocabulary, effect, ToolInstaller's HTTP and
		// subprocess contracts, and the sanctioned node:crypto digest. In
		// particular the DEFAULT RUNTIME stays clear: `Action.ts`'s exact edge set
		// above is what pins `ActionRuntime.layer` never linking this module.
		assert.deepStrictEqual([...reachableBareImports("PackageManagerInstaller.ts")].sort(), [
			// `@effected/crypto` for `HttpRedaction`: pure, effect-only, no Azure SDK.
			"@effected/crypto/HttpRedaction",
			// `Sha256Hex` decodes the digest ToolInstaller verifies an install against.
			"@effected/crypto/Sha256Hex",
			// `@effected/github-commands` for `show`'s quoting, through `internal/showLine.ts`: pure, side-effect free.
			"@effected/github-commands/CommandNeutralizer",
			// `@effected/http` for ToolInstaller's outbound HTTP family and propagation-off client: effect-only.
			"@effected/http/HttpMetrics",
			"@effected/http/HttpTracing",
			"@effected/npm",
			// `@effected/telemetry` for the span veils and the subprocess recording rule: pure, on `effect` alone.
			"@effected/telemetry/SpanSeal",
			"@effected/telemetry/SpanVeil",
			"@effected/telemetry/SpawnMetrics",
			"effect",
			"effect/encoding/Base64",
			"effect/encoding/Hex",
			"effect/http",
			"effect/process",
			"node:crypto",
		]);
	});

	it("no shared internal helper grows a heavy edge", () => {
		// This is the specific mechanism the rule exists to prevent: the three
		// heavy modules share a Twirp client and a results-backend reader, and
		// hoisting the blob transport into either one would put it on the graph
		// of everything that speaks the protocol.
		assert.deepStrictEqual([...reachableBareImports("internal/actionsResults.ts")].sort(), [
			"@effected/jwt/Jws",
			"effect",
		]);
		assert.deepStrictEqual(
			[...reachableBareImports("internal/twirp.ts")].sort(),
			// `@effected/crypto` for `HttpRedaction`, which scrubs a kept cause, and `@effected/http` for the retry
			// counter (`internal/outbound.ts`): both effect-only.
			[
				"@effected/crypto/HttpRedaction",
				"@effected/http/HttpMetrics",
				"@effected/http/HttpTracing",
				"effect",
				"effect/http",
			],
			"the Twirp client speaks HTTP and nothing heavier",
		);
		// The cache-entry choreography shared by `ActionCache` and
		// `BlobStore.githubCache` owns the three RPCs and NOT the blob transfer
		// between them — that is the whole point of it being an internal.
		assert.deepStrictEqual([...reachableBareImports("internal/cacheService.ts")].sort(), [
			"@effected/crypto/HttpRedaction",
			"@effected/http/HttpMetrics",
			"@effected/http/HttpTracing",
			"effect",
			"effect/http",
		]);
		// `effect/process` is a type-only import there: the spawner
		// arrives as a value from the caller.
		// The url redactor the blob transport keeps on a failure.
		assert.deepStrictEqual([...reachableBareImports("internal/blobCause.ts")].sort(), [
			"@effected/crypto/HttpRedaction",
			"effect/http",
		]);
		// The blob transport is `effect`, its own url redactor and the retry counter, nothing heavier.
		assert.deepStrictEqual([...reachableBareImports("internal/blobTransport.ts")].sort(), [
			"@effected/crypto/HttpRedaction",
			"@effected/http/HttpMetrics",
			"@effected/http/HttpTracing",
			"effect",
			"effect/http",
		]);
		assert.deepStrictEqual([...reachableBareImports("internal/spawn.ts")].sort(), [
			"@effected/telemetry/SpawnMetrics",
			"effect",
		]);
		// The command-line half of every archiver call: `ChildProcess.make` is a
		// VALUE import there, and it is shared by `Artifact` and
		// `ToolInstaller` (light) — exactly the kind of helper that must never
		// grow a heavier edge.
		assert.deepStrictEqual([...reachableBareImports("internal/archiveCommands.ts")].sort(), ["effect/process"]);
		assert.deepStrictEqual([...reachableBareImports("internal/digest.ts")].sort(), [
			"effect",
			"effect/encoding/Hex",
			"node:crypto",
		]);
		assert.deepStrictEqual([...reachableBareImports("internal/fsProbe.ts")].sort(), ["effect"]);
		// What every helper program is started with: `ChildEnv` over the runner's answers, and nothing heavier.
		assert.deepStrictEqual([...reachableBareImports("internal/helperEnvironment.ts")].sort(), ["effect"]);
		assert.deepStrictEqual([...reachableBareImports("internal/runner.ts")].sort(), ["effect"]);
		assert.deepStrictEqual([...reachableBareImports("internal/runnerFile.ts")], []);
		assert.deepStrictEqual([...reachableBareImports("internal/unstubbed.ts")].sort(), ["effect"]);
	});

	it("the OIDC modules reach @effected/jwt and @effected/github's claims, not a JWT codec of their own", () => {
		// The token issuer reads claims through `Oidc.decodeUnverified` and
		// `ActionsOidc.Claims`' wire codec; the identity adapter closes jwt's
		// `IdentityToken`. The first assertion is the control: it proves the
		// walker sees these modules' package edges at all. `@effected/github-commands`
		// arrives through `Secret` -> `ActionOutputs`, because the issuer masks
		// every token at issuance; it is the pure grammar, whose own graph is `@effected/source` alone.
		assert.deepStrictEqual([...reachableBareImports("OidcTokenIssuer.ts")].sort(), [
			"@effected/crypto/HttpRedaction",
			"@effected/github-commands/CommandNeutralizer",
			"@effected/github-commands/WorkflowCommand",
			"@effected/github/ActionsOidc",
			"@effected/http/HttpMetrics",
			"@effected/http/HttpTracing",
			"@effected/jwt/Oidc",
			"@effected/telemetry/SpanSeal",
			"@effected/telemetry/SpanVeil",
			"effect",
			"effect/encoding/Base64Url",
			"effect/http",
			"effect/http/HttpClientResponse",
		]);
		for (const entry of ["ActionsIdentityToken.ts", "ActionsProvenance.ts"]) {
			assert.isTrue(
				reachableBareImports(entry).has("@effected/jwt/Oidc"),
				`${entry} does not reach @effected/jwt/Oidc`,
			);
		}
		assert.isTrue(
			reachableBareImports("ActionsIdentityToken.ts").has("@effected/jwt/IdentityToken"),
			"ActionsIdentityToken does not reach the identity contract",
		);
		// The identity contract comes from jwt, never from sbom. The
		// provenance adapter still reaches sbom (its `SlsaProvenance`), which is
		// the control that the walker sees the sbom edge at all.
		assert.isTrue(reachableBareImports("ActionsProvenance.ts").has("@effected/sbom"));
		assert.isFalse(
			reachableBareImports("ActionsIdentityToken.ts").has("@effected/sbom"),
			"ActionsIdentityToken reaches @effected/sbom: the identity contract is jwt's",
		);
	});

	it("the OIDC test double is reached by no other module, and only it reaches @effected/jwt/testing", () => {
		// The control first: the double itself takes the test issuer.
		assert.isTrue(
			reachableBareImports("TestOidcRunner.ts").has("@effected/jwt/testing"),
			"TestOidcRunner does not reach @effected/jwt/testing — the walker is blind",
		);
		const others = [...LIGHT_MODULES, ...TRANSPORT_MODULES, "Checkout.ts", ...CHECKOUT_INTERNALS].filter(
			(module) => module !== "TestOidcRunner.ts",
		);
		for (const entry of others) {
			assert.isFalse(reachesFile(entry, "TestOidcRunner.ts"), `${entry} reaches the OIDC test double`);
			assert.isFalse(
				reachableBareImports(entry).has("@effected/jwt/testing"),
				`${entry} reaches @effected/jwt/testing — test code would ride into an action's bundle`,
			);
		}
	});

	it("no module imports the GitHub test clients", () => {
		// `@effected/github/testing` is the fixture client and the artifact server. No module here is a double of
		// them, so the list of importers is empty over every file of `src`, the entry and the internals included.
		const importers = (modules: Readonly<Record<string, string>>): ReadonlyArray<string> =>
			Object.entries(modules)
				.filter(([, source]) => runtimeSpecifiers(source).includes("@effected/github/testing"))
				.map(([file]) => file)
				.sort();
		// The control first: each form of import is caught, and the service's own module is not.
		assert.deepStrictEqual(
			importers({
				"ByFrom.ts": 'import { GitHubFixtures } from "@effected/github/testing";',
				"BySideEffect.ts": 'import "@effected/github/testing";',
				"ByDynamic.ts": 'export const late = () => import("@effected/github/testing");',
				"Clean.ts": 'import * as GitHubClient from "@effected/github/GitHubClient";',
			}),
			["ByDynamic.ts", "BySideEffect.ts", "ByFrom.ts"].sort(),
		);
		const sources = Object.fromEntries(
			(readdirSync(SRC, { recursive: true }) as Array<string>)
				.filter((file) => file.endsWith(".ts"))
				.map((file) => [file.split("\\").join("/"), readFileSync(resolve(SRC, file), "utf8")]),
		);
		assert.property(sources, "GitHubToken.ts", "the src files were not read");
		assert.deepStrictEqual(importers(sources), [], "test code would ride into an action's bundle");
	});

	it("the cache-service test double is reached by no other module", () => {
		// The control first: the entry point does re-export it, so a blind walker fails here.
		assert.isTrue(reachesFile("index.ts", "TestActionCacheService.ts"), "the walker is blind");
		const others = [...LIGHT_MODULES, ...TRANSPORT_MODULES, "Checkout.ts", ...CHECKOUT_INTERNALS].filter(
			(module) => module !== "TestActionCacheService.ts",
		);
		for (const entry of others) {
			assert.isFalse(reachesFile(entry, "TestActionCacheService.ts"), `${entry} reaches the cache-service test double`);
		}
	});

	it("the installers' show line reaches no checkout and no git", () => {
		assert.isTrue(reachesFile("ToolInstaller.ts", "internal/showLine.ts"), "the walker is blind");
		for (const entry of ["ToolInstaller.ts", "PackageManagerInstaller.ts"]) {
			assert.isFalse(reachesFile(entry, "Checkout.ts"), `${entry} reaches the checkout`);
			assert.isFalse(reachableBareImports(entry).has("@effected/git"), `${entry} reaches @effected/git`);
		}
	});

	it("the checkout reaches no @effected/github: it reads the remote with git", () => {
		// The control first: the token bridge is the module that does take the API client, so a walker that
		// cannot see a package edge fails here rather than passing the confinement below.
		assert.isTrue(
			[...reachableBareImports("GitHubToken.ts")].some(isGitHub),
			"GitHubToken does not reach @effected/github — the walker is blind",
		);
		// And the match is of this package alone: the grammar every module may use has a name that starts the same.
		assert.isTrue(isGitHub("@effected/github/GitHubClient") && isGitHub("@effected/github"));
		assert.isFalse(isGitHub("@effected/github-commands/WorkflowCommand") || isGitHub("@effected/github-actions"));
		assert.isTrue(CHECKOUT_INTERNALS.includes("internal/checkout/source.ts"), "the checkout internals were found");
		for (const entry of ["Checkout.ts", ...CHECKOUT_INTERNALS]) {
			assert.isFalse(
				[...reachableBareImports(entry)].some((name) => isGitHub(name) || name.startsWith("@octokit/")),
				`${entry} reaches @effected/github — every checkout would bundle the API client`,
			);
		}
		// Nor does it reach an HTTP client: the checkout's network is git's.
		assert.isFalse(reachableBareImports("Checkout.ts").has("effect/http"), "Checkout reaches effect/http");
	});

	it("SigV4 is imported by BlobStore.s3.ts alone, and the BlobStore tag does not reach it", () => {
		// A backend's layer lives in the module that owns its protocol, never as a static on the shared
		// `BlobStore` service class: a bundler keeps a class's statics with the class, so the former
		// `BlobStore.layerS3` put SigV4 in every bundle that named the tag. Checked on the import graph:
		// the module that imports SigV4 must be one that nothing but the S3 backend's users reach.
		//
		// The bare root counts as well: `@effected/crypto` lists SigV4 among its modules.
		const importsSigV4 = (source: string): boolean =>
			runtimeSpecifiers(source).some(
				(specifier) => specifier === "@effected/crypto" || specifier === "@effected/crypto/SigV4",
			);
		assert.isTrue(importsSigV4('import * as SigV4 from "@effected/crypto/SigV4";'), "control: the subpath is caught");
		assert.isTrue(importsSigV4('import { SigV4 } from "@effected/crypto";'), "control: the bare root is caught");
		assert.isFalse(importsSigV4('import * as Hmac from "@effected/crypto/Hmac";'), "control: a sibling module is not");
		const importers = (readdirSync(SRC, { recursive: true }) as Array<string>)
			.filter((file) => file.endsWith(".ts"))
			.filter((file) => importsSigV4(readFileSync(resolve(SRC, file), "utf8")))
			.map((file) => file.split("\\").join("/"))
			.sort();
		assert.deepStrictEqual(importers, ["BlobStore.s3.ts"], "positive control: the walker sees the S3 module's import");
		assert.isFalse(reachesFile("BlobStore.ts", "BlobStore.s3.ts"));
		assert.isFalse(reachesFile("BlobStore.githubCache.ts", "BlobStore.s3.ts"));
		assert.isTrue(reachesFile("index.ts", "BlobStore.s3.ts"), "positive control: the entry does reach it");
	});

	it("node:crypto is imported by internal/digest.ts and nothing else", () => {
		// The recorded verdicts of #767: `node:crypto` stays for the streamed
		// `digestFile` (nothing in core or WebCrypto hashes a stream) and for the
		// synchronous `CacheKey` digests (core `Crypto.digest` would make them
		// effectful). HMAC moved to `@effected/crypto`. Every `createHash` lives
		// in one module so that licence is auditable in one place.
		const importers = (readdirSync(SRC, { recursive: true }) as Array<string>)
			.filter((file) => file.endsWith(".ts"))
			.filter((file) => runtimeSpecifiers(readFileSync(resolve(SRC, file), "utf8")).includes("node:crypto"))
			.map((file) => file.split("\\").join("/"))
			.sort();
		assert.deepStrictEqual(importers, ["internal/digest.ts"]);
	});

	it("the entry point reaches the blob transport, and that is correct", () => {
		// `src/index.ts` re-exports all three transfer modules, so of course it
		// reaches the transport. Asserting otherwise would be asserting the package
		// does not ship a cache. The property that matters is the one above: every
		// light module is reachable WITHOUT it, and none reaches Azure.
		assert.isTrue(reachesFile("index.ts", "internal/blobTransport.ts"));
		assert.isFalse(reachesAzure("index.ts"));
	});

	it("no module gathers the heavy three into a namespace object", () => {
		// The single easiest way to destroy this property: one
		// `export const Stores = { cache, artifact, blob }` makes every consumer of
		// any of them reachable to the transport, silently. The entry point re-exports
		// free-standing names, and no light module may import a heavy one.
		// Deliberately RAW source, not the stripped `code` the walker uses, and
		// that is safe in the direction that matters: this is a `notInclude`, so
		// a specifier appearing only in a comment fails the test — a spurious
		// ALARM, never a silent pass. Over-strict is the correct bias for a
		// confinement check.
		//
		// It sees only DIRECT imports, so a two-hop leak (light → mid → heavy)
		// would slip past it. That case is covered by the transitive
		// `reachesFile` assertion over the same LIGHT_MODULES
		// above — do not delete that test on the assumption this one subsumes it.
		for (const entry of LIGHT_MODULES) {
			const source = readFileSync(resolve(SRC, entry), "utf8");
			for (const heavy of ["./ActionCache.js", "./Artifact.js", "./BlobStore.githubCache.js"]) {
				assert.notInclude(source, heavy, `${entry} imports ${heavy}`);
			}
		}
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
			if (specifier.startsWith("node:")) continue;
			const packageName = specifier.startsWith("@")
				? specifier.split("/").slice(0, 2).join("/")
				: specifier.split("/")[0];
			assert.isTrue(declared.has(packageName ?? specifier), `${specifier} is imported but not declared`);
		}
	});
});
