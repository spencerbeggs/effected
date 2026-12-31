/**
 * markdownlint's configuration object: resolved against a rule list, and merged over another.
 *
 * Pure and synchronous.
 *
 * @packageDocumentation
 */

// Resolves a markdownlint configuration object into per-rule enabled state,
// severity and settings. A port of markdownlint's `getEffectiveConfig` and
// `mapAliasToRuleNames`, quirks included: keys match case-insensitively, a
// rule name or alias maps to that one rule, a tag maps to every rule carrying
// it, and later keys override earlier ones.

import { aliasMap } from "./internal/lint/alias-map.js";
import type * as LintRule from "./LintRule.js";

/**
 * A rule's severity.
 *
 * @public
 */
export type Severity = "error" | "warning";

/**
 * A markdownlint configuration object. Keys match case-insensitively.
 *
 * @public
 */
export type LintConfig = Readonly<Record<string, unknown>>;

/**
 * A configuration resolved against a rule list.
 *
 * @public
 */
export interface Effective {
	/** Keyed by a rule's first name, upper-cased. */
	readonly enabled: ReadonlyMap<string, boolean>;
	/** Keyed by a rule's first name, upper-cased. */
	readonly severity: ReadonlyMap<string, Severity>;
	/** The rule's settings with `enabled` and `severity` removed. */
	readonly settings: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

/**
 * Resolve `config` against `rules`: every rule gets an enabled state, a
 * severity and a settings record, defaulting per the `default` key.
 *
 * @public
 */
export function resolve(config: LintConfig, rules: ReadonlyArray<LintRule.LintRule>): Effective {
	const entries = Object.entries(config);
	let defaultEnabled = true;
	let defaultSeverity: Severity = "error";
	for (const [key, value] of entries) {
		if (key.toUpperCase() === "DEFAULT") {
			defaultEnabled = !!value;
			if (value === "warning") {
				defaultSeverity = "warning";
			}
			break;
		}
	}
	const aliases = aliasMap(rules);
	const enabled = new Map<string, boolean>();
	const severity = new Map<string, Severity>();
	const settings = new Map<string, Readonly<Record<string, unknown>>>();
	const noSettings = Object.freeze({});
	for (const rule of rules) {
		const name = ruleKey(rule);
		enabled.set(name, defaultEnabled);
		severity.set(name, defaultSeverity);
		settings.set(name, noSettings);
	}
	for (const [key, value] of entries) {
		let ruleEnabled = false;
		let ruleSeverity: Severity = "error";
		let ruleSettings: Record<string, unknown> = {};
		if (value) {
			// A null-prototype object (`Object.create(null)`) is an object too, as markdownlint reads it.
			if (value instanceof Object || Object.getPrototypeOf(value) === null) {
				const object = value as { enabled?: unknown; severity?: unknown };
				ruleEnabled = object.enabled === undefined || !!object.enabled;
				ruleSeverity = object.severity === "warning" ? "warning" : "error";
				ruleSettings = Object.fromEntries(Object.entries(value).filter(([k]) => k !== "enabled" && k !== "severity"));
			} else {
				ruleEnabled = true;
				ruleSeverity = value === "warning" ? "warning" : "error";
			}
		}
		Object.freeze(ruleSettings);
		for (const name of aliases.get(key.toUpperCase()) ?? []) {
			settings.set(name, ruleSettings);
			enabled.set(name, ruleEnabled);
			severity.set(name, ruleSeverity);
		}
	}
	return { enabled, severity, settings };
}

/**
 * markdownlint's shallow `extends` merge: `{ ...base, ...over }` without `extends`.
 *
 * @public
 */
export function merge(base: LintConfig, over: LintConfig): LintConfig {
	const { extends: _extends, ...merged } = { ...base, ...over };
	return merged;
}

/**
 * The identity key for a rule: `rule.names[0].toUpperCase()`.
 *
 * @public
 */
export function ruleKey(rule: LintRule.LintRule): string {
	return rule.names[0].toUpperCase();
}
