/**
 * Language Server Protocol base-protocol framing for Effect v4: encode a
 * message as a `Content-Length` frame, and decode bytes into messages
 * incrementally, as a pure function or a `Stream` transform; and launch an
 * Effect Language Server over stdio without writing anything but frames to
 * stdout, exiting with the code the specification requires; and convert
 * between `file:` URIs and paths (`LspUri`) without `node:url`; and build the
 * minimal `TextEdit` between two versions of a document, in any negotiated
 * position encoding (`LspEdit`), converting offsets to positions through a
 * prebuilt `LspPositionIndex`; and run each request or notification handler
 * under one span of its own (`LspTrace`); and build the requests that ask the
 * client to watch files for the server (`LspWatchedFiles`).
 *
 * @remarks
 * Test tooling lives behind `@effected/lsp/testing` (`LspProbe`, `LspProcess`), so it never
 * enters a runtime import graph.
 *
 * @packageDocumentation
 */
export {
	LspEdit,
	type LspEditOptions,
	type LspRange,
	type LspTextDocumentEdit,
	type LspTextEdit,
	type LspWorkspaceEdit,
} from "./LspEdit.js";
export { LspFrame, type LspFrameDecoded, LspFrameError, LspFrameErrorCode } from "./LspFrame.js";
export type { LspMessage } from "./LspMessage.js";
export { type LspPosition, type LspPositionEncoding, LspPositionIndex } from "./LspPositionIndex.js";
export { type LspExitHost, type LspSessionEnd, LspStdio } from "./LspStdio.js";
export { LspTrace } from "./LspTrace.js";
export { LspUri, type LspUriOptions, type LspUriPlatform } from "./LspUri.js";
export {
	type LspFileWatcher,
	type LspRelativePattern,
	LspWatchedFiles,
	type LspWatchedFilesCapabilities,
	type LspWatchedFilesRegistration,
	LspWatchedFilesUnsupportedError,
} from "./LspWatchedFiles.js";
