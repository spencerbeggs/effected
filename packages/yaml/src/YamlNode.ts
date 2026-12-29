/**
 * The AST: the scalar, mapping, sequence and alias nodes, the pair a mapping holds, their union, and the vocabularies
 * of the styles they are written in.
 *
 * A node carries its source span, its comments, and its tag and anchor, and finds its descendants by path or by offset.
 *
 * @packageDocumentation
 */

export type { AliasEncoded, MapEncoded, ScalarEncoded, SeqEncoded } from "./internal/node.js";
export {
	CollectionStyle,
	QuoteCompat,
	QuoteStyle,
	ScalarChomp,
	ScalarStyle,
	YamlAlias,
	YamlMap,
	YamlNode,
	YamlPair,
	YamlScalar,
	YamlSeq,
} from "./internal/node.js";
