// The catalog engine: pnpm 12's catalog semantics, restated.
//
// Each function below re-implements one pnpm 12.20.0 crate, read rather than
// recalled (okf/decisions/catalog-and-workspace-protocol-owner.md):
//
// - `inlineCatalogs` is `pnpm_catalogs_config::get_catalogs_from_workspace_manifest`
//   (vendored at `.repos/pnpm/pnpm/crates/catalogs-config`);
// - `readPackageMap` is `pnpm_workspace::map_settings::specifiers`' `ReadSection`
//   (pnpm 12.24.0, `.repos/pnpm/pnpm/crates/workspace/src/map_settings`): the
//   default `catalog` and `overrides` take the plain map or a section holding it
//   under `entries` / `rules`;
// - `catalogNameOf` is `pnpm_catalogs_protocol_parser::parse_catalog_protocol`;
// - `rangeOf` is `pnpm_catalogs_resolver::resolve_from_catalog` with the
//   `AsWritten` anchor: an entry resolves to its specifier exactly as written,
//   a `link:` or `file:` entry included, because the kit compares and reports
//   ranges and never installs from them.
//
// The pnpm 11 JavaScript packages (`@pnpm/catalogs.*`) this replaced reject a
// `link:` / `file:` entry, which pnpm 12 resolves.

import { Predicate } from "effect";

/** A catalog map: catalog name → dependency → specifier. */
export type Catalogs = Record<string, Record<string, string>>;

/** The name pnpm gives the unnamed top-level catalog. */
const DEFAULT_CATALOG_NAME = "default";

const CATALOG_PROTOCOL = "catalog:";

/** The normalized entries shape: catalog name → dependency → range. */
export type CatalogEntries = Record<string, Record<string, string>>;

/** Why a catalog specifier could not be resolved. Raw record; the facade types it. */
export interface CatalogMisconfiguration {
	readonly catalogName: string;
	readonly detail: string;
}

/**
 * Project a pnpm-workspace manifest's `catalog` / `catalogs` fields into one
 * `Catalogs` map, the top-level `catalog` under `"default"`.
 *
 * pnpm refuses a manifest that defines the default catalog twice (a top-level
 * `catalog` and a `catalogs.default`). That is a malformed workspace file, a
 * data condition, so it yields the empty map rather than a defect.
 */
export const inlineCatalogs = (manifest: {
	readonly catalog?: Record<string, string> | undefined;
	readonly catalogs?: Record<string, Record<string, string>> | undefined;
}): Catalogs => {
	const { catalog, catalogs: named } = manifest;
	// pnpm 12 tests the key (`contains_key`), not its value, so a
	// `catalogs: { default: ~ }` beside a top-level `catalog` is refused too.
	if (catalog != null && named != null && Object.hasOwn(named, DEFAULT_CATALOG_NAME)) return {};
	const catalogs: Catalogs = {};
	if (catalog != null) define(catalogs, DEFAULT_CATALOG_NAME, catalog);
	if (named != null) {
		for (const [name, entries] of Object.entries(named)) define(catalogs, name, entries);
	}
	return catalogs;
};

/**
 * What pnpm 12 reads from a package-map setting that takes either the plain map
 * or a section holding it under one key: the default `catalog` (`entries`) and
 * `overrides` (`rules`). This restates `pnpm_workspace::map_settings::specifiers`'
 * `ReadSection`: the value is a section exactly when that key holds a mapping;
 * the key holding a specifier string is a package of the plain map. Named
 * `catalogs` have no section form in pnpm 12.
 */
export interface PackageMapRead {
	/** The package map: the value itself, or the section's nested map. */
	readonly map: unknown;
	/** Whether the value was the section form. */
	readonly section: boolean;
	/** The section's other keys (its options, or stray packages); empty for the plain map. */
	readonly options: Readonly<Record<string, unknown>>;
}

/** Read a map-or-section setting under pnpm 12's rule; see {@link PackageMapRead}. */
export const readPackageMap = (value: unknown, key: "entries" | "rules"): PackageMapRead => {
	// `Predicate.isObject` refuses null and arrays: only a mapping opens a section.
	if (!Predicate.isObject(value) || !Object.hasOwn(value, key) || !Predicate.isObject(value[key])) {
		return { map: value, section: false, options: {} };
	}
	const options: Record<string, unknown> = {};
	for (const [name, option] of Object.entries(value)) if (name !== key) define(options, name, option);
	return { map: value[key], section: true, options };
};

/**
 * The options pnpm 12's default-catalog section (`CatalogSettings`) accepts
 * beside `entries`, with the values each takes (`null`: any string).
 *
 * None of them changes what a `catalog:` specifier resolves to: `mode` is how
 * `pnpm add` / `pnpm update` reconcile a direct version with the catalog,
 * `defaultSaveTarget` the catalog `pnpm add` saves to, and `unused` whether an
 * install prunes unused entries. The engine validates them so a file pnpm
 * refuses fails typed, and otherwise discards them.
 */
const CATALOG_SECTION_OPTIONS: Readonly<Record<string, ReadonlyArray<string> | null>> = {
	mode: ["manual", "strict", "prefer"],
	defaultSaveTarget: null,
	unused: ["ignore", "prune"],
};

/** The default catalog's package map, in either form. Tolerant: the section's options are not checked. */
export const defaultCatalogOf = (value: unknown): unknown => readPackageMap(value, "entries").map;

/** The `overrides` package map, in either form (`{ rules, unused }`). Tolerant: `unused` is not checked. */
export const overrideRulesOf = (value: unknown): unknown => readPackageMap(value, "rules").map;

/**
 * Why pnpm 12 would refuse a default-catalog section's options, or `undefined`
 * when it accepts them: a key that is not an option (pnpm: "put all package
 * specifiers inside the nested map"), or an option of the wrong value.
 */
export const catalogSectionProblem = (options: Readonly<Record<string, unknown>>): string | undefined => {
	for (const [name, value] of Object.entries(options)) {
		const allowed = Object.hasOwn(CATALOG_SECTION_OPTIONS, name) ? CATALOG_SECTION_OPTIONS[name] : undefined;
		if (allowed === undefined) {
			return `"catalog" declares "${name}" beside its "entries" section; put all package specifiers inside the nested map`;
		}
		if (value === null) continue;
		if (typeof value !== "string") return `"catalog.${name}" must be a string`;
		if (allowed !== null && !allowed.includes(value)) {
			return `"catalog.${name}" must be one of ${allowed.join(", ")}, got "${value}"`;
		}
	}
	return undefined;
};

/**
 * Merge catalog sources; later sources win per dependency within a catalog.
 * Keys are copied as own data properties, so a `__proto__` name is inert.
 */
export const merge = (...sources: ReadonlyArray<Catalogs | undefined>): Catalogs => {
	const result: Catalogs = {};
	for (const source of sources) {
		if (source == null) continue;
		for (const [name, catalog] of Object.entries(source)) {
			if (catalog == null) continue;
			const target: Record<string, string> = Object.hasOwn(result, name) ? (result[name] ?? {}) : {};
			for (const [dependency, specifier] of Object.entries(catalog)) define(target, dependency, specifier);
			define(result, name, target);
		}
	}
	return result;
};

/** Whether `specifier` is a `catalog:` protocol reference, and which catalog it names. */
export const catalogNameOf = (specifier: string): string | null => {
	if (!specifier.startsWith(CATALOG_PROTOCOL)) return null;
	const name = specifier.slice(CATALOG_PROTOCOL.length).trim();
	return name === "" ? DEFAULT_CATALOG_NAME : name;
};

/** Normalize the arbitrary shape of a catalog map into `CatalogEntries`, dropping anything unusable. */
export const normalize = (raw: unknown): CatalogEntries => {
	if (raw === null || typeof raw !== "object") return {};
	const entries: CatalogEntries = {};
	for (const [catalogName, catalog] of Object.entries(raw as Record<string, unknown>)) {
		if (catalog === null || typeof catalog !== "object") continue;
		const clean: Record<string, string> = {};
		for (const [dependency, value] of Object.entries(catalog as Record<string, unknown>)) {
			if (typeof value === "string") {
				// `__proto__` as a plain assignment would mutate the prototype; route
				// every key through defineProperty, matching JSON.parse semantics.
				define(clean, dependency, value);
			} else if (value !== null && typeof value === "object" && "specifier" in value) {
				// A pnpm LOCKFILE catalog entry is `{ specifier, version }`; the
				// specifier is the declared range, which is what a catalog resolves to.
				const specifier = (value as { readonly specifier: unknown }).specifier;
				if (typeof specifier === "string") define(clean, dependency, specifier);
			}
		}
		define(entries as Record<string, unknown>, catalogName, clean);
	}
	return entries;
};

const define = (target: Record<string, unknown>, key: string, value: unknown): void => {
	if (key === "__proto__") {
		Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
	} else {
		target[key] = value;
	}
};

/**
 * Resolve one `catalog:` specifier against an assembled catalog set.
 *
 * Returns the entry as written on a hit, `undefined` for a specifier that is
 * not a `catalog:` reference, and a `CatalogMisconfiguration` when pnpm would
 * report the reference misconfigured: no entry for the dependency in the named
 * catalog, or an entry that is itself a `catalog:` reference.
 */
export const rangeOf = (
	catalogs: Catalogs,
	dependency: string,
	specifier: string,
): string | undefined | CatalogMisconfiguration => {
	const catalogName = catalogNameOf(specifier);
	if (catalogName === null) return undefined;
	const catalog = Object.hasOwn(catalogs, catalogName) ? catalogs[catalogName] : undefined;
	const entry = catalog !== undefined && Object.hasOwn(catalog, dependency) ? catalog[dependency] : undefined;
	if (entry === undefined) {
		return { catalogName, detail: `No catalog entry '${dependency}' was found for catalog '${catalogName}'.` };
	}
	if (catalogNameOf(entry) !== null) {
		return {
			catalogName,
			detail: `Found invalid catalog entry using the catalog protocol recursively. The entry for '${dependency}' in catalog '${catalogName}' is invalid.`,
		};
	}
	return entry;
};
