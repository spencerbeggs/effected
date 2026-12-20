import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it, vi } from "vitest";

const PACKAGE_ROOT = fileURLToPath(new URL("../", import.meta.url));
const PACKAGES_DIR = fileURLToPath(new URL("../../", import.meta.url));
const PLUGIN = "@effected/pnpm-plugin-effected";
const KIT = "@effected/";
const FAMILY = "@effect/";
const CONFIG = "lib/build/pnpm-config.plugin.ts";
const SOURCE = () => readFileSync(join(PACKAGE_ROOT, CONFIG), "utf8");

/** The index just past the bracket that closes the one opening at `open` (`{` or `[`). */
function closing(source: string, open: number): number {
	const [opener, closer] = source[open] === "[" ? ["[", "]"] : ["{", "}"];
	let depth = 0;
	for (let i = open; i < source.length; i++) {
		if (source[i] === opener) depth++;
		else if (source[i] === closer && --depth === 0) return i + 1;
	}
	return assert.fail(`unbalanced ${opener} at ${open} in ${CONFIG}`);
}

/** The body of the `packages` map of the catalog declared under `anchor`. */
function packagesBody(anchor: string): string {
	const source = SOURCE();
	const start = source.indexOf(anchor);
	assert.notStrictEqual(start, -1, `no \`${anchor}\` catalog declared in ${CONFIG}`);
	const packagesAt = source.indexOf("packages: {", start);
	assert.notStrictEqual(packagesAt, -1, `\`${anchor}\` catalog has no packages map`);
	const open = source.indexOf("{", packagesAt);
	return source.slice(open + 1, closing(source, open) - 1);
}

/**
 * The catalog is declared as an inline object literal inside the
 * `PnpmConfigPlugin(...)` call because that is how `rolldown-pnpm-config`
 * finds it: its `upgrade` CLI statically walks the call argument for
 * `.catalogs.<name>.packages`. Hoisting the literal into an exported `const`
 * would make it importable here and invisible to the rewriter, so this reads the
 * source the same way the CLI does: every top-level entry of a catalog's
 * `packages` map, quoted (`"@effect/vitest"`) or bare (`effect`, `tsdown`),
 * keyed by name and valued by its whole `{ ... }` object.
 */
function entriesOf(anchor: string): Map<string, string> {
	const body = packagesBody(anchor);
	const entries = new Map<string, string>();
	const key = /^\t+(?:"([^"]+)"|([A-Za-z][\w-]*)): \{/gm;
	for (let match = key.exec(body); match !== null; match = key.exec(body)) {
		const open = match.index + match[0].length - 1;
		const close = closing(body, open);
		entries.set(match[1] ?? match[2] ?? "", body.slice(open, close));
		key.lastIndex = close;
	}
	return entries;
}

/** The `effected` catalog's entries. */
const effectedEntries = () => entriesOf("\t\teffected: {");

/** The `effected` catalog's entries whose name starts with `prefix`. */
function entriesWith(prefix: string): Map<string, string> {
	return new Map([...effectedEntries()].filter(([name]) => name.startsWith(prefix)));
}

/** An entry's `dependency` value. */
function dependencyOf(spec: string): string {
	return /\bdependency:\s*"([^"]+)"/.exec(spec)?.[1] ?? "";
}

/** An entry's derived peer, `{ value, strategy }`, or the empty strings when it has none. */
function peerOf(spec: string): { value: string; strategy: string } {
	const match = /\bpeer:\s*\{\s*value:\s*"([^"]+)",\s*strategy:\s*"([^"]+)"\s*\}/.exec(spec);
	return { value: match?.[1] ?? "", strategy: match?.[2] ?? "" };
}

interface Family {
	readonly name: string;
	readonly members: ReadonlyArray<string>;
	readonly exclude: ReadonlyArray<string>;
	readonly owners: ReadonlyArray<string>;
}

/**
 * The `effected` catalog's `families` block, read off the literal the way
 * `upgrade --family` reads it: each family is an object of string literals and
 * literal string lists, so a computed list would fail here as it fails there.
 */
function families(): ReadonlyArray<Family> {
	const source = SOURCE();
	const from = source.indexOf("\t\teffected: {");
	const at = source.indexOf("families: [", from);
	assert.notStrictEqual(at, -1, "the effected catalog declares no families");
	const open = source.indexOf("[", at);
	const block = source.slice(open + 1, closing(source, open) - 1);
	const list = (body: string, field: string): ReadonlyArray<string> => {
		const match = new RegExp(`\\b${field}:\\s*\\[([^\\]]*)\\]`).exec(body);
		return [...(match?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? "");
	};
	const out: Family[] = [];
	for (let i = block.indexOf("{"); i !== -1; ) {
		const end = closing(block, i);
		const body = block.slice(i, end);
		out.push({
			name: /\bname:\s*"([^"]+)"/.exec(body)?.[1] ?? "",
			members: list(body, "members"),
			exclude: list(body, "exclude"),
			owners: list(body, "owners"),
		});
		i = block.indexOf("{", end);
	}
	return out;
}

/** A package-name glob as `rolldown-pnpm-config` matches it: `*` never crosses the scope `/`. */
function globMatches(glob: string, name: string): boolean {
	const pattern = glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
	return new RegExp(`^${pattern}$`).test(name);
}

/** The `effected` entries a family selects: matched by `members`, not by `exclude`. */
function membersOf(family: Family): ReadonlyArray<string> {
	return [...effectedEntries().keys()].filter(
		(name) =>
			family.members.some((glob) => globMatches(glob, name)) && !family.exclude.some((glob) => globMatches(glob, name)),
	);
}

const familyNamed = (name: string): Family => {
	const found = families().find((family) => family.name === name);
	assert.isDefined(found, `no \`${name}\` family declared`);
	return found as Family;
};

/** `effect`'s own exact version, which every member of the `effect` family names. */
function effectVersion(): string {
	const version = dependencyOf(effectedEntries().get("effect") ?? "");
	assert.match(version, /^4\.\d+\.\d+$/, "the catalog's `effect` entry is not an exact 4.x version");
	return version;
}

/**
 * Publishability is `publishConfig.access`, never `private`: every manifest in
 * this repo is `private: true`, and the bundler's publishConfig transform is
 * what produces the publishable one.
 */
function publishablePackages(): string[] {
	return readdirSync(PACKAGES_DIR, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.flatMap((entry) => {
			// A directory without a manifest is not a package. Build output survives a
			// branch switch while tracked files do not, so `packages/<name>/` routinely
			// exists holding only `dist/` and `node_modules/` for a package the checked
			// out branch does not have. Reading straight through crashed this test with
			// an ENOENT naming a package.json nobody deleted.
			const manifest = join(PACKAGES_DIR, entry.name, "package.json");
			if (!existsSync(manifest)) return [];
			return [
				JSON.parse(readFileSync(manifest, "utf8")) as {
					name: string;
					publishConfig?: { access?: string };
				},
			];
		})
		.filter((manifest) => manifest.publishConfig?.access === "public")
		.map((manifest) => manifest.name);
}

describe("effected catalog: the kit", () => {
	it("covers every publishable package except the plugin itself", () => {
		const listed = [...entriesWith(KIT).keys()].sort();
		const expected = publishablePackages()
			.filter((name) => name !== PLUGIN)
			.sort();
		assert.deepStrictEqual(listed, expected);
		assert.isFalse(listed.includes(PLUGIN), "cataloguing the plugin makes the sync loop non-terminating");
	});

	it("uses the object form so a peers catalog is emitted", () => {
		for (const [name, spec] of entriesWith(KIT)) {
			assert.match(dependencyOf(spec), /^\^0\.\d+\.\d+$/, `${name} must declare a caret dependency`);
			// The VALUES, not just the keys: `lock-minor` is what floors the patch while a
			// caret still keeps 0.x minors disjoint, and `source: "workspace"` is what makes
			// the entry resolve to this repo's next release and puts it in the sync's hands.
			// Either one silently changed is a different policy, and a presence-only check
			// cannot tell the difference.
			const peer = peerOf(spec);
			assert.match(peer.value, /^\^0\.\d+\.0$/, `${name} must declare a peer or no peers catalog is emitted`);
			assert.strictEqual(peer.strategy, "lock-minor", `${name} must recompute peers with lock-minor`);
			assert.match(spec, /\bsource:\s*"workspace"/, `${name} must resolve from this workspace`);
		}
	});

	it("declares nothing but the Effect family, the kit and the build chain", () => {
		for (const name of effectedEntries().keys()) {
			assert.isTrue(
				name === "effect" || name.startsWith(KIT) || name.startsWith(FAMILY) || BUILD_CHAIN.includes(name),
				`${name} is neither kit, Effect family nor build chain`,
			);
		}
	});

	it("finds the packages it filters, so an empty catalog cannot pass silently", () => {
		const publishable = publishablePackages();
		assert.isAbove(publishable.length, 1, "publishConfig.access filtering yielded nothing");
		assert.include(publishable, PLUGIN, "the plugin is publishable; it is excluded from the catalog deliberately");
		assert.isAbove(entriesWith(KIT).size, 40, "the reader found the kit half");
	});
});

describe("effected catalog: the Effect family", () => {
	const entries = () =>
		new Map([...effectedEntries()].filter(([name]) => name === "effect" || name.startsWith(FAMILY)));

	it("finds effect and its satellites, so an empty catalog cannot pass silently", () => {
		assert.isAtLeast(entries().size, 20);
		assert.isTrue(entries().has("effect"));
		assert.isTrue(entries().has("@effect/platform-node"));
	});

	// Two locked families: `effect` (core and its satellites, released together on one
	// version) and `tsgo`, which versions on its own 0.x line. Only `effect` names owners:
	// its overrides pin the kit's own edges, never the consumer's whole graph.
	it("declares the effect family over core and the satellites, owned by the kit, and tsgo apart", () => {
		assert.deepStrictEqual(
			families().map((family) => family.name),
			["effect", "tsgo"],
		);
		assert.deepStrictEqual(familyNamed("effect"), {
			name: "effect",
			members: ["effect", "@effect/*"],
			exclude: ["@effect/tsgo"],
			owners: ["@effected/*"],
		});
		assert.deepStrictEqual(familyNamed("tsgo"), { name: "tsgo", members: ["@effect/tsgo"], exclude: [], owners: [] });
	});

	it("puts every Effect-family entry in exactly one family and no kit package in any", () => {
		const effect = membersOf(familyNamed("effect"));
		const tsgo = membersOf(familyNamed("tsgo"));
		assert.deepStrictEqual(tsgo, ["@effect/tsgo"]);
		assert.notInclude(effect, "@effect/tsgo");
		assert.sameMembers([...effect, ...tsgo], [...entries().keys()]);
		for (const name of [...effect, ...tsgo]) assert.isFalse(name.startsWith(KIT), `${name} is a kit package`);
	});

	// A family member is EXACT and moves only through `upgrade --family effect` (the user's
	// `pnpm:up`). Before the family, a caret let the unattended sync cross into 4.1, whose
	// removed root `Crypto` export broke the published kit at import, and a tilde still moved
	// patches unattended. The peer stays floored to the minor under lock-minor, so the kit's
	// published `effect` peer admits every patch of the minor it was built on.
	it("holds every effect-family member exactly at effect's own version, with a peer floored to its minor", () => {
		const version = effectVersion();
		const [, minor] = version.split(".");
		for (const name of membersOf(familyNamed("effect"))) {
			const spec = effectedEntries().get(name) ?? "";
			assert.strictEqual(dependencyOf(spec), version, `${name} is not exact at effect's version`);
			assert.deepStrictEqual(peerOf(spec), { value: `~4.${minor}.0`, strategy: "lock-minor" }, name);
			assert.notMatch(spec, /\bsource:/, `${name} resolves from the registry`);
		}
	});

	it("holds @effect/tsgo exactly on its own 0.x line", () => {
		const spec = effectedEntries().get("@effect/tsgo") ?? "";
		const version = dependencyOf(spec);
		assert.match(version, /^0\.\d+\.\d+$/, "tsgo is not an exact 0.x version");
		const [, minor] = version.split(".");
		assert.deepStrictEqual(peerOf(spec), { value: `^0.${minor}.0`, strategy: "lock-minor" });
	});
});

/** Every package the bundler runs, and the toolchain a package builds against. */
const BUILD_CHAIN = [
	"@microsoft/api-extractor",
	"@microsoft/api-extractor-model",
	"@microsoft/tsdoc",
	"@microsoft/tsdoc-config",
	"@rsbuild/core",
	"@tsdown/exe",
	"@types/node",
	"@types/react",
	"@types/react-dom",
	"ink",
	"react",
	"react-dom",
	"rolldown",
	"rolldown-plugin-dts",
	"tsdown",
	"tsx",
	"typescript",
].sort();

/** The `effected` catalog's build-chain entries. */
const buildEntries = () => new Map([...effectedEntries()].filter(([name]) => BUILD_CHAIN.includes(name)));

describe("effected catalog: the build chain", () => {
	// One catalog: the build chain was folded into `effected`, so no second catalog is declared.
	it("declares one catalog, effected", () => {
		const source = SOURCE();
		const open = source.indexOf("{", source.indexOf("\tcatalogs: {"));
		const block = source.slice(open, closing(source, open));
		assert.deepStrictEqual(
			[...block.matchAll(/^\t\t(?:"([^"]+)"|([A-Za-z][\w-]*)): \{/gm)].map((m) => m[1] ?? m[2]),
			["effected"],
		);
		assert.notInclude(source, '"effected:build"');
	});

	it("carries exactly the build chain and the toolchain", () => {
		assert.deepStrictEqual([...buildEntries().keys()].sort(), BUILD_CHAIN);
	});

	it("gives every entry a dependency, a peer and a strategy, and resolves none from the workspace", () => {
		for (const [name, spec] of buildEntries()) {
			assert.isNotEmpty(dependencyOf(spec), `${name} must declare a dependency`);
			const peer = peerOf(spec);
			assert.isNotEmpty(peer.value, `${name} must declare a peer or no peers catalog is emitted`);
			assert.include(["lock", "lock-minor"], peer.strategy, `${name} must declare a strategy`);
			assert.notMatch(spec, /\bsource:/, `${name} is a registry package`);
		}
	});

	// A build-chain entry is an ordinary npm entry: `upgrade` moves it through `pnpm:up`, the
	// sync never does, and no family locks it or generates an override for it.
	it("puts no build-chain entry in a family", () => {
		const members = families().flatMap(membersOf);
		assert.isAbove(members.length, 20, "the families were read");
		for (const name of BUILD_CHAIN) assert.notInclude(members, name, `${name} is in a family`);
	});

	// tsdown itself asks for ^0.30.0; an older declaration pass is the split the build
	// chain's entry exists to end (effected#1277), so the catalog never names one.
	it("holds rolldown-plugin-dts at the line tsdown asks for", () => {
		assert.match(dependencyOf(buildEntries().get("rolldown-plugin-dts") ?? ""), /^\^0\.30\./);
	});
});

/** The selector's target package: the last `>` segment, its `:prod`-style scope and version selector stripped. */
function targetOf(selector: string): string {
	return (
		selector
			.split(">")
			.at(-1)
			?.replace(/:[a-z]+$/, "")
			.replace(/(.)@.*$/, "$1") ?? ""
	);
}

const PNPMFILE = join(PACKAGE_ROOT, "dist/prod/npm/pkg/pnpmfile.mjs");

/**
 * The built hook, not the source literal: what a consumer runs is the
 * `updateConfig` the bundler emits, so this is the only place the merge with a
 * consumer's own settings can be observed. `dist/prod/npm/pkg` is what the
 * release packs, so it is the published hook, and it is the target the test
 * pre-build keeps fresh.
 */
async function updateConfig(config: Record<string, unknown>): Promise<Record<string, unknown>> {
	assert.isTrue(existsSync(PNPMFILE), "build the plugin before testing its pnpmfile");
	const { hooks } = (await import(PNPMFILE)) as {
		hooks: { updateConfig: (config: Record<string, unknown>) => Promise<Record<string, unknown>> };
	};
	return hooks.updateConfig(config);
}

describe("overrides", () => {
	/**
	 * The overrides a family generates: one `"<owner>><member>:prod": "<version>"` per owner
	 * glob and member, at the member's exact version. `:prod` scopes the pin to an owner's
	 * regular dependencies: its peer range, and a member it lists as optional or dev, are left alone. Derived here from the literal's
	 * `families` block the same way, so the test moves with the catalog and only a
	 * disagreement between the literal and the built hook can fail it. A family with no
	 * owners (tsgo) generates none.
	 */
	function familyPins(): Record<string, string> {
		const pins: Record<string, string> = {};
		for (const family of families()) {
			for (const owner of family.owners) {
				for (const member of membersOf(family)) {
					pins[`${owner}>${member}:prod`] = dependencyOf(effectedEntries().get(member) ?? "");
				}
			}
		}
		assert.strictEqual(pins["@effected/*>effect:prod"], effectVersion());
		return pins;
	}
	const PINS = familyPins();

	// A tool package pins the kit exactly through `catalog:effected:exact` (the carrier closure):
	// every entry of the served `effected` catalog with its operator stripped. The family already
	// serves its exact version, so the two agree there by construction.
	it("serves effected:exact as the effected catalog with every operator stripped", async () => {
		const { catalogs } = (await updateConfig({})) as { catalogs: Record<string, Record<string, string>> };
		const served = catalogs.effected ?? {};
		const exact = catalogs["effected:exact"] ?? {};
		assert.isAtLeast(Object.keys(exact).length, 40, "the exact catalog names the family and the kit");
		assert.sameMembers(Object.keys(exact), Object.keys(served));
		for (const [name, range] of Object.entries(served)) {
			assert.strictEqual(exact[name], range.replace(/^[\^~]/, ""), name);
			assert.match(exact[name] ?? "", /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/, `${name} is a plain version`);
		}
		// The build chain rides along, operators stripped; nothing in this repository reads it there.
		assert.strictEqual(exact.tsdown, (served.tsdown ?? "").replace(/^[\^~]/, ""));
	});

	// The served overrides are the owner-scoped family pins and nothing else: the plugin
	// authors no `overrides` of its own. The release-candidate `platform-node-shared` pairings
	// it once carried are gone, so an authored entry coming back fails here.
	it("serves only the owner-scoped family overrides", async () => {
		const { overrides } = (await updateConfig({})) as { overrides: Record<string, string> };
		assert.deepStrictEqual(overrides, PINS);
		// Positive control on the derivation: the family is more than a handful of members.
		assert.isAtLeast(Object.keys(PINS).length, 21);
		for (const selector of Object.keys(overrides)) {
			assert.isTrue(selector.startsWith("@effected/*>"), `${selector} is not an owner-scoped family pin`);
		}
	});

	// Owner-scoped, never graph-wide: an unrelated package's own `effect` copy is left
	// alone, and the kit runs on the consumer's exact `catalog:effected` value because
	// pnpm never applies an override to a peer edge. Every selector therefore names a
	// parent; a bare `effect@^4.0.0` or `@effect/tsgo` key would be the old graph-wide pin.
	it("pins nothing graph-wide: every selector names a parent", async () => {
		const { overrides } = (await updateConfig({})) as { overrides: Record<string, string> };
		for (const selector of Object.keys(overrides)) {
			assert.include(selector, ">", `${selector} is a graph-wide pin`);
		}
		assert.notProperty(overrides, "effect@^4.0.0");
		assert.isFalse(
			Object.keys(overrides).some((selector) => targetOf(selector) === "@effect/tsgo"),
			"tsgo is locked by its family, never overridden",
		);
	});

	// The kit shares the catalog but is never an override's target: `@effected/*` is the
	// family's owner, the parent of each selector, never what a selector pins.
	it("never pins a kit or build-chain package", async () => {
		const { overrides } = (await updateConfig({})) as { overrides: Record<string, string> };
		for (const selector of Object.keys(overrides)) {
			const target = targetOf(selector);
			assert.isFalse(target.startsWith(KIT), `${selector} pins a kit package`);
			assert.notInclude(BUILD_CHAIN, target, `${selector} pins a build-chain package`);
		}
	});

	it("keeps a consumer's own overrides", async () => {
		const { overrides } = await updateConfig({ overrides: { foo: "1.0.0" } });
		assert.deepStrictEqual(overrides, { ...PINS, foo: "1.0.0" });
	});

	it("lets a consumer's value for the same selector win", async () => {
		const { overrides } = await updateConfig({ overrides: { "@effected/*>effect:prod": "4.1.1" } });
		assert.deepStrictEqual(overrides, { ...PINS, "@effected/*>effect:prod": "4.1.1" });
	});

	// A consumer's override written without the scope names the same owner and member, so it
	// takes the generated one's place: both left standing would be two pins for one edge.
	it("lets a consumer's unscoped override replace the generated one", async () => {
		const { overrides } = await updateConfig({ overrides: { "@effected/*>effect": "4.1.1" } });
		const { "@effected/*>effect:prod": _generated, ...rest } = PINS;
		assert.deepStrictEqual(overrides, { ...rest, "@effected/*>effect": "4.1.1" });
	});
});

describe("the allowed-versions rules", () => {
	// Only the one authored rule is served. `allowedVersionsFromCatalogs` is gone: the locked
	// family serves every satellite at `effect`'s own version, so no satellite-to-effect rule is
	// derived any more, and a rule naming an `@effect/*` satellite coming back fails here.
	it("serves only the authored tsdown>typescript rule", async () => {
		const { peerDependencyRules } = await updateConfig({});
		const allowed = (peerDependencyRules as { allowedVersions?: Record<string, string> }).allowedVersions ?? {};
		assert.deepStrictEqual(allowed, { "tsdown>typescript": "^5.5.0 || ^6.0.0 || ^7.0.0 || ^7.1.0-beta" });
		assert.notInclude(SOURCE(), "allowedVersionsFromCatalogs");
	});
});

describe("the consumer's catalog", () => {
	async function catalogsFor(config: Record<string, unknown>): Promise<Record<string, Record<string, string>>> {
		const out = await updateConfig(config);
		return out.catalogs as Record<string, Record<string, string>>;
	}

	// The hook serves one catalog with its two twins. The `:peers` twin is the peer spelling:
	// `pnpm pack` writes a `catalog:` peer as the catalog's value, and `effected` pins the
	// Effect family exactly, so a peer spelled `catalog:effected` would publish `4.<minor>.<patch>`.
	it("exposes effected, its :peers twin and effected:exact, and no build catalog", async () => {
		const catalogs = await catalogsFor({});
		assert.deepStrictEqual(Object.keys(catalogs).sort(), ["effected", "effected:exact", "effected:peers"]);
	});

	it("serves effected:peers floored to the minor beside the exact effected catalog", async () => {
		const catalogs = await catalogsFor({});
		const pinned = catalogs.effected?.effect ?? "";
		assert.match(pinned, /^4\.\d+\.\d+$/);
		const [, minor] = pinned.split(".");
		assert.strictEqual(catalogs["effected:peers"]?.effect, `~4.${minor}.0`);
		assert.match(catalogs["effected:peers"]?.["@effect/platform-node"] ?? "", /^~4\.\d+\.0$/);
		assert.match(catalogs["effected:peers"]?.["@effect/tsgo"] ?? "", /^\^0\.\d+\.0$/);
		assert.match(catalogs["effected:peers"]?.["@effected/cli-kit"] ?? "", /^\^0\.\d+\.0$/);
		assert.strictEqual(catalogs["effected:peers"]?.tsdown, "^0.23.0");
		assert.isString(catalogs["effected:peers"]?.typescript);
	});

	it("carries the build chain in effected", async () => {
		const { effected } = await catalogsFor({});
		for (const name of BUILD_CHAIN) assert.isString(effected?.[name], `${name} is not served`);
		assert.match(effected?.tsdown ?? "", /^\^0\.\d+\.\d+$/);
		assert.isString(effected?.typescript);
	});

	it("lets a consumer's own build-chain entry win", async () => {
		const catalogs = await catalogsFor({ catalogs: { effected: { typescript: "7.1.1" } } });
		assert.strictEqual(catalogs.effected?.typescript, "7.1.1");
		assert.isString(catalogs.effected?.tsdown, "the rest of the plugin's entries stay");
	});

	// tsdown's own typescript peer admits no 7.1 prerelease, which the build catalog holds.
	it("allows a TypeScript 7.1 prerelease under tsdown", async () => {
		const { peerDependencyRules } = await updateConfig({});
		const allowed = (peerDependencyRules as { allowedVersions?: Record<string, string> }).allowedVersions;
		assert.match(allowed?.["tsdown>typescript"] ?? "", /\^7\.1\.0-beta/);
	});

	it("carries the effect family and the kit in it", async () => {
		const { effected } = await catalogsFor({});
		assert.match(effected?.effect ?? "", /^4\.\d+\.\d+$/);
		assert.match(effected?.["@effect/platform-node"] ?? "", /^4\.\d+\.\d+$/);
		assert.match(effected?.["@effected/cli-kit"] ?? "", /^\^0\.\d+\.\d+$/);
		assert.notProperty(effected, PLUGIN);
	});

	// A consumer's `catalog:effected` dependency is the only lock on the `effect` the kit runs
	// against: pnpm never applies an override to a peer edge, and every kit package peers it. So
	// the served catalog names each family member at its exact literal version, the same version
	// the owner-scoped override pins on the kit's own regular edges.
	it("serves every family member at its exact literal version, the one its override pins", async () => {
		const out = await updateConfig({});
		const effected = (out.catalogs as Record<string, Record<string, string>>).effected ?? {};
		const overrides = out.overrides as Record<string, string>;
		const members = families().flatMap(membersOf);
		assert.isAbove(members.length, 20);
		for (const name of members) {
			const literal = dependencyOf(effectedEntries().get(name) ?? "");
			assert.strictEqual(effected[name], literal, `${name} is served at its exact literal version`);
			const override = overrides[`@effected/*>${name}:prod`];
			if (override !== undefined) assert.strictEqual(override, literal, `${name}'s override agrees`);
		}
		assert.strictEqual(effected.effect, overrides["@effected/*>effect:prod"]);
	});

	// The package's one export, built: it names the catalog and its peers twin, nothing more.
	it("exports effected and effected:peers as its catalogs", async () => {
		const index = join(PACKAGE_ROOT, "dist/prod/npm/pkg/index.js");
		assert.isTrue(existsSync(index), "build the plugin before testing its export");
		const { catalogs } = (await import(index)) as { catalogs: ReadonlyMap<string, ReadonlyMap<string, string>> };
		assert.deepStrictEqual([...catalogs.keys()], ["effected", "effected:peers"]);
		assert.strictEqual(catalogs.get("effected")?.get("tsdown"), (await catalogsFor({})).effected?.tsdown);
	});

	it("keeps a consumer's own catalogs, and its effected entry wins", async () => {
		const catalogs = await catalogsFor({ catalogs: { build: { tsx: "^4.0.0" }, effected: { effect: "4.1.1" } } });
		assert.deepStrictEqual(catalogs.build, { tsx: "^4.0.0" });
		assert.strictEqual(catalogs.effected?.effect, "4.1.1");
	});
});

describe("the effected tool", () => {
	// The tool's four packages and the three carrier libraries they replaced the
	// names of, plus the app kit: a consumer moving from a kit library to its `-kit`
	// name, or adding the tool, reaches each one through `catalog:effected`.
	const TOOL = [
		"@effected/plugin",
		"@effected/cli",
		"@effected/mcp",
		"@effected/engine",
		"@effected/kit",
		"@effected/cli-kit",
		"@effected/mcp-kit",
		"@effected/app",
	];

	it("catalogs the tool packages and the carrier libraries", () => {
		const listed = entriesWith(KIT);
		for (const name of TOOL) assert.isTrue(listed.has(name), `${name} is not in the effected catalog`);
	});

	// `@effected/plugin` is installed as a root devDependency; the hoist makes its
	// bins resolve from every package of a consumer's workspace.
	it("hoists the carrier publicly", async () => {
		const { publicHoistPattern } = await updateConfig({});
		assert.isArray(publicHoistPattern, "the resolved config carries no publicHoistPattern");
		assert.include(publicHoistPattern as ReadonlyArray<string>, "@effected/plugin");
	});
});

/**
 * The pnpm settings that came with the build chain from silk's plugin: the release-age
 * exclusions for the kit, its exact pins and the chain's lockstep satellites, the toolchain hoists, esbuild's build script and
 * the tsdown TypeScript rule. Read off the built hook, where the merge with a consumer's
 * own settings, and with silk's when both plugins run, can be observed.
 */
describe("settings that came with the build chain", () => {
	const EXCLUDED = [
		"@effected/*",
		"@microsoft/api-extractor-model",
		"@oxc-project/*",
		"@rolldown/*",
		"@rushstack/node-core-library",
		"@rushstack/terminal",
		"@rushstack/ts-command-line",
		"@rspack/*",
		"@typescript/*",
		"typescript",
	];
	// The build chain the catalog serves as a caret range. Exempt, a fresh resolve takes a release
	// hours old and the install refuses its new transitive dependency (effected#1525), so none may be
	// served.
	const QUARANTINED = [
		"@microsoft/api-extractor",
		"@rsbuild/*",
		"@tsdown/*",
		"@types/node",
		"@types/react",
		"@types/react-dom",
		"ink",
		"react",
		"react-dom",
		"rolldown",
		"rolldown-plugin-dts",
		"tsdown",
		"tsx",
	];
	// The value both plugins declare for `tsdown>typescript`; one changed alone makes them diverge.
	const TSDOWN_TYPESCRIPT = "^5.5.0 || ^6.0.0 || ^7.0.0 || ^7.1.0-beta";
	/** What silk's plugin hands on for the keys the two plugins share, as of the port. */
	const SILK = {
		minimumReleaseAgeExclude: ["@effected/*", "@oxc-project/*", "@rolldown/*", "@typescript/*", "@pnpm/*", "effect"],
		allowBuilds: { esbuild: true, "better-sqlite3": true },
		peerDependencyRules: { allowedVersions: { "tsdown>typescript": TSDOWN_TYPESCRIPT } },
	};

	/** Run the hook and collect what it warns, which is how a divergence surfaces. */
	async function withWarnings(config: Record<string, unknown>) {
		const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const out = await updateConfig(config);
			return { out, warnings: spy.mock.calls.map((call) => call.join(" ")) };
		} finally {
			spy.mockRestore();
		}
	}

	it("excludes the kit, the exact pins and the lockstep satellites from the release-age quarantine, and no caret-served build-chain package", async () => {
		const { minimumReleaseAgeExclude } = await updateConfig({});
		for (const pattern of [...EXCLUDED, "effect", "@effect/*", "@effect/tsgo-*"]) {
			assert.include(minimumReleaseAgeExclude as string[], pattern);
		}
		for (const pattern of QUARANTINED) {
			assert.notInclude(minimumReleaseAgeExclude as string[], pattern);
		}
		// The quarantine itself is repository policy and stays with silk.
		assert.notProperty(await updateConfig({}), "minimumReleaseAge");
	});

	it("unions a consumer's own exclusions with its own, deduplicated", async () => {
		const { minimumReleaseAgeExclude } = await updateConfig({ minimumReleaseAgeExclude: ["foo", "@rolldown/*"] });
		const list = minimumReleaseAgeExclude as string[];
		assert.include(list, "foo");
		assert.strictEqual(list.filter((p) => p === "@rolldown/*").length, 1);
	});

	it("allows esbuild's build script, and lets a consumer's own value win", async () => {
		assert.deepStrictEqual((await updateConfig({})).allowBuilds, { esbuild: true });
		assert.deepStrictEqual((await updateConfig({ allowBuilds: { esbuild: false } })).allowBuilds, { esbuild: false });
	});

	it("merges silk's settings for the same keys silently", async () => {
		const { out, warnings } = await withWarnings(SILK);
		assert.deepStrictEqual(warnings, [], "two plugins declaring the same value must not diverge");
		assert.deepStrictEqual(out.allowBuilds, { esbuild: true, "better-sqlite3": true });
		const rules = out.peerDependencyRules as { allowedVersions: Record<string, string> };
		assert.strictEqual(rules.allowedVersions["tsdown>typescript"], TSDOWN_TYPESCRIPT);
		const list = out.minimumReleaseAgeExclude as string[];
		for (const pattern of [...EXCLUDED, "@pnpm/*"]) assert.strictEqual(list.filter((p) => p === pattern).length, 1);
	});

	// The control for the silent merge above: a divergent value for the same key does warn,
	// so an empty warning list means the values agreed, not that nothing was checked.
	it("warns when another plugin's tsdown rule diverges", async () => {
		const { warnings } = await withWarnings({
			peerDependencyRules: { allowedVersions: { "tsdown>typescript": "^5.0.0" } },
		});
		assert.isNotEmpty(warnings);
		assert.match(warnings.join("\n"), /tsdown>typescript/);
	});

	// The carrier and the build catalog's toolchain are hoisted, as silk hoists them. Missing
	// peers stay loud: the kit peers typescript and @types/node, so silencing a missing one
	// would hide a build that cannot run.
	it("hoists the carrier and the toolchain, and silences no missing peer", async () => {
		const out = await updateConfig({});
		assert.sameMembers(out.publicHoistPattern as string[], [
			"@effected/plugin",
			"typescript",
			"@effect/tsgo",
			"@types/node",
			"@types/react",
			"@types/react-dom",
			"tsx",
		]);
		const rules = out.peerDependencyRules as { ignoreMissing?: string[] };
		assert.deepStrictEqual(rules.ignoreMissing ?? [], []);
	});
});
