import { decodeAll } from "@effected/lsp/LspFrame";
import type { LspMessage } from "@effected/lsp/LspMessage";
import { make } from "@effected/lsp/LspPositionIndex";

// No namespace is in scope here, so the emitted declaration has to reach the types by a specifier of its own.
export const messages = decodeAll("");
export const index = make("one");
export const method = (message: LspMessage) => message.method;
