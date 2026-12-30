import { parseResult } from "@effected/templates/SectionDocument";

// No namespace is in scope here, so the emitted declaration has to reach the document and its error by itself.
export const read = (text: string) => parseResult(text);
