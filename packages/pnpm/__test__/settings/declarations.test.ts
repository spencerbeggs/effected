// The ./settings entry's built declarations name the root's types, never copies of them: a consumer passes the
// settings it loaded through the root to the catalog and gets the root's types back. The build setup in the root
// vitest config refreshes what this reads.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { BuiltDeclarations } from "@effected/testing/declarations";

const BUILT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "dist", "prod", "npm", "pkg");
const ENTRY = "settings.d.ts";
/** The module that declares the catalog `./settings` re-exports. */
const CATALOG = "settings/PnpmSettingsCatalog.d.ts";
/** The root types the catalog's signatures name. */
const ROOT_TYPES = ["PeerDependencyRules", "PnpmSettings", "VersioningConfig"];

describe("the built ./settings declarations", () => {
	const files = BuiltDeclarations.files(BUILT);
	const built = BuiltDeclarations.of(files);

	it("export exactly the settings surface, every declaration release-tagged", () => {
		assert.deepStrictEqual(built.exportsOf(ENTRY), [
			"Pnpm13Catalog",
			"Pnpm13SettingEntries",
			"Pnpm13SettingName",
			"PnpmMajor",
			"PnpmSetting",
			"PnpmSettingConversion",
			"PnpmSettingConversionFailure",
			"PnpmSettingDeprecation",
			"PnpmSettingEnvFormat",
			"PnpmSettingHook",
			"PnpmSettingKind",
			"PnpmSettingLocation",
			"PnpmSettingName",
			"PnpmSettingSuccessorBehavior",
			"PnpmSettingType",
			"PnpmSettingUnset",
			"PnpmSettingsCatalog",
			"PnpmSettingsConversion",
		]);
		assert.deepStrictEqual(built.untaggedBy(ENTRY, "public"), []);
	});

	it("name nothing a consumer cannot import", () => {
		assert.deepStrictEqual(built.forgottenBy(ENTRY), []);
	});

	it("leave the root's types declared once, in the root's modules", () => {
		for (const name of ROOT_TYPES) {
			assert.deepStrictEqual(built.filesDeclaring(name), [`${name}.d.ts`], name);
			assert.deepStrictEqual(built.declarationOf("index.d.ts", name), [`${name}.d.ts`], name);
		}
	});

	it("take the root's PnpmSettings from a consumer and answer the root's types", () => {
		const consumer = (settings: string): ReadonlyArray<string> =>
			BuiltDeclarations.typeErrors(
				BUILT,
				`import type { PeerDependencyRules, PnpmSettings, PnpmSettingsError, VersioningConfig } from "@effected/pnpm";
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
import type { Option, Result } from "effect";
type Read<A> = Result.Result<Option.Option<A>, PnpmSettingsError>;
declare const settings: ${settings};
export const rules: Read<PeerDependencyRules> = PnpmSettingsCatalog.read(settings, "peerDependencyRules");
export const versioning: Read<VersioningConfig> = PnpmSettingsCatalog.read(settings, "versioning");
`,
			);
		assert.deepStrictEqual(consumer("PnpmSettings"), []);
		assert.match(consumer("string").join("\n"), /not assignable/, "live control: anything else is refused");
	});

	it("mutation control: a type no entry exports, a copy of a root type, an extra export and a lost tag are reported", () => {
		const catalog = files[CATALOG] ?? "";
		const mutated = (text: string) => BuiltDeclarations.of({ ...files, [CATALOG]: text });
		const leak = "\ninterface Leaked {}\nexport interface PnpmSettingsCatalog { readonly leaked: Leaked }\n";
		const leaked = mutated(`${catalog}${leak}`);
		assert.deepStrictEqual(leaked.forgottenBy(ENTRY), [`Leaked (${CATALOG})`]);
		assert.deepStrictEqual(leaked.untaggedBy(ENTRY), ["PnpmSettingsCatalog"], "its second declaration has no tag");
		const copied = mutated(`${catalog}\ndeclare class PnpmSettings {}\n`);
		assert.deepStrictEqual(copied.filesDeclaring("PnpmSettings"), ["PnpmSettings.d.ts", CATALOG]);
		const extra = BuiltDeclarations.of({ ...files, [ENTRY]: `${files[ENTRY]}\nexport declare const extra: number;` });
		assert.include(extra.exportsOf(ENTRY), "extra");
	});
});
