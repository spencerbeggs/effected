import { assert, it } from "@effect/vitest";
import * as BundleManifest from "@effected/manifest/BundleManifest";
import * as ManifestSource from "@effected/manifest/ManifestSource";
import * as BundlerPackage from "../../src/index.js";

// The bundler's root carries every value of @effected/manifest's two modules, as the SAME value, so a manifest
// decoded through one entry is the schema the other encodes. Each row is a module member and its name at the root.
const BUNDLE_MANIFEST: Readonly<Record<keyof typeof BundleManifest, string>> = {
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
	decodeResult: "decodeBundleManifestResult",
	encode: "encodeBundleManifest",
	isKnownRegistryType: "isKnownRegistryType",
};
const MANIFEST_SOURCE: Readonly<Record<keyof typeof ManifestSource, string>> = {
	ManifestSource: "ManifestSource",
	decode: "decodeManifestSource",
	decodeResult: "decodeManifestSourceResult",
};

it("re-exports every @effected/manifest value from the bundler root, as the same value", () => {
	for (const [module, names] of [
		[BundleManifest, BUNDLE_MANIFEST],
		[ManifestSource, MANIFEST_SOURCE],
	] as const) {
		// positive control: the table covers every value the module exports, and the module exports some
		assert.isAbove(Object.keys(module).length, 0);
		assert.deepStrictEqual(Object.keys(names).sort(), Object.keys(module).sort());
		for (const [member, name] of Object.entries(names)) {
			assert.strictEqual(
				(BundlerPackage as Record<string, unknown>)[name],
				(module as Record<string, unknown>)[member],
				`@effected/bundler re-exports ${member} as a different value under ${name}`,
			);
		}
	}
});
