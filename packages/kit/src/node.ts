/**
 * The Node half of `@effected/kit`: {@link StdoutDivert}, process-wide stdout
 * diversion for a process whose stdout is a protocol channel (a hook's JSON
 * answer, an MCP or LSP server's frames), with the original writer handed
 * back for the payload.
 *
 * The root entry never imports `node:*`; this entry imports `node:buffer`
 * (for chunk encodings) and only a consumer that imports it pays for that.
 *
 * @packageDocumentation
 */
export {
	StdoutBuffer,
	type StdoutDiversion,
	StdoutDivert,
	type StdoutDivertHost,
	type StdoutDivertOptions,
	type StdoutDivertScopedOptions,
	type StdoutSink,
} from "./StdoutDivert.js";
