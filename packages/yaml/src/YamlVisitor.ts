/**
 * A `Stream` of typed events over YAML text (documents, collections, pairs, scalars, aliases, comments, directives and
 * recovered errors) in document order.
 *
 * @example
 * ```ts
 * import { YamlVisitor } from "@effected/yaml";
 * import { Effect, Stream } from "effect";
 *
 * // Mapping keys are scalar events too, so keys and values interleave.
 * const scalars = YamlVisitor.visit("a: 1\nb:\n  - x\n").pipe(
 *   Stream.filter(YamlVisitor.Event.$is("Scalar")),
 *   Stream.map((event) => event.value),
 *   Stream.runCollect,
 * );
 * // Effect.runSync(scalars) // => ["a", 1, "b", "x"]
 * ```
 *
 * @packageDocumentation
 */

// SAX-style AST visitor: a demand-driven `Stream` of typed events over a
// parsed YAML document, enabling early termination (`Stream.take`) without
// building a full in-memory result beyond the AST itself.
//
// The event union is a `Data.TaggedEnum` — serializable tagged values with
// structural equality, consistent with the rest of the library; `_tag`
// narrowing suffices, so there are no `is*` guards. There is no collecting
// variant: `Stream.filter` + `Stream.runCollect` cover it.
//
// This is the AST-level visitor only — the CST layer stays internal.

import type * as SourceIndex from "@effected/source/SourceIndex";
import * as Data from "effect/Data";
import * as Stream from "effect/Stream";
import { composeAllDocuments } from "./internal/composer/document.js";
import type { Path } from "./internal/edit.js";
import type { CollectionStyle, KeyName, ScalarStyle, YamlNode, YamlPair } from "./internal/node.js";
import { YamlAlias, YamlMap, YamlScalar, YamlSeq, keyNameIn } from "./internal/node.js";
import type { RawYamlDocument } from "./internal/raw-document.js";
import type { YamlDiagnostic } from "./internal/yamlDiagnostic.js";
import { fromRaw, lazyLineIndex } from "./internal/yamlDiagnostic.js";
import type { ParseOptions } from "./internal/yamlOptions.js";

/**
 * The discriminated union of YAML AST visitor events. Every variant carries
 * `path` (segments from the document root) and `depth` (zero-based nesting
 * level); collection/scalar begin events also carry `style` and the optional
 * `tag`/`anchor`.
 *
 * A segment of `path` is the index of a list item, or the name a key has on
 * the object `Yaml.parse` returns: `"90"` for the key `90`, `""` for an empty
 * one, and for an alias the name of the scalar it stands for. So
 * `YamlFormat.modify` and the `find` of a node take the path. A mapping or a
 * sequence used as a key has no such name: its segment is `""`, and no path
 * leads to its entry.
 *
 * `Error` carries a materialized {@link YamlDiagnostic.YamlDiagnostic} for
 * every diagnostic recorded while composing the document — fatal or not.
 *
 * @public
 */
export type Event = Data.TaggedEnum<{
	DocumentStart: {
		readonly path: Path;
		readonly depth: number;
		readonly directives: ReadonlyArray<{ readonly name: string; readonly parameters: ReadonlyArray<string> }>;
	};
	DocumentEnd: { readonly path: Path; readonly depth: number };
	MapStart: {
		readonly path: Path;
		readonly depth: number;
		readonly style: CollectionStyle;
		readonly tag?: string;
		readonly anchor?: string;
	};
	MapEnd: { readonly path: Path; readonly depth: number };
	SeqStart: {
		readonly path: Path;
		readonly depth: number;
		readonly style: CollectionStyle;
		readonly tag?: string;
		readonly anchor?: string;
	};
	SeqEnd: { readonly path: Path; readonly depth: number };
	Pair: { readonly path: Path; readonly depth: number; readonly key: unknown; readonly value: unknown };
	Scalar: {
		readonly path: Path;
		readonly depth: number;
		readonly value: unknown;
		readonly style: ScalarStyle;
		readonly tag?: string;
		readonly anchor?: string;
	};
	Alias: { readonly path: Path; readonly depth: number; readonly name: string };
	Comment: {
		readonly path: Path;
		readonly depth: number;
		readonly text: string;
		/**
		 * Where the comment sits relative to its construct: above it (`"leading"`), behind it (`"trailing"`), before the
		 * closing bracket of a flow collection (`"inside"`, emitted ahead of its end event), or on the line of the `:` of
		 * an entry with a `?` (`"entry"`, emitted between its key and its value).
		 */
		readonly placement: "leading" | "trailing" | "inside" | "entry";
	};
	Directive: { readonly path: Path; readonly depth: number; readonly name: string; readonly parameters: string };
	Error: { readonly path: Path; readonly depth: number; readonly diagnostic: YamlDiagnostic };
}>;

/**
 * Constructors and matchers for the `YamlVisitor.Event` union (e.g.
 * `YamlVisitor.Event.Scalar({ path, depth, value, style })`,
 * `YamlVisitor.Event.$is("MapStart")`).
 *
 * @public
 */
export const Event = Data.taggedEnum<Event>();

/**
 * Create a lazy `Stream` of `YamlVisitor.Event` from YAML text, in document
 * order. Multi-document streams (separated by `---`) produce a separate
 * `DocumentStart`/`DocumentEnd` pair per document. Events are produced on
 * demand, so combining with `Stream.take` allows efficient partial scans
 * of large documents without materializing the whole event sequence.
 *
 * @remarks
 * Infallible at the type level: diagnostics recorded while composing
 * (fatal or not, including an exceeded `maxAliasCount`, recorded as
 * `AliasCountExceeded`) surface as `Error` events inside the stream rather
 * than failing it.
 *
 * @param text - The YAML source to visit.
 * @param options - Optional {@link Yaml.ParseOptions} controlling composition.
 * @returns A lazy `Stream` of `YamlVisitor.Event`, infallible at the type
 *   level.
 *
 * @public
 */
export function visit(text: string, options?: ParseOptions): Stream.Stream<Event> {
	return Stream.fromIterable(visitGen(text, options));
}

function* visitGen(text: string, options?: ParseOptions): Generator<Event> {
	// One line index for the whole stream, built only if a diagnostic needs it.
	const index = lazyLineIndex(text);
	const { documents, streamErrors } = composeAllDocuments(text, {
		strict: options?.strict,
		maxAliasCount: options?.maxAliasCount,
		uniqueKeys: options?.uniqueKeys,
	});

	for (const raw of streamErrors) {
		yield Event.Error({ path: [], depth: 0, diagnostic: fromRaw(index(), raw) });
	}

	for (const doc of documents) {
		yield* walkDocument(doc, index);
	}
}

function* walkDocument(doc: RawYamlDocument, index: () => SourceIndex.SourceIndex): Generator<Event> {
	const path: Path = [];
	const depth = 0;

	for (const dir of doc.directives) {
		yield Event.Directive({ path, depth, name: dir.name, parameters: dir.parameters.join(" ") });
	}

	yield Event.DocumentStart({
		path,
		depth,
		directives: doc.directives.map((d) => ({ name: d.name, parameters: d.parameters })),
	});

	for (const raw of doc.errors) {
		yield Event.Error({ path, depth, diagnostic: fromRaw(index(), raw) });
	}
	for (const raw of doc.warnings) {
		yield Event.Error({ path, depth, diagnostic: fromRaw(index(), raw) });
	}

	if (doc.commentBefore !== undefined) {
		yield Event.Comment({ path, depth, text: doc.commentBefore, placement: "leading" });
	}

	if (doc.contents !== null) {
		yield* walkNode(doc.contents, path, depth, keyNameIn(doc.contents));
	}

	if (doc.comment !== undefined) {
		yield Event.Comment({ path, depth, text: doc.comment, placement: "trailing" });
	}

	yield Event.DocumentEnd({ path, depth });
}

function* walkNode(node: YamlNode, path: Path, depth: number, nameOf: KeyName): Generator<Event> {
	if (node instanceof YamlScalar) {
		if (node.commentBefore !== undefined) {
			yield Event.Comment({ path, depth, text: node.commentBefore, placement: "leading" });
		}
		if (node.comment !== undefined) {
			yield Event.Comment({ path, depth, text: node.comment, placement: "trailing" });
		}
		yield Event.Scalar({
			path,
			depth,
			value: node.value,
			style: node.style,
			...(node.tag !== undefined ? { tag: node.tag } : {}),
			...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
		});
	} else if (node instanceof YamlAlias) {
		if (node.commentBefore !== undefined) {
			yield Event.Comment({ path, depth, text: node.commentBefore, placement: "leading" });
		}
		if (node.comment !== undefined) {
			yield Event.Comment({ path, depth, text: node.comment, placement: "trailing" });
		}
		yield Event.Alias({ path, depth, name: node.name });
	} else if (node instanceof YamlMap) {
		if (node.commentBefore !== undefined) {
			yield Event.Comment({ path, depth, text: node.commentBefore, placement: "leading" });
		}
		if (node.comment !== undefined) {
			yield Event.Comment({ path, depth, text: node.comment, placement: "trailing" });
		}
		yield Event.MapStart({
			path,
			depth,
			style: node.style,
			...(node.tag !== undefined ? { tag: node.tag } : {}),
			...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
		});
		for (const pair of node.items) {
			yield* walkPair(pair, path, depth + 1, nameOf);
		}
		if (node.commentInside !== undefined) {
			yield Event.Comment({ path, depth, text: node.commentInside, placement: "inside" });
		}
		yield Event.MapEnd({ path, depth });
	} else if (node instanceof YamlSeq) {
		if (node.commentBefore !== undefined) {
			yield Event.Comment({ path, depth, text: node.commentBefore, placement: "leading" });
		}
		if (node.comment !== undefined) {
			yield Event.Comment({ path, depth, text: node.comment, placement: "trailing" });
		}
		yield Event.SeqStart({
			path,
			depth,
			style: node.style,
			...(node.tag !== undefined ? { tag: node.tag } : {}),
			...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
		});
		for (let i = 0; i < node.items.length; i++) {
			const item = node.items[i] as YamlNode;
			yield* walkNode(item, [...path, i], depth + 1, nameOf);
		}
		if (node.commentInside !== undefined) {
			yield Event.Comment({ path, depth, text: node.commentInside, placement: "inside" });
		}
		yield Event.SeqEnd({ path, depth });
	}
}

function* walkPair(pair: YamlPair, parentPath: Path, depth: number, nameOf: KeyName): Generator<Event> {
	const resolvedKey = pair.key instanceof YamlScalar ? pair.key.value : null;
	const resolvedValue = pair.value instanceof YamlScalar ? pair.value.value : null;

	const pairPath: Path = [...parentPath, nameOf(pair.key) ?? ""];

	// The comments of the key and the value are emitted by their own walks below,
	// at this same pairPath. The one on the line of the `:` is the entry's.

	yield Event.Pair({ path: pairPath, depth, key: resolvedKey, value: resolvedValue });

	// Walk into the key node — emits a Scalar event for scalar keys, or
	// sub-events for complex keys (e.g. a YamlMap used as a key).
	yield* walkNode(pair.key, pairPath, depth + 1, nameOf);

	if (pair.comment !== undefined) {
		yield Event.Comment({ path: pairPath, depth, text: pair.comment, placement: "entry" });
	}

	// Walk into the value node — emits a Scalar event for scalar values, or
	// sub-events for complex values (maps, sequences, aliases).
	if (pair.value !== null) {
		yield* walkNode(pair.value, pairPath, depth + 1, nameOf);
	}
}
