import * as SemVer from "@effected/semver/SemVer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import { booleanFromValue } from "../../internal/coerce.js";
import type { PnpmMajor } from "../PnpmSetting.js";
import type {
	PnpmSettingConversion,
	PnpmSettingConversionFailure,
	PnpmSettingsConversion,
} from "../PnpmSettingsConversion.js";
import { deprecationOf } from "./deprecations.js";
import { REMOVED_IN_13 } from "./majors.js";

type Settings = Readonly<Record<string, unknown>>;
type Reason = PnpmSettingConversionFailure["reason"];

/**
 * What a rule did with its settings: the document's new successors and how it
 * went, or why the setting stays. `leaves` is the rest of a section only part
 * of which moved.
 */
type Outcome =
	| {
			readonly sets: Settings;
			readonly outcome: PnpmSettingConversion["outcome"];
			readonly to: ReadonlyArray<string>;
			readonly leaves?: { readonly value: Settings; readonly detail: string };
	  }
	| { readonly reason: Reason; readonly detail: string };

type Rule = (value: unknown, settings: Settings, major: PnpmMajor) => Outcome;

const moved = (sets: Settings, ...to: ReadonlyArray<string>): Outcome => ({ sets, outcome: "moved", to });
const superseded = (...to: ReadonlyArray<string>): Outcome => ({ sets: {}, outcome: "superseded", to });
const dropped: Outcome = { sets: {}, outcome: "dropped", to: [] };
const refused = (reason: Reason, detail: string): Outcome => ({ reason, detail });
const invalid = (setting: string, expected: string): Outcome =>
	refused("InvalidValue", `\`${setting}\` is not ${expected}.`);

/** A document's value: an own key that is set, a file's `null` being unset. */
const ownValue = (settings: Settings, name: string): unknown =>
	Object.hasOwn(settings, name) ? (settings[name] ?? undefined) : undefined;

/** A boolean setting's rule, its value coerced as pnpm coerces a file's. */
const boolean =
	(setting: string, rule: (value: boolean, settings: Settings, major: PnpmMajor) => Outcome): Rule =>
	(value, settings, major) => {
		const decoded = booleanFromValue(value);
		return decoded === undefined ? invalid(setting, "a boolean") : rule(decoded, settings, major);
	};

/** Put `value` at `section.key`, unless the section already sets the key and so wins. */
const intoSection = (settings: Settings, section: string, key: string, value: unknown): Outcome => {
	const held = ownValue(settings, section);
	const to = `${section}.${key}`;
	if (held !== undefined && !Predicate.isObject(held)) return invalid(section, "a mapping");
	if (held !== undefined && ownValue(held as Settings, key) !== undefined) return superseded(to);
	return moved({ [section]: { ...held, [key]: value } }, to);
};

/** Whether a map-or-section value is the section, which it is when its map key holds a mapping. */
const isSection = (value: Settings, mapKey: string): boolean => Predicate.isObject(ownValue(value, mapKey));

/** Set `unused` on a map-or-section value, opening the section when it is a plain map. `undefined`: already set. */
const withUnused = (value: Settings, mapKey: string, unused: string): Settings | undefined =>
	isSection(value, mapKey)
		? ownValue(value, "unused") === undefined
			? { ...value, unused }
			: undefined
		: { [mapKey]: value, unused };

const auditConfig: Rule = (value, settings) => {
	if (!Predicate.isObject(value)) return invalid("auditConfig", "a mapping");
	const { ignoreGhsas, ...rest } = value as Settings;
	const leftover = Object.keys(rest);
	if (ignoreGhsas === undefined || ignoreGhsas === null) {
		return leftover.length === 0
			? dropped
			: refused("NoSuccessor", `pnpm reads only \`ignoreGhsas\` of it, not ${leftover.join(", ")}.`);
	}
	if (!Array.isArray(ignoreGhsas)) return invalid("auditConfig.ignoreGhsas", "a list");
	const outcome = intoSection(settings, "audit", "ignore", ignoreGhsas);
	return "reason" in outcome || leftover.length === 0
		? outcome
		: {
				...outcome,
				leaves: {
					value: rest,
					detail: `\`ignoreGhsas\` was converted; pnpm does not read ${leftover.join(", ")}.`,
				},
			};
};

/** pnpm 12 ignores `updateConfig` entirely once `update` is set, so the two are never merged. */
const updateConfig: Rule = (value, settings) => {
	if (!Predicate.isObject(value)) return invalid("updateConfig", "a mapping");
	if (ownValue(settings, "update") !== undefined) return superseded("update");
	const { ignoreDependencies, ...rest } = value as Settings;
	return moved(
		{ update: { ...rest, ...(ignoreDependencies === undefined ? {} : { ignoreDeps: ignoreDependencies }) } },
		"update",
	);
};

/**
 * `sideEffectsCacheReadonly` turns reading on and writing off. The object form
 * of `sideEffectsCache` sets both itself, so the deprecated setting has no say.
 */
const sideEffectsCacheReadonly = boolean("sideEffectsCacheReadonly", (readonly, settings) => {
	const cache = ownValue(settings, "sideEffectsCache");
	if (Predicate.isObject(cache)) return superseded("sideEffectsCache.read", "sideEffectsCache.write");
	if (cache !== undefined && booleanFromValue(cache) === undefined) {
		return invalid("sideEffectsCache", "a boolean or a mapping");
	}
	return readonly
		? moved({ sideEffectsCache: { read: true, write: false } }, "sideEffectsCache.read", "sideEffectsCache.write")
		: dropped;
});

const warnUnusedOverrides = boolean("warnUnusedOverrides", (warn, settings) => {
	const overrides = ownValue(settings, "overrides") ?? {};
	if (!Predicate.isObject(overrides)) return invalid("overrides", "a mapping");
	const section = withUnused(overrides as Settings, "rules", warn ? "warn" : "ignore");
	return section === undefined ? superseded("overrides.unused") : moved({ overrides: section }, "overrides.unused");
});

const pruneCatalogs = (setting: string) =>
	boolean(setting, (prune, settings, major) => {
		const unused = prune ? "prune" : "ignore";
		const catalog = ownValue(settings, "catalog");
		const catalogs = ownValue(settings, "catalogs");
		if (catalog !== undefined && !Predicate.isObject(catalog)) return invalid("catalog", "a mapping");
		if (catalogs !== undefined && !Predicate.isObject(catalogs)) return invalid("catalogs", "a mapping");
		const named = Object.entries(catalogs ?? {});
		if (major === 12) {
			// `catalog.unused` speaks for the named catalogs too, and only the default catalog can hold it.
			const section = withUnused((catalog ?? {}) as Settings, "entries", unused);
			if (section === undefined) return superseded("catalog.unused");
			return catalog === undefined && named.some(([name]) => name === "default")
				? refused(
						"Conflict",
						"The default catalog is under `catalogs.default`, which has no place for `unused`, and pnpm refuses a second one under `catalog`.",
					)
				: moved({ catalog: section }, "catalog.unused");
		}
		// What pnpm 12 pruned by: `catalog.unused` over the deprecated setting, for every catalog.
		const own = catalog === undefined ? undefined : withUnused(catalog as Settings, "entries", unused);
		const overruled = catalog !== undefined && own === undefined;
		const policy = overruled ? ownValue(catalog as Settings, "unused") : unused;
		const to: Array<string> = own === undefined ? [] : ["catalog.unused"];
		const next: Array<readonly [string, unknown]> = [];
		for (const [name, held] of named) {
			if (!Predicate.isObject(held)) return invalid(`catalogs.${name}`, "a mapping");
			const section = withUnused(held as Settings, "entries", String(policy));
			if (section !== undefined) to.push(`catalogs.${name}.unused`);
			next.push([name, section ?? held]);
		}
		if (overruled) {
			// The deprecated value goes nowhere: what the named catalogs get is the default catalog's own policy.
			return {
				sets: to.length === 0 ? {} : { catalogs: Object.fromEntries(next) },
				outcome: "superseded",
				to: ["catalog.unused"],
			};
		}
		return to.length === 0
			? named.length === 0
				? dropped
				: superseded(...named.map(([name]) => `catalogs.${name}.unused`))
			: moved(
					{
						...(own === undefined ? {} : { catalog: own }),
						// `fromEntries` defines own keys, so a catalog named `__proto__` stays one.
						...(named.length === 0 ? {} : { catalogs: Object.fromEntries(next) }),
					},
					...to,
				);
	});

/** A rule for a setting no value of which can move. */
const stays =
	(reason: Reason, detail: string): Rule =>
	() =>
		refused(reason, detail);

/** A boolean whose `harmless` value is what pnpm does without the setting. */
const droppedWhen = (setting: string, harmless: boolean, reason: Reason, detail: string): Rule =>
	boolean(setting, (value) => (value === harmless ? dropped : refused(reason, detail)));

/**
 * The deprecated settings, in the order they are converted. `catalogPrune`
 * comes before the former name it wins over.
 */
const RULES: ReadonlyArray<readonly [setting: string, rule: Rule]> = [
	[
		"auditLevel",
		(value, settings) =>
			typeof value === "string" ? intoSection(settings, "audit", "level", value) : invalid("auditLevel", "a severity"),
	],
	["auditConfig", auditConfig],
	["updateConfig", updateConfig],
	["catalogPrune", pruneCatalogs("catalogPrune")],
	["cleanupUnusedCatalogs", pruneCatalogs("cleanupUnusedCatalogs")],
	["warnUnusedOverrides", warnUnusedOverrides],
	["sideEffectsCacheReadonly", sideEffectsCacheReadonly],
	[
		"enableGlobalVirtualStore",
		boolean("enableGlobalVirtualStore", (global, settings) =>
			ownValue(settings, "virtualStoreType") === undefined
				? moved({ virtualStoreType: global ? "global" : "project" }, "virtualStoreType")
				: superseded("virtualStoreType"),
		),
	],
	[
		"nodeExperimentalPackageMap",
		boolean("nodeExperimentalPackageMap", (load, settings) =>
			intoSection(settings, "nodePackageMap", "mode", load ? "load" : "off"),
		),
	],
	[
		"nodePackageMapType",
		(value, settings) =>
			typeof value === "string"
				? intoSection(settings, "nodePackageMap", "type", value)
				: invalid("nodePackageMapType", "a package map type"),
	],
	[
		"dedupePeerDependents",
		droppedWhen(
			"dedupePeerDependents",
			true,
			"NoSuccessor",
			"`true` is pnpm's behavior without it; nothing replaces `false`.",
		),
	],
	[
		"dedupePeers",
		droppedWhen(
			"dedupePeers",
			false,
			"BehaviorDiffers",
			"`lockfile.format: v13` drops peer suffixes from the lockfile's references instead of shortening them, and changes the lockfile's format.",
		),
	],
	[
		"peerDependencyRules",
		stays(
			"BehaviorDiffers",
			'A rule silences a report; a `:peer` override replaces the range a package declares, and "-" removes the peer.',
		),
	],
	[
		"ignoredOptionalDependencies",
		stays("Unverified", 'An override of `<name>:optional` to "-" is not established to skip the same packages.'),
	],
	[
		"namedRegistries",
		stays("Unverified", "A `prefix` belongs in the `registries` declaration of its URL, which may hold other roles."),
	],
	[
		"registrySupportsTimeField",
		stays(
			"BehaviorDiffers",
			"It answers for every registry; `supportsTimeField` answers for the one it is declared on.",
		),
	],
];

/** What pnpm 13 removed with no deprecation in pnpm 12: reported to a document bound for pnpm 13. */
const ruled: ReadonlySet<string> = new Set(RULES.map(([setting]) => setting));
const REMOVED_ONLY = REMOVED_IN_13.filter((setting) => !ruled.has(setting));

/** The first pnpm that reads `setting`'s successor, when `target` is older than it. */
const tooOldFor = (setting: string, target: PnpmMajor | SemVer.SemVer): string | undefined => {
	if (typeof target === "number") return undefined;
	const since = Option.getOrUndefined(Option.flatMap(deprecationOf(setting), (found) => found.successorSince));
	return since === undefined || target.gte(Result.getOrThrow(SemVer.parseResult(since))) ? undefined : since;
};

/** `PnpmSettingsCatalog.convertDeprecated`. */
export const convertDeprecated = (settings: Settings, target: PnpmMajor | SemVer.SemVer): PnpmSettingsConversion => {
	const major: PnpmMajor = typeof target === "number" ? target : target.major >= 13 ? 13 : 12;
	let current: Settings = { ...settings };
	const converted: Array<PnpmSettingConversion> = [];
	const unconverted: Array<PnpmSettingConversionFailure> = [];
	for (const [setting, rule] of RULES) {
		const value = ownValue(current, setting);
		if (value === undefined) continue;
		const result = rule(value, current, major);
		if ("reason" in result) {
			unconverted.push({ setting, reason: result.reason, detail: result.detail });
			continue;
		}
		// A successor this pnpm does not read holds no value for it, whether it was just written or already there.
		const since = result.outcome === "dropped" ? undefined : tooOldFor(setting, target);
		if (since !== undefined) {
			unconverted.push({
				setting,
				reason: "TargetTooOld",
				detail: `pnpm ${since} is the first to read ${result.to.map((to) => `\`${to}\``).join(" and ")}.`,
			});
			continue;
		}
		const { [setting]: _, ...rest } = current;
		current = {
			...rest,
			...result.sets,
			...(result.leaves === undefined ? {} : { [setting]: result.leaves.value }),
		};
		converted.push({ setting, outcome: result.outcome, to: result.to });
		if (result.leaves !== undefined) {
			unconverted.push({ setting, reason: "NoSuccessor", detail: result.leaves.detail });
		}
	}
	if (major === 13) {
		for (const setting of REMOVED_ONLY) {
			if (ownValue(current, setting) === undefined) continue;
			unconverted.push({ setting, reason: "NoSuccessor", detail: "pnpm 13 does not read it and nothing replaces it." });
		}
	}
	return { settings: current, converted, unconverted };
};
