/**
 * Language Server Protocol base-protocol framing for Effect v4: encode a
 * message as a `Content-Length` frame, and decode bytes into messages
 * incrementally, as a pure function or a `Stream` transform; and launch an
 * Effect Language Server over stdio without writing anything but frames to
 * stdout, exiting with the code the specification requires; and convert
 * between `file:` URIs and paths without `node:url`; and build the minimal
 * `TextEdit` between two versions of a document, in any negotiated position
 * encoding, converting offsets to positions through a prebuilt index; and run
 * each request or notification handler under one span of its own; and build
 * the requests that ask the client to watch files for the server.
 *
 * @remarks
 * Test tooling lives behind `@effected/lsp/testing` (`LspProbe`, `LspProcess`), so it never
 * enters a runtime import graph.
 *
 * @packageDocumentation
 */

/** LSP text edits from a document's text, in any negotiated position encoding. */
export * as LspEdit from "./LspEdit.js";
/** The base protocol's `Content-Length` framing: encode, and decode incrementally. */
export * as LspFrame from "./LspFrame.js";
/** The shape of a JSON-RPC 2.0 message in a frame body. */
export * as LspMessage from "./LspMessage.js";
/** Offsets to LSP positions and back, over one text. */
export * as LspPositionIndex from "./LspPositionIndex.js";
/** Launch a Language Server over stdio and exit with the specification's code. */
export * as LspStdio from "./LspStdio.js";
/** One span per request or notification handler. */
export * as LspTrace from "./LspTrace.js";
/** `file:` URIs to paths and back. */
export * as LspUri from "./LspUri.js";
/** The requests that ask the client to watch files for the server. */
export * as LspWatchedFiles from "./LspWatchedFiles.js";
