import * as Schema from "effect/Schema";
import type { CatalogUrls, SchemaLayout, SchemaVersion } from "./SchemaVersioning.js";
import { SchemaVersioning } from "./SchemaVersioning.js";

/**
 * A fileMatch hygiene finding: a value in a lint report, not an error —
 * SchemaStore reviewers reject entries over these, so surfacing them
 * locally is the point, but a warned entry is still a valid entry.
 *
 * @public
 */
export class CatalogLintFinding extends Schema.Class<CatalogLintFinding>("CatalogLintFinding")({
	/** Which hygiene check fired. */
	check: Schema.Literals(["GenericFileMatch", "ComplexFileMatch"]),
	/** The `fileMatch` pattern the finding is about. */
	pattern: Schema.String,
	/** Human-readable explanation with the SchemaStore rationale. */
	message: Schema.String,
}) {}

// File extensions whose bare `*.<ext>` (or `**/*.<ext>`) patterns claim every
// file of a common config format — the "generic pattern" SchemaStore rejects.
const CONFIG_EXTENSIONS = new Set([
	"cfg",
	"conf",
	"env",
	"ini",
	"json",
	"json5",
	"jsonc",
	"properties",
	"toml",
	"xml",
	"yaml",
	"yml",
]);

// Base names so generic that claiming one claims another tool's config file
// (the Hugo `config.toml` rejection example from SchemaStore's CONTRIBUTING).
const GENERIC_BASENAMES = new Set(["conf", "config", "configuration", "options", "settings"]);

// Glob constructs SchemaStore asks contributors to avoid: brace alternation
// (expand into multiple simple patterns instead), extglob groups, character
// classes and negation.
const COMPLEX_GLOB = /[{}[\]]|[?*+@!]\(|^!/;

// Two labels one version apart in spelling only (`1.2`, `1.2.0`) would mint
// two `versions` keys and two URLs for one document; `defineConfig` already
// refuses them, and the library entry point must too.
const assertDistinctVersions = (name: string, versions: ReadonlyArray<SchemaVersion>): void => {
	const seen: Array<SchemaVersion> = [];
	for (const version of versions) {
		const duplicate = seen.find((v) => SchemaVersioning.Order(v, version) === 0);
		if (duplicate !== undefined) {
			throw new Error(
				`CatalogEntry.assemble: "${name}" declares the same version twice, as "${duplicate}" and "${version}"`,
			);
		}
		seen.push(version);
	}
};

const lintPattern = (pattern: string): ReadonlyArray<CatalogLintFinding> => {
	const findings: Array<CatalogLintFinding> = [];
	const basename = pattern.slice(pattern.lastIndexOf("/") + 1);
	const dot = basename.lastIndexOf(".");
	const stem = dot === -1 ? basename : basename.slice(0, dot);
	const extension = dot === -1 ? "" : basename.slice(dot + 1).toLowerCase();
	if (stem === "*" && CONFIG_EXTENSIONS.has(extension)) {
		findings.push(
			CatalogLintFinding.make({
				check: "GenericFileMatch",
				pattern,
				message: `"${pattern}" claims every .${extension} file; SchemaStore rejects generic patterns — match the specific file name(s) the schema owns`,
			}),
		);
	} else if (GENERIC_BASENAMES.has(stem.toLowerCase()) && CONFIG_EXTENSIONS.has(extension)) {
		findings.push(
			CatalogLintFinding.make({
				check: "GenericFileMatch",
				pattern,
				message: `"${pattern}" matches the generic name "${basename}", which other tools also use; SchemaStore rejects generic patterns — qualify it with a tool-specific name or directory`,
			}),
		);
	}
	if (COMPLEX_GLOB.test(pattern)) {
		findings.push(
			CatalogLintFinding.make({
				check: "ComplexFileMatch",
				pattern,
				message: `"${pattern}" uses complex glob constructs; SchemaStore asks for simple patterns — expand alternations into multiple entries`,
			}),
		);
	}
	return findings;
};

/**
 * A SchemaStore `catalog.json` entry: the class is the schema, so decoding
 * an existing entry and encoding one for submission are the same artifact.
 * `versions` is present only for versioned catalogs
 * ({@link SchemaVersioning.catalogUrls} assembles both modes).
 *
 * @public
 */
export class CatalogEntry extends Schema.Class<CatalogEntry>("CatalogEntry")({
	/** The schema's display name in the catalog. */
	name: Schema.String,
	/** The catalog description. */
	description: Schema.String,
	/** Glob patterns editors match files against. */
	fileMatch: Schema.Array(Schema.String),
	/** The schema URL — the unversioned file, or the latest version. */
	url: Schema.String,
	/**
	 * Versioned mode only: label → schema URL. Inserted ascending, but key
	 * order is not a contract — bare-major labels enumerate first (see
	 * `SchemaVersioning.catalogUrls`); derive ordering from the labels.
	 */
	versions: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
}) {
	/**
	 * Assembles an entry from a catalog identity plus
	 * {@link SchemaVersioning.catalogUrls}' inputs: pass `versions` for the
	 * versioned mode (the `versions` map and latest-pointing `url` are
	 * derived), omit it for the unversioned mode. `layout` (default
	 * `"flat"`), `appendVersion` (default `true`) and `current` (default: the
	 * newest label) are forwarded to {@link SchemaVersioning.catalogUrls}
	 * verbatim. Throws an `Error` naming
	 * both spellings when two labels compare equal under
	 * {@link SchemaVersioning.Order} (`1.2` and `1.2.0`): each would be its
	 * own key and URL for one document.
	 */
	static assemble(options: {
		readonly name: string;
		readonly description: string;
		readonly fileMatch: ReadonlyArray<string>;
		readonly baseUrl: string;
		readonly fileBaseName?: string;
		readonly versions?: ReadonlyArray<SchemaVersion>;
		readonly layout?: SchemaLayout;
		readonly appendVersion?: boolean;
		readonly current?: SchemaVersion;
	}): CatalogEntry {
		if (options.versions !== undefined) {
			assertDistinctVersions(options.name, options.versions);
		}
		const urls: CatalogUrls = SchemaVersioning.catalogUrls({
			baseUrl: options.baseUrl,
			name: options.fileBaseName ?? options.name,
			...(options.versions !== undefined ? { versions: options.versions } : {}),
			...(options.layout !== undefined ? { layout: options.layout } : {}),
			...(options.appendVersion !== undefined ? { appendVersion: options.appendVersion } : {}),
			...(options.current !== undefined ? { current: options.current } : {}),
		});
		return CatalogEntry.make({
			name: options.name,
			description: options.description,
			fileMatch: options.fileMatch,
			url: urls.url,
			...(urls.versions !== undefined ? { versions: urls.versions } : {}),
		});
	}

	/**
	 * The fileMatch hygiene lint over this entry's patterns — pure shape
	 * analysis (no glob engine): generic patterns SchemaStore rejects and
	 * complex constructs it asks contributors to expand.
	 */
	lint(): ReadonlyArray<CatalogLintFinding> {
		return CatalogEntry.lintFileMatch(this.fileMatch);
	}

	/**
	 * {@link CatalogEntry.lintFileMatch} over a bare pattern list, for callers
	 * checking patterns before an entry exists.
	 */
	static lintFileMatch(patterns: ReadonlyArray<string>): ReadonlyArray<CatalogLintFinding> {
		return patterns.flatMap(lintPattern);
	}
}
