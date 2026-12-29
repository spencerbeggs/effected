import { assert, it } from "@effect/vitest";
import * as BundleManifest from "@effected/manifest/BundleManifest";
import * as ManifestSource from "@effected/manifest/ManifestSource";
import * as BundlerPackage from "../../src/index.js";

// The bundler's root carries the values of @effected/manifest's two modules that it has always carried, as the SAME
// value, so a manifest decoded through one entry is the schema the other encodes. Each row is a module member and its
// name at the root. A member the root does not carry is named in OMITTED: a new member of the manifest package is a
// decision here, never a new name on the bundler's public API by default.
const OMITTED = ["decodeResult"] as const;
type Omitted = (typeof OMITTED)[number];

const BUNDLE_MANIFEST: Readonly<Record<Exclude<keyof typeof BundleManifest, Omitted>, string>> = {
	BundleManifest: "BundleManifest",
	BundleManifestError: "BundleManifestError",
	FILENAME: "BUNDLE_MANIFEST_FILENAME",
	KNOWN_REGISTRY_TYPES: "KNOWN_REGISTRY_TYPES",
	OpenGraphConfig: "OpenGraphConfig",
	OpenGraphImage: "OpenGraphImage",
	ProjectIdentity: "ProjectIdentity",
	RegistryRef: "RegistryRef",
	SPEC: "MANIFEST_SPEC",
	SbomRef: "SbomRef",
	decode: "decodeBundleManifest",
	encode: "encodeBundleManifest",
	isKnownRegistryType: "isKnownRegistryType",
};
const MANIFEST_SOURCE: Readonly<Record<Exclude<keyof typeof ManifestSource, Omitted>, string>> = {
	ManifestSource: "ManifestSource",
	decode: "decodeManifestSource",
};

it("re-exports its @effected/manifest values from the bundler root, as the same values, and gains none", () => {
	for (const [module, names] of [
		[BundleManifest, BUNDLE_MANIFEST],
		[ManifestSource, MANIFEST_SOURCE],
	] as const) {
		// positive control: the table and OMITTED cover every value the module exports, and the module exports some
		assert.isAbove(Object.keys(module).length, 0);
		assert.deepStrictEqual([...Object.keys(names), ...OMITTED].sort(), Object.keys(module).sort());
		for (const member of OMITTED) {
			const omitted = (module as Record<string, unknown>)[member];
			assert.isFunction(omitted);
			assert.notInclude(Object.values(BundlerPackage), omitted, `@effected/bundler carries ${member}`);
		}
		for (const [member, name] of Object.entries(names)) {
			assert.strictEqual(
				(BundlerPackage as Record<string, unknown>)[name],
				(module as Record<string, unknown>)[member],
				`@effected/bundler re-exports ${member} as a different value under ${name}`,
			);
		}
	}
});
