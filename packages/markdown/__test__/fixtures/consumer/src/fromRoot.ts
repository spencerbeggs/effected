import { Markdown } from "@effected/markdown";

// No return annotation: the emitted declaration has to name the tree and the parse error itself.
export const read = (text: string) => Markdown.parse(text);
