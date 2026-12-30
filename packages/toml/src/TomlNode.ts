/**
 * The linear CST of a TOML document: the four expressions that tile its source, the seven value nodes they hold, and
 * the two vocabularies that say how a key or a string was written.
 *
 * A document is a flat list of expressions, never a tree: the source slices of the list, joined in order, are the
 * document byte for byte. Only arrays and inline tables hold values of their own.
 *
 * @packageDocumentation
 */

export {
	Expression,
	KeyKind,
	StringStyle,
	TomlArray,
	TomlArrayTableHeader,
	TomlBoolean,
	TomlDateTimeLiteral,
	TomlFloat,
	TomlInlineEntry,
	TomlInlineTable,
	TomlInteger,
	TomlKey,
	TomlKeyValue,
	TomlString,
	TomlTableHeader,
	TomlTrivia,
	ValueNode,
} from "./internal/node.js";
