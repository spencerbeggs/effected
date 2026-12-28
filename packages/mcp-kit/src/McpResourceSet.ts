import { McpSchema, McpServer } from "effect/ai";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

/**
 * One resource of a {@link McpResourceSet}: what `resources/list` shows for it, and how a read gets its content.
 *
 * @public
 */
export interface McpResourceEntry<R = never> {
	/** The resource's URI, and its identity in the set: two entries with one URI are one resource, and the later wins. */
	readonly uri: string;
	/** The listed name. */
	readonly name: string;
	/** The listed description. */
	readonly description?: string | undefined;
	/** The listed MIME type, which core also puts on a read whose `content` is a bare string or bytes. */
	readonly mimeType?: string | undefined;
	/** Who the resource is for, as listed. */
	readonly audience?: ReadonlyArray<"user" | "assistant"> | undefined;
	/** How important the resource is, as listed: `0` to `1`. */
	readonly priority?: number | undefined;
	/**
	 * Produces the content of one read. It runs on every `resources/read`, never at reconcile time, and is not part of
	 * what makes an entry changed: each reconcile hands the set the effect to run from then on.
	 *
	 * @remarks
	 * A bare string or bytes are wrapped by core as one content carrying {@link McpResourceEntry.mimeType}; a whole
	 * `ReadResourceResult` is sent as written. A failure reaches the client as a JSON-RPC internal error (`-32603`)
	 * whose message is the failure's own `message`, so fail with text the client may read.
	 */
	readonly content: Effect.Effect<McpSchema.ReadResourceResult | string | Uint8Array, unknown, R>;
}

/**
 * What one {@link McpResourceSet.reconcile} did, as the URIs in each class, each in the order the caller gave them
 * (`removed` in the order they were first listed).
 *
 * @public
 */
export interface McpResourceSetChange {
	/** Now listed and not listed before this reconcile: new to the set, or back in it after being removed. */
	readonly added: ReadonlyArray<string>;
	/** Listed before and still listed, registered again because the name, description, MIME type, audience or priority differs. */
	readonly changed: ReadonlyArray<string>;
	/** Listed before and absent from the desired set: no longer listed, and a read answers as for an unknown resource. */
	readonly removed: ReadonlyArray<string>;
	/** Listed before with the same listing: nothing was registered and nothing announced for these. */
	readonly unchanged: ReadonlyArray<string>;
}

interface Held<R> {
	entry: McpResourceEntry<R>;
	listed: boolean;
}

const sameAudience = (
	a: ReadonlyArray<"user" | "assistant"> | undefined,
	b: ReadonlyArray<"user" | "assistant"> | undefined,
): boolean =>
	a === b ||
	(a !== undefined && b !== undefined && a.length === b.length && a.every((role, index) => role === b[index]));

/** Whether two entries list alike. `content` is deliberately no part of it. */
const sameListing = (a: Omit<McpResourceEntry, "content">, b: Omit<McpResourceEntry, "content">): boolean =>
	a.name === b.name &&
	a.description === b.description &&
	a.mimeType === b.mimeType &&
	a.priority === b.priority &&
	sameAudience(a.audience, b.audience);

/**
 * A set of MCP resources that changes while the server runs: hand it the resources that should exist now, and it
 * brings the server in line with them.
 *
 * @remarks
 * Audience: a server whose resources mirror something that moves under it, such as one resource per file of a
 * directory. The set keeps the record of what it registered, so the server keeps none.
 *
 * {@link McpResourceSet.reconcile} compares the desired entries with what the set registered before, by URI:
 *
 * - **New**: registered with `McpServer.registerResource`.
 * - **Changed** (a different name, description, MIME type, audience or priority): registered again under the same
 *   URI, which replaces the listed entry. Content is never compared: it is read when a client asks.
 * - **Unchanged**: left alone. Nothing is registered and nothing is announced. The entry's `content` effect still
 *   replaces the one held, so a read always runs the effect of the latest reconcile.
 * - **Removed** (registered before, absent now): hidden. Core's server has no way to take a registration away, so
 *   the set registers every resource behind an `McpServer.visibility` check of its own. A removed resource is left
 *   out of `resources/list`, and a read of it gets the answer core gives for a URI that was never registered:
 *   JSON-RPC error `-32002` with the message `Resource '<uri>' not found` on a stateful revision, and `-32602` with
 *   the same message and `data.uri` on the stateless one. Its `content` never runs. Core's own
 *   `McpServer.resources` still holds the registration.
 * - **Back** (removed before, desired again): listed again and readable again, registered again only when its
 *   listing differs from the one it left with.
 *
 * Reconciles on one set run one at a time, in the order they acquire the set's lock: a second call waits for the
 * first to finish and then compares against what the first left. The desired set is read once the lock is held.
 *
 * **What is announced.** A reconcile that changes nothing announces nothing. One that adds, changes, removes or
 * brings back at least one resource announces `notifications/resources/list_changed`. Core announces once per
 * registration and merges the announcements made in one turn of its scheduler into one notification, so the set
 * makes a reconcile's registrations and its own announcement together, and a reconcile then sends one
 * notification, inside a request or outside one. The merge is core's: the set cannot send one notification for a
 * batch by itself, so treat "one" as what happens, and "at least one when the list changed" as the contract. The
 * stateless revision delivers no such notification on stdio.
 *
 * **Untrusted text.** The set lists `name` and `description` exactly as given, and compares them as given. When
 * they come from a file another party wrote, neutralise them before handing them over, with `ToolFailure.line` for
 * prose and `UntrustedText.verbatim` from `@effected/kit` for an id or a path: a description is read by an agent.
 *
 * **Services.** {@link McpResourceSet.make} keeps the `McpServer` and the context it is called in. A `content`
 * effect that needs services declares them as `R`, and they become request-level requirements of `make`
 * (`McpServer.McpRequest<"Requires", S>`), met by `McpServer` middleware or `McpToolkit.provideLifetime` provided
 * to the layer that calls `make`, exactly as a tool's declared dependencies are. Middleware provided to that layer
 * runs around every read of the set's resources. An effect with everything already provided needs nothing.
 *
 * A URI must belong to one set: two sets, or a set and a plain `McpServer.resource`, registering the same URI
 * replace each other's entry. A URI that is a file of a registered skill dies the reconcile, as it dies core's own
 * registration.
 *
 * @example
 * ```ts
 * import { McpResourceSet, McpStdio } from "@effected/mcp-kit"
 * import { Context, Effect, Layer } from "effect"
 *
 * declare const loadNotes: Effect.Effect<ReadonlyArray<{ readonly id: string; readonly title: string }>>
 * declare const readNote: (id: string) => Effect.Effect<string, Error>
 *
 * class Notes extends Context.Service<Notes, McpResourceSet>()("app/Notes") {}
 *
 * const desired = Effect.map(loadNotes, (notes) =>
 *   notes.map((note) => ({
 *     uri: `notes://note/${note.id}`,
 *     name: note.id,
 *     description: note.title,
 *     mimeType: "text/markdown",
 *     content: readNote(note.id),
 *   })),
 * )
 *
 * // Built once for the server, and reconciled at boot. A tool handler that changes the notes yields `Notes` and
 * // reconciles again.
 * const NotesLive = Layer.effect(Notes)(
 *   Effect.gen(function* () {
 *     const notes = yield* McpResourceSet.make()
 *     yield* notes.reconcile(yield* desired)
 *     return notes
 *   }),
 * )
 *
 * export const Server = McpStdio.layer({ name: "notes", version: "1.0.0", registrations: NotesLive })
 * ```
 *
 * @public
 */
export class McpResourceSet<R = never> {
	/**
	 * Brings the server's resources in line with `desired` and reports what changed. It never fails.
	 *
	 * @remarks
	 * Pass the whole desired set every time: a URI left out is removed. Two entries with one URI count once, and the
	 * later one is used. See {@link McpResourceSet} for what each class of entry gets and what is announced.
	 *
	 * An interrupted reconcile leaves the set consistent: a registration that did not finish is made again by the next
	 * reconcile, and so is an announcement that was not sent.
	 *
	 * @param desired - every resource the set should list from now on
	 */
	readonly reconcile: (desired: Iterable<McpResourceEntry<R>>) => Effect.Effect<McpResourceSetChange>;

	/** The URIs the set lists right now, in the order they were first listed. */
	readonly listed: Effect.Effect<ReadonlyArray<string>>;

	private constructor(
		reconcile: (desired: Iterable<McpResourceEntry<R>>) => Effect.Effect<McpResourceSetChange>,
		listed: Effect.Effect<ReadonlyArray<string>>,
	) {
		this.reconcile = reconcile;
		this.listed = listed;
	}

	/**
	 * Makes an empty set on the server in context. Call it once per set, where the server's registrations are built,
	 * and share the result: two sets know nothing of each other's registrations.
	 *
	 * @typeParam R - the services the entries' `content` effects read per request; `never` when they need none
	 */
	static readonly make = <R = never>(): Effect.Effect<
		McpResourceSet<R>,
		never,
		McpServer.McpServer | McpServer.McpRequest.From<"Requires", Exclude<R, McpSchema.McpRequestContext>>
	> =>
		Effect.gen(function* () {
			const server = yield* McpServer.McpServer;
			// Holds the request-level services and the middleware provided to the layer calling `make`.
			const captured = yield* Effect.context<never>();
			const lock = yield* Semaphore.make(1);
			// Every URI the set has registered, in first-listed order, with the entry it lists and whether it is listed.
			const held = new Map<string, Held<R>>();

			// The one thing that removes a resource: core leaves a hidden registration out of lists and answers a read
			// of it as it answers an unknown URI. It is asked only about this set's registrations.
			const gate = McpServer.visibility(({ target }) => Effect.sync(() => held.get(target)?.listed === true));

			// The held entry's content, looked up per read, so an unchanged entry still runs its latest effect.
			const contentOf = (uri: string) =>
				Effect.suspend(() => {
					const current = held.get(uri);
					return current?.listed === true
						? current.entry.content
						: Effect.fail(new McpSchema.InternalError({ message: `Resource '${uri}' not found` }));
				});

			const register = (entry: McpResourceEntry<R>): Effect.Effect<void, never, McpServer.McpServer> =>
				Effect.suspend(() => {
					const previous = held.get(entry.uri);
					// Listed before core announces, so a client that lists on the announcement sees the entry.
					held.set(entry.uri, { entry, listed: true });
					return McpServer.registerResource({
						uri: entry.uri,
						name: entry.name,
						description: entry.description,
						mimeType: entry.mimeType,
						audience: entry.audience,
						priority: entry.priority,
						content: contentOf(entry.uri),
					}).pipe(
						// A registration that did not finish is forgotten, so the next reconcile makes it again. The cast
						// drops the request-level markers of `R`, which `make` already requires.
						Effect.onError(() =>
							Effect.sync(() => {
								if (previous === undefined) held.delete(entry.uri);
								else held.set(entry.uri, previous);
							}),
						),
					) as Effect.Effect<void, never, McpServer.McpServer>;
				});

			// Whether a change of what is listed still has to be announced: set while planning, cleared once it is sent, so
			// a reconcile interrupted in between leaves the announcement to the next one.
			let owed = false;
			const announce = Effect.suspend(() => server.notifications["notifications/resources/list_changed"]({})).pipe(
				Effect.tap(() =>
					Effect.sync(() => {
						owed = false;
					}),
				),
				Effect.ignore,
			);

			const apply = (desired: Iterable<McpResourceEntry<R>>): Effect.Effect<McpResourceSetChange> =>
				Effect.suspend(() => {
					const wanted = new Map<string, McpResourceEntry<R>>();
					for (const entry of desired) wanted.set(entry.uri, entry);
					const added: Array<string> = [];
					const changed: Array<string> = [];
					const removed: Array<string> = [];
					const unchanged: Array<string> = [];
					const work: Array<Effect.Effect<void, never, McpServer.McpServer>> = [];
					// A change of what is listed that registers nothing, which core therefore does not announce.
					let unannounced = false;
					for (const [uri, entry] of wanted) {
						const current = held.get(uri);
						if (current === undefined || !sameListing(current.entry, entry)) {
							(current?.listed === true ? changed : added).push(uri);
							work.push(register(entry));
						} else {
							current.entry = entry;
							if (current.listed) {
								unchanged.push(uri);
							} else {
								current.listed = true;
								added.push(uri);
								unannounced = true;
							}
						}
					}
					for (const [uri, current] of held) {
						if (current.listed && !wanted.has(uri)) {
							current.listed = false;
							removed.push(uri);
							unannounced = true;
						}
					}
					if (unannounced) owed = true;
					if (owed) work.push(announce);
					// Together, so core merges every announcement of this reconcile into one notification.
					return Effect.all(work, { concurrency: "unbounded", discard: true }).pipe(
						Effect.provide(gate.layer),
						Effect.provideService(McpServer.McpServer, server),
						// The caller's own context wins over the captured one, which only adds what the caller lacks.
						Effect.updateContext((context: Context.Context<never>) => Context.merge(captured, context)),
						Effect.as({ added, changed, removed, unchanged }),
					);
				});

			return new McpResourceSet<R>(
				// Suspended inside `apply`: the comparison runs once the permit is held, not when `reconcile` is called.
				(desired) => lock.withPermits(1)(apply(desired)),
				Effect.sync(() => [...held].filter(([, current]) => current.listed).map(([uri]) => uri)),
			);
		});
}
