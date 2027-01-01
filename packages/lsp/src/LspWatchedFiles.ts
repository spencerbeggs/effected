import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

const METHOD = "workspace/didChangeWatchedFiles";

/**
 * A glob matched under a base URI: an LSP `RelativePattern`. The base may lie
 * outside every workspace folder.
 *
 * @public
 */
export interface LspRelativePattern {
	/** The URI, or the workspace folder, `pattern` is matched under. {@link LspUri.fromPath} writes one from a path. */
	readonly baseUri:
		| string
		| {
				/** The folder's URI. */
				readonly uri: string;
				/** The folder's name in the client. */
				readonly name: string;
		  };
	/** The glob, relative to `baseUri`. */
	readonly pattern: string;
}

/**
 * The files one watcher reports: an LSP `FileSystemWatcher`.
 *
 * @public
 */
export interface LspFileWatcher {
	/** A glob the client matches against its workspace, or a pattern under a base URI of the server's choosing. */
	readonly globPattern: string | LspRelativePattern;
	/** The events wanted, as the sum of 1 (create), 2 (change) and 4 (delete). Absent, all three. */
	readonly kind?: number;
}

/**
 * The part of a client's `ClientCapabilities` that {@link LspWatchedFiles}
 * reads; the whole `initialize` `params.capabilities` is assignable.
 *
 * @public
 */
export interface LspWatchedFilesCapabilities {
	/** The client's workspace capabilities. */
	readonly workspace?:
		| {
				/** What the client does for `workspace/didChangeWatchedFiles`. */
				readonly didChangeWatchedFiles?:
					| {
							/** Whether a server may register watchers at run time. */
							readonly dynamicRegistration?: boolean | undefined;
							/** Whether a watcher may carry a relative pattern. */
							readonly relativePatternSupport?: boolean | undefined;
					  }
					| undefined;
		  }
		| undefined;
}

/**
 * The two requests of one dynamic registration, each a `method` and `params`
 * to send as they are.
 *
 * @remarks
 * The arrays are mutable, as the specification's TypeScript declarations type
 * them, so the values are assignable where a server library expects its own.
 *
 * @public
 */
export interface LspWatchedFilesRegistration {
	/** The `client/registerCapability` request that starts the watching. */
	readonly register: {
		/** The request's method. */
		readonly method: "client/registerCapability";
		/** The request's parameters. */
		readonly params: {
			/** The one registration. */
			readonly registrations: Array<{
				/** The id the caller chose. */
				readonly id: string;
				/** The notification registered for. */
				readonly method: "workspace/didChangeWatchedFiles";
				/** The watchers. */
				readonly registerOptions: { readonly watchers: Array<LspFileWatcher> };
			}>;
		};
	};
	/** The `client/unregisterCapability` request that ends it. */
	readonly unregister: {
		/** The request's method. */
		readonly method: "client/unregisterCapability";
		/** The request's parameters. */
		readonly params: {
			/** The one registration to end. The specification misspells the name, and a client reads only this spelling. */
			readonly unregisterations: Array<{
				/** The id the watchers were registered under. */
				readonly id: string;
				/** The notification registered for. */
				readonly method: "workspace/didChangeWatchedFiles";
			}>;
		};
	};
}

/**
 * The client cannot take the registration.
 *
 * @remarks
 * `capability` is the one it did not declare: `"dynamicRegistration"`, so it
 * takes no watchers from a server at all, or `"relativePatternSupport"`, so it
 * would take these watchers if none were relative.
 *
 * @public
 */
export class LspWatchedFilesUnsupportedError extends Schema.TaggedError<LspWatchedFilesUnsupportedError>()(
	"LspWatchedFilesUnsupportedError",
	{
		/** The undeclared member of the client's `workspace.didChangeWatchedFiles`. */
		capability: Schema.Literals(["dynamicRegistration", "relativePatternSupport"]),
	},
) {
	override get message(): string {
		return `the client did not declare workspace.didChangeWatchedFiles.${this.capability}`;
	}
}

/**
 * Ask the client to watch files for the server: the dynamic registration of
 * `workspace/didChangeWatchedFiles`, the only way the protocol lets a server
 * choose what is watched. Not instantiable.
 *
 * @remarks
 * Pure: it builds the requests and the server sends them, because this
 * package owns no message loop.
 *
 * @example
 * ```ts
 * import { Result } from "effect";
 * import { LspUri, LspWatchedFiles } from "@effected/lsp";
 *
 * const registration = LspWatchedFiles.registration(
 *   { workspace: { didChangeWatchedFiles: { dynamicRegistration: true, relativePatternSupport: true } } },
 *   {
 *     id: "shared-config",
 *     watchers: [{ globPattern: { baseUri: LspUri.fromPath("/etc/acme"), pattern: "*.toml" } }],
 *   },
 * );
 * if (Result.isSuccess(registration)) console.log(registration.success.register.method);
 * // => "client/registerCapability"
 * ```
 *
 * @public
 */
export class LspWatchedFiles {
	private constructor() {}

	/**
	 * The requests that register `watchers` under `id` and later end them, or
	 * why this client cannot take them.
	 *
	 * @remarks
	 * Send `register` after the client's `initialized` notification, not
	 * before. To change the watchers, register the new ones under a new id and
	 * then send the old registration's `unregister`.
	 *
	 * The registration is refused whole. When one watcher is relative and the
	 * client did not declare `relativePatternSupport`, the string globs are not
	 * registered without it, and the pattern is not rewritten as an absolute
	 * string glob: the specification matches a string against the workspace, so
	 * a client may never report a file outside it. A server left without
	 * watchers must find changes some other way, or on the next request.
	 *
	 * @param capabilities - `params.capabilities` from the client's `initialize` request.
	 * @param options - `id`, unique among the server's live registrations, and the `watchers`, which are copied.
	 * @returns Both requests, or the capability the client lacks.
	 */
	static registration(
		capabilities: LspWatchedFilesCapabilities,
		options: { readonly id: string; readonly watchers: ReadonlyArray<LspFileWatcher> },
	): Result.Result<LspWatchedFilesRegistration, LspWatchedFilesUnsupportedError> {
		const { id, watchers } = options;
		// Read off the wire unchecked, so a `null` anywhere is possible and only a literal `true` is a declaration.
		const declared = capabilities?.workspace?.didChangeWatchedFiles;
		if (declared?.dynamicRegistration !== true) {
			return Result.fail(LspWatchedFilesUnsupportedError.make({ capability: "dynamicRegistration" }));
		}
		if (declared.relativePatternSupport !== true && watchers.some((each) => typeof each.globPattern !== "string")) {
			return Result.fail(LspWatchedFilesUnsupportedError.make({ capability: "relativePatternSupport" }));
		}
		return Result.succeed({
			register: {
				method: "client/registerCapability",
				params: { registrations: [{ id, method: METHOD, registerOptions: { watchers: [...watchers] } }] },
			},
			unregister: {
				method: "client/unregisterCapability",
				params: { unregisterations: [{ id, method: METHOD }] },
			},
		});
	}
}
