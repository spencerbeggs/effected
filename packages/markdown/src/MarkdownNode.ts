/**
 * The syntax tree: the node classes, named after their mdast types, their unions, and the vocabularies of the styles
 * they are written in.
 *
 * A node's `type` string and its field names match the mdast specification exactly. Beside them a node carries its
 * source `position`, which `make` fills with {@link MarkdownNode.syntheticPosition} when it is left out, and the
 * optional fields that record how the author spelled it.
 *
 * @packageDocumentation
 */

export type { OfType, Type } from "./internal/node.js";
export {
	Blockquote,
	Break,
	BreakStyle,
	BulletChar,
	Code,
	Definition,
	Delete,
	Emphasis,
	EmphasisChar,
	FenceChar,
	FlowContent,
	FootnoteDefinition,
	FootnoteReference,
	Frontmatter,
	FrontmatterContent,
	FrontmatterFormat,
	Heading,
	HeadingDepth,
	HeadingStyle,
	Html,
	Image,
	ImageReference,
	InlineCode,
	Link,
	LinkReference,
	List,
	ListContent,
	ListDelimiter,
	ListItem,
	MarkdownNode,
	MdxFlowExpression,
	MdxJsxAttribute,
	MdxJsxAttributeContent,
	MdxJsxAttributeValueExpression,
	MdxJsxExpressionAttribute,
	MdxJsxFlowElement,
	MdxJsxTextElement,
	MdxTextExpression,
	MdxjsEsm,
	Paragraph,
	PhrasingContent,
	Point,
	Position,
	ReferenceType,
	Root,
	RowContent,
	Strong,
	Table,
	TableAlign,
	TableCell,
	TableContent,
	TableRow,
	Text,
	ThematicBreak,
	ThematicBreakChar,
	syntheticPosition,
} from "./internal/node.js";
