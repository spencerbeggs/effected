import { LspEdit, LspFrame, LspPositionIndex, LspWatchedFiles } from "@effected/lsp";

// No return annotation: the emitted declaration has to name the types itself.
export const decoded = LspFrame.decodeResult(LspFrame.encode({ jsonrpc: "2.0", method: "exit" }));
export const edit = LspEdit.replacement("one", "two");
export const index = LspPositionIndex.make("one");
export const registration = LspWatchedFiles.registrationResult({}, { id: "config", watchers: [] });
