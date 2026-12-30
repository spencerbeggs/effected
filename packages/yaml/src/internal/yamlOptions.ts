// The two option bags of the value path. Declared here, behind Yaml.ts, because
// the document class and `YamlFormat`'s options are built over them. The engine
// takes the plain records of `options.ts` instead.

import * as Schema from "effect/Schema";
import { CollectionStyle, QuoteCompat, QuoteStyle, ScalarStyle } from "./node.js";
import type { StringifyOptionsInput } from "./options.js";

/**
 * Options controlling parse behavior. All fields are omissible; absent fields
 * resolve to `strict` `true`, `maxAliasCount` `100` (the alias-based
 * denial-of-service guard) and `uniqueKeys` `true` (duplicate mapping keys
 * are errors).
 *
 * Whatever `maxAliasCount` allows, a value that nests deeper than 1024 levels
 * through its aliases fails with `AliasCountExceeded`.
 *
 * Construct with the validated `Yaml.ParseOptions.make({ ... })` — the
 * kit convention (never `new`). Call sites that take a `Yaml.ParseOptions`
 * also accept a structurally-matching plain literal.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 *
 * const options = Yaml.ParseOptions.make({ maxAliasCount: 50 });
 * const parsed = Yaml.parse("a: 1", options);
 * ```
 *
 * @public
 */
export class ParseOptions extends Schema.Class<ParseOptions>("YamlParseOptions")({
	strict: Schema.optionalKey(Schema.Boolean),
	maxAliasCount: Schema.optionalKey(Schema.Number),
	uniqueKeys: Schema.optionalKey(Schema.Boolean),
}) {}

/**
 * Options controlling stringify behavior. All fields are omissible; absent
 * fields resolve to `indent` `2`, `lineWidth` `0`, `defaultScalarStyle`
 * `"plain"`, `defaultCollectionStyle` `"block"`, `sortKeys` `false`,
 * `indentSequences` `false`, `quoteStyle` `"single"`, `quoteCompat` absent
 * (no dialect-compat quoting), `finalNewline` `true` and `forceDefaultStyles`
 * `false`.
 *
 * `lineWidth` controls column-based scalar folding. The default `0` (and any
 * value `<= 0`) never wraps; a positive value folds long plain, double-quoted and
 * block-folded (`>`) scalars at approximately that column, inserting only
 * semantically transparent line breaks. Block-literal (`|`) content is never
 * folded — literal blocks preserve their bytes by definition. Folding is a
 * value-path feature only: `YamlDocument.YamlDocument#stringify` and the `YamlFormat`
 * helpers accept these options but do not fold (see `lineWidth`).
 *
 * `indentSequences` controls the presentation of block sequences nested under
 * a mapping key: `false` (the default) emits them at the key's column, while
 * `true` indents them one level,
 * matching the `yaml` npm package's default output. Top-level sequences stay
 * at column zero in both modes.
 *
 * `quoteStyle` selects the quote character used when a `plain`-styled scalar
 * (the `defaultScalarStyle` default) turns out to require quoting: `"single"`
 * (the default) emits `'@parcel/watcher'`, while `"double"` emits `"@parcel/watcher"`, matching the `yaml` npm
 * package's `singleQuote: false` output. It is a fallback selector only:
 * scalars that need no quoting stay plain, and an explicit
 * `defaultScalarStyle` of `"single-quoted"` or `"double-quoted"` still wins.
 *
 * A string the requested scalar style cannot hold is written in one that can,
 * so it reads back exactly. A carriage return or another C0 control character
 * always makes it double-quoted, as does a block style inside a flow
 * collection, and so does a tab on the plain fallback path. A string with
 * line breaks is a block scalar where one is requested as plain or
 * single-quoted.
 *
 * Construct with the validated `Yaml.StringifyOptions.make({ ... })` —
 * the kit convention (never `new`). Call sites that take a
 * `Yaml.StringifyOptions` also accept a structurally-matching plain literal.
 *
 * @example
 * ```ts
 * import { Yaml } from "@effected/yaml";
 *
 * const options = Yaml.StringifyOptions.make({ indentSequences: true });
 * const yaml = Yaml.stringify({ key: ["a", "b"] }, options);
 * // key:
 * //   - a
 * //   - b
 * ```
 *
 * @public
 */
export class StringifyOptions extends Schema.Class<StringifyOptions>("YamlStringifyOptions")({
	indent: Schema.optionalKey(Schema.Number),
	/**
	 * Column at which to fold long scalars. Default `0` (and any value `<= 0`)
	 * never wraps; a positive value folds plain, double-quoted and block-folded
	 * (`>`) scalars at approximately that column, never block-literal (`|`).
	 *
	 * Takes effect only through {@link Yaml.stringify} and
	 * {@link Yaml.stringifyResult} — the two entry points that accept these
	 * options on the value path. The schema factories ({@link Yaml.schemaFromString},
	 * {@link Yaml.schemaAllFromString}, {@link Yaml.FromString}) encode with default
	 * stringify options (`lineWidth` `0`), so their output never folds. The
	 * document/node path — `YamlDocument.YamlDocument#stringify` and the `YamlFormat`
	 * helpers built on it — threads the field into its render context but
	 * never reads it, so it is inert there.
	 */
	lineWidth: Schema.optionalKey(Schema.Number),
	defaultScalarStyle: Schema.optionalKey(ScalarStyle),
	defaultCollectionStyle: Schema.optionalKey(CollectionStyle),
	/**
	 * Write the entries of every mapping in the order of their keys. Default
	 * `false`. A mapping keeps the order it has where another one would put an
	 * alias above its anchor, or change which anchor it stands for.
	 *
	 * A comment moves with the entry below it, also one directly above the first
	 * key: a sort deletes nothing, so no comment has to stay behind to be kept,
	 * as it does where `YamlFormat.modify` removes that key. The header of the
	 * document stays at the top: the first block of comments, where a blank line
	 * divides it from what is below. So does the header of a mapping below its key. Above
	 * a flow collection the header is all that stands above the bracket.
	 */
	sortKeys: Schema.optionalKey(Schema.Boolean),
	indentSequences: Schema.optionalKey(Schema.Boolean),
	/**
	 * Quote style used when a `plain`-styled scalar requires quoting. Default
	 * `"single"`. `"double"` renders
	 * the same scalars double-quoted instead, matching the `yaml` npm
	 * package's `singleQuote: false` output.
	 *
	 * Affects only the plain fallback: scalars that need no quoting stay
	 * plain, and an explicit `defaultScalarStyle` of `"single-quoted"` or
	 * `"double-quoted"` is unaffected.
	 */
	quoteStyle: Schema.optionalKey(QuoteStyle),
	/**
	 * Additionally quote plain scalars a foreign resolution dialect would
	 * coerce to a non-string. Absent (the default) adds no quoting beyond the
	 * YAML 1.2 Core Schema rules.
	 *
	 * `"yaml-1.1"` quotes every plain scalar a YAML 1.1 parser (js-yaml,
	 * PyYAML, libyaml, and the `yaml` npm package's YAML 1.1 schema, whose
	 * lenient resolvers set the outer bound) would implicitly resolve to a
	 * non-string: the extended
	 * boolean spellings (`y`/`yes`/`on`/`off` and case variants — the "Norway
	 * problem"), timestamps (`2024-01-15`, `2001-12-15T02:59:43.1Z`, the
	 * space-separated 1.1 forms), sexagesimal numbers (`1:30`,
	 * `190:20:30.15`), underscore-separated numbers (`1_000`) and the
	 * base-2/8/16 integer forms (`0b1010_0111`, `0777`, `0x_FF`). Use it when
	 * emitted output is parsed downstream by a YAML 1.1 consumer and blanket
	 * `defaultScalarStyle` quoting is too noisy.
	 *
	 * Strictly additive: it never un-quotes anything the 1.2 rules require
	 * quoted, strings no 1.1 parser coerces stay plain, and the quote
	 * character stays governed by `quoteStyle`. Scalars carrying an explicit
	 * tag are exempt, exactly like the 1.2 type-conflict check. Applies
	 * wherever the plain fallback renders — values, mapping keys, flow items —
	 * on both the value path ({@link Yaml.stringify},
	 * {@link Yaml.stringifyResult}) and the node path (`YamlDocument.YamlDocument#stringify`
	 * and the `YamlFormat` helpers).
	 */
	quoteCompat: Schema.optionalKey(QuoteCompat),
	/**
	 * Whether the output ends in a line break. Default `true`. With `false` it
	 * still does where the break belongs to the last value: a block scalar that
	 * keeps its line breaks (`|+`) and ends in an empty line.
	 */
	finalNewline: Schema.optionalKey(Schema.Boolean),
	forceDefaultStyles: Schema.optionalKey(Schema.Boolean),
}) {}

/** The engine's record of these options. A field of the class that is missing here does not compile. */
export const toStringifyInput = (options?: StringifyOptions): StringifyOptionsInput =>
	options === undefined
		? {}
		: ({
				indent: options.indent,
				lineWidth: options.lineWidth,
				defaultScalarStyle: options.defaultScalarStyle,
				defaultCollectionStyle: options.defaultCollectionStyle,
				sortKeys: options.sortKeys,
				indentSequences: options.indentSequences,
				quoteStyle: options.quoteStyle,
				quoteCompat: options.quoteCompat,
				finalNewline: options.finalNewline,
				forceDefaultStyles: options.forceDefaultStyles,
			} satisfies Record<keyof StringifyOptions, unknown>);
