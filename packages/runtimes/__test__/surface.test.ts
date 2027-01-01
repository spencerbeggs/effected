// Every module's keys, the class identifiers a stored value or an error
// message may hold, and the encoded form of every class, pinned.

import { readFileSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as BunResolver from "../src/BunResolver.js";
import * as DenoResolver from "../src/DenoResolver.js";
import * as GitHubAuth from "../src/GitHubAuth.js";
import * as GitHubReleaseFeed from "../src/GitHubReleaseFeed.js";
import * as Index from "../src/index.js";
import * as JsRuntime from "../src/JsRuntime.js";
import * as NodeRelease from "../src/NodeRelease.js";
import * as NodeResolver from "../src/NodeResolver.js";
import * as NodeSchedule from "../src/NodeSchedule.js";
import * as ResolvedVersions from "../src/ResolvedVersions.js";
import * as RuntimeChecksum from "../src/RuntimeChecksum.js";
import * as RuntimeDistribution from "../src/RuntimeDistribution.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	BunResolver,
	DenoResolver,
	GitHubAuth,
	GitHubReleaseFeed,
	JsRuntime,
	NodeRelease,
	NodeResolver,
	NodeSchedule,
	ResolvedVersions,
	RuntimeChecksum,
	RuntimeDistribution,
};

interface PublicClass {
	// biome-ignore lint/suspicious/noExplicitAny: every class takes its own fields
	new (...args: Array<any>): object;
	readonly identifier: string;
	readonly fields: object;
}

// A struct such as `NodeResolver.Options` has fields too, and no identifier.
const isClass = (value: unknown): value is PublicClass =>
	typeof value === "function" && "fields" in value && "identifier" in value && typeof value.identifier === "string";

/** Every schema class the modules export, under its `<Module>.<name>`. */
const classes: ReadonlyArray<readonly [string, PublicClass]> = Object.entries(modules).flatMap(([module, members]) =>
	Object.entries(members).flatMap(([name, value]) => (isClass(value) ? [[`${module}.${name}`, value] as const] : [])),
);

describe("the module surfaces", () => {
	it("each resolver exports its service, its three layers and its options", () => {
		for (const name of ["BunResolver", "DenoResolver"] as const) {
			assert.deepStrictEqual(keys(modules[name]), [name, "Options", "Release", "layer", "layerFresh", "layerOffline"]);
		}
		assert.deepStrictEqual(keys(NodeResolver), ["NodeResolver", "Options", "layer", "layerFresh", "layerOffline"]);
	});

	it("the credential exports its three layers, and the feed the four transport errors", () => {
		assert.deepStrictEqual(keys(GitHubAuth), ["GitHubAuth", "layer", "layerAnonymous", "layerToken"]);
		assert.deepStrictEqual(keys(GitHubReleaseFeed), [
			"AuthenticationError",
			"Entry",
			"GitHubReleaseFeed",
			"NetworkError",
			"RateLimitError",
			"ResponseParseError",
			"Tag",
			"layer",
			"layerDefault",
		]);
	});

	it("the vocabulary modules export their schemas, their errors and their functions", () => {
		assert.deepStrictEqual(keys(JsRuntime), ["JsRuntime"]);
		assert.deepStrictEqual(keys(NodeRelease), ["NodeRelease"]);
		assert.deepStrictEqual(keys(NodeSchedule), [
			"Data",
			"Entry",
			"InvalidScheduleDateError",
			"NodeSchedule",
			"Phase",
			"empty",
			"fromData",
			"isLtsPhase",
			"releaseLine",
		]);
		assert.deepStrictEqual(keys(ResolvedVersions), [
			"FreshnessError",
			"Increments",
			"NoMatchingVersionError",
			"ResolutionSource",
			"ResolvedVersions",
			"UnresolvableDefaultError",
		]);
	});

	it("the download modules export their functions beside their schemas", () => {
		assert.deepStrictEqual(keys(RuntimeChecksum), [
			"ChecksumFetchError",
			"ChecksumFileError",
			"MAX_BYTES",
			"RETRIES",
			"sha256",
			"timeout",
		]);
		assert.deepStrictEqual(keys(RuntimeDistribution), [
			"Arch",
			"ChecksumSource",
			"Host",
			"Os",
			"RuntimeDistribution",
			"UnsupportedHostError",
			"UnsupportedVersionError",
			"bunResult",
			"denoResult",
			"hostFromProcess",
			"hostFromRunner",
			"nodeResult",
			"resolve",
			"resolveResult",
		]);
	});

	it("the index lists the eleven modules", () => {
		assert.deepStrictEqual(keys(Index), keys(modules));
		const listed = new Map<string, object>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
	});

	it("no class keeps a static that is now an export of its module", () => {
		const moved: ReadonlyArray<readonly [object, ReadonlyArray<string>]> = [
			[BunResolver.BunResolver, ["layer", "layerFresh", "layerOffline"]],
			[DenoResolver.DenoResolver, ["layer", "layerFresh", "layerOffline"]],
			[NodeResolver.NodeResolver, ["layer", "layerFresh", "layerOffline"]],
			[GitHubAuth.GitHubAuth, ["anonymous", "layer", "token"]],
			[GitHubReleaseFeed.GitHubReleaseFeed, ["layer", "layerDefault"]],
			[NodeSchedule.NodeSchedule, ["empty", "fromData"]],
			[RuntimeDistribution.Host, ["fromProcess", "fromRunner"]],
			[RuntimeDistribution.RuntimeDistribution, ["bunResult", "denoResult", "nodeResult", "resolve", "resolveResult"]],
		];
		for (const [Class, members] of moved) {
			for (const member of members) assert.isFalse(Object.hasOwn(Class, member), member);
		}
	});

	it("the bounds of a checksum fetch keep their values", () => {
		assert.strictEqual(RuntimeChecksum.MAX_BYTES, 65_536);
		assert.strictEqual(RuntimeChecksum.RETRIES, 2);
		assert.strictEqual(Duration.toMillis(RuntimeChecksum.timeout), 10_000);
		// The types are `number`: a literal type would publish the value itself as the contract.
		const bounds: Array<typeof RuntimeChecksum.MAX_BYTES & typeof RuntimeChecksum.RETRIES> = [0];
		assert.lengthOf(bounds, 1);
	});

	it.effect("the Effect and the Result form fail alike", () =>
		Effect.gen(function* () {
			const request = { version: "2.9.9", os: "linux", arch: "arm" } as const;
			const error = yield* Effect.flip(RuntimeDistribution.resolve("deno", request));
			assert.deepStrictEqual(RuntimeDistribution.resolveResult("deno", request), Result.fail(error));
			assert.instanceOf(error, RuntimeDistribution.UnsupportedHostError);
		}),
	);
});

describe("the services", () => {
	it("keep every key", () => {
		assert.deepStrictEqual(
			[
				BunResolver.BunResolver,
				DenoResolver.DenoResolver,
				GitHubAuth.GitHubAuth,
				GitHubReleaseFeed.GitHubReleaseFeed,
				NodeResolver.NodeResolver,
			].map((service) => service.key),
			["BunResolver", "DenoResolver", "GitHubAuth", "GitHubReleaseFeed", "NodeResolver"].map(
				(name) => `@effected/runtimes/${name}`,
			),
		);
	});
});

/** What `Schema.Class` was given as its name: an error message holds it, and a stored schema may. */
const IDENTIFIERS: Readonly<Record<string, string>> = {
	"BunResolver.Release": "BunRelease",
	"DenoResolver.Release": "DenoRelease",
	"GitHubReleaseFeed.AuthenticationError": "AuthenticationError",
	"GitHubReleaseFeed.Entry": "GitHubReleaseEntry",
	"GitHubReleaseFeed.NetworkError": "NetworkError",
	"GitHubReleaseFeed.RateLimitError": "RateLimitError",
	"GitHubReleaseFeed.ResponseParseError": "ResponseParseError",
	"GitHubReleaseFeed.Tag": "GitHubTag",
	"NodeRelease.NodeRelease": "NodeRelease",
	"NodeSchedule.Entry": "NodeScheduleEntry",
	"NodeSchedule.InvalidScheduleDateError": "InvalidScheduleDateError",
	"NodeSchedule.NodeSchedule": "NodeSchedule",
	"ResolvedVersions.FreshnessError": "FreshnessError",
	"ResolvedVersions.NoMatchingVersionError": "NoMatchingVersionError",
	"ResolvedVersions.ResolvedVersions": "ResolvedVersions",
	"ResolvedVersions.UnresolvableDefaultError": "UnresolvableDefaultError",
	"RuntimeChecksum.ChecksumFetchError": "ChecksumFetchError",
	"RuntimeChecksum.ChecksumFileError": "ChecksumFileError",
	"RuntimeDistribution.ChecksumSource": "RuntimeChecksumSource",
	"RuntimeDistribution.Host": "RuntimeHost",
	"RuntimeDistribution.RuntimeDistribution": "RuntimeDistribution",
	"RuntimeDistribution.UnsupportedHostError": "UnsupportedHostError",
	"RuntimeDistribution.UnsupportedVersionError": "UnsupportedVersionError",
};

/** One encoded instance of each class by its identifier, and the message of each that has one: see `fixtures/README.md`. */
const stored = JSON.parse(readFileSync(new URL("./fixtures/encoded-classes.json", import.meta.url), "utf8")) as {
	readonly classes: Readonly<Record<string, unknown>>;
	readonly messages: Readonly<Record<string, string>>;
};

describe("the schema classes", () => {
	it("keep every identifier", () => {
		assert.deepStrictEqual(Object.fromEntries(classes.map(([name, Class]) => [name, Class.identifier])), IDENTIFIERS);
	});

	it("each have a stored document", () => {
		assert.deepStrictEqual(keys(stored.classes), classes.map(([, Class]) => Class.identifier).sort());
	});

	for (const [name, Class] of classes) {
		it(`${name} decodes its stored document, encodes it back unchanged and says the same`, () => {
			const document = stored.classes[Class.identifier];
			const codec = Schema.toCodecJson(Class as unknown as Schema.Codec<object, unknown>);
			const decoded = Schema.decodeUnknownSync(codec)(document);
			assert.instanceOf(decoded, Class);
			assert.deepStrictEqual(Schema.encodeUnknownSync(codec)(decoded), document);
			const message = (decoded as { readonly message?: string }).message;
			assert.strictEqual(message, stored.messages[Class.identifier]);
		});
	}
});
