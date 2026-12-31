import { parse } from "@effected/markdown/Markdown";
import { decodeWith } from "@effected/markdown/MarkdownFrontmatter";
import { YamlFrontmatter } from "@effected/markdown/YamlFrontmatter";
import * as Schema from "effect/Schema";

// No namespace is in scope here, so the emitted declaration has to reach the error by a specifier of its own.
export const read = (text: string) => parse(text);

export const post = decodeWith(Schema.Struct({ title: Schema.String }), YamlFrontmatter);
