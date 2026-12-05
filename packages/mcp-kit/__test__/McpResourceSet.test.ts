import { assert, describe, it } from "@effect/vitest";
import { Context, Deferred, Effect, Fiber, Layer, Schema } from "effect";
import { McpProtocol, McpServer, Tool, Toolkit } from "effect/ai";
import type { McpResourceEntry, McpResourceSetChange } from "../src/index.js";
import { McpResourceSet, McpStdio, McpToolkit } from "../src/index.js";
import { McpHarness } from "../src/testing.js";

const PROTOCOLS = [McpProtocol.v2025_06_18, McpProtocol.v2025_11_25, McpProtocol.v2026_07_28] as const;
const LIST_CHANGED = "notifications/resources/list_changed";

interface WireError {
	readonly code: number;
	readonly message: string;
	readonly data?: unknown;
}
interface ReadResult {
	readonly contents: ReadonlyArray<{ readonly uri: string; readonly mimeType?: string; readonly text?: string }>;
}

const uriOf = (id: string): string => `notes://note/${id}`;

const note = (id: string, title = "untitled", body = `body of ${id}`): McpResourceEntry => ({
	uri: uriOf(id),
	name: id,
	description: title,
	mimeType: "text/markdown",
	content: Effect.succeed(body),
});

const notes = (ids: ReadonlyArray<string>, title?: string): ReadonlyArray<McpResourceEntry> =>
	ids.map((id) => note(id, title));

const uris = (ids: ReadonlyArray<string>): ReadonlyArray<string> => ids.map(uriOf);

const change = (parts: Partial<McpResourceSetChange>): McpResourceSetChange => ({
	added: [],
	changed: [],
	removed: [],
	unchanged: [],
	...parts,
});

class Notes extends Context.Service<Notes, McpResourceSet>()("test/Notes") {}

const Changes = Schema.Struct({
	added: Schema.Array(Schema.String),
	changed: Schema.Array(Schema.String),
	removed: Schema.Array(Schema.String),
	unchanged: Schema.Array(Schema.String),
});

/** Reconciles from inside a request, as a tool that changed the underlying data does. */
const Sync = Tool.make("sync", {
	parameters: Schema.Struct({ ids: Schema.Array(Schema.String), title: Schema.String }),
	success: Changes,
});
/** Core's own registration, one resource after another inside a request: the control for the notification count. */
const RawSequential = Tool.make("raw_sequential", {
	parameters: Schema.Struct({ ids: Schema.Array(Schema.String) }),
	success: Schema.Struct({ registered: Schema.Number }),
});
const Kit = Toolkit.make(Sync, RawSequential);

const Handlers = Kit.toLayer(
	Effect.gen(function* () {
		const set = yield* Notes;
		const server = yield* McpServer.McpServer;
		return {
			sync: ({ ids, title }) => set.reconcile(notes(ids, title)),
			raw_sequential: ({ ids }) =>
				Effect.forEach(
					ids,
					(id) =>
						McpServer.registerResource({ uri: `raw://${id}`, name: id, content: Effect.succeed(id) }).pipe(
							Effect.provideService(McpServer.McpServer, server),
						),
					{ discard: true },
				).pipe(Effect.as({ registered: ids.length })),
		};
	}),
);

/** A server with one resource set, a harness on it, and the set itself for reconciles made outside any request. */
const serve = (protocol: McpProtocol.ProtocolAdapter = McpProtocol.v2025_11_25) =>
	Effect.gen(function* () {
		const made = yield* Deferred.make<{
			readonly set: McpResourceSet;
			readonly server: McpServer.McpServer["Service"];
		}>();
		const NotesLive = Layer.effect(Notes)(
			Effect.gen(function* () {
				const set = yield* McpResourceSet.make();
				yield* Deferred.succeed(made, { set, server: yield* McpServer.McpServer });
				return set;
			}),
		);
		const harness = yield* McpHarness.make(
			McpStdio.layer({
				name: "resource-set",
				version: "0.0.0",
				registrations: McpToolkit.layer(Kit).pipe(Layer.provide(Handlers), Layer.provide(NotesLive)),
			}),
			{ protocol },
		);
		yield* harness.initialize;
		return { harness, ...(yield* Deferred.await(made)) };
	});

/** Every `list_changed` the server has sent so far, counted once it has written what it had started to send. */
const listChanges = (harness: McpHarness) => harness.receivedCount(LIST_CHANGED);

const listedUris = (harness: McpHarness) => Effect.map(harness.listResources, (all) => all.map((one) => one.uri));

describe("core's McpServer, as McpResourceSet relies on it", () => {
	it.effect("registering a URI a second time replaces its listed entry", () =>
		Effect.gen(function* () {
			const { harness, server } = yield* serve();
			const register = (description: string) =>
				McpServer.registerResource({
					uri: "raw://twice",
					name: "twice",
					description,
					content: Effect.succeed(description),
				}).pipe(Effect.provideService(McpServer.McpServer, server));
			yield* register("first");
			yield* register("second");
			const listed = (yield* harness.listResources).filter((one) => one.uri === "raw://twice");
			assert.deepStrictEqual(
				listed.map((one) => one.description),
				["second"],
			);
			const read = (yield* harness.readResource("raw://twice")).result as ReadResult;
			assert.strictEqual(read.contents[0]?.text, "second");
		}),
	);

	it.effect("control: sequential registrations inside one request are announced one by one", () =>
		Effect.gen(function* () {
			// The count must be able to see more than one notification, or "exactly one" proves nothing. If core
			// starts merging these, this fails and McpResourceSet no longer needs to register a batch concurrently.
			const { harness } = yield* serve();
			yield* harness.callTool("raw_sequential", { ids: ["a", "b", "c"] });
			assert.strictEqual(yield* listChanges(harness), 3);
		}),
	);
});

describe("McpResourceSet.reconcile", () => {
	for (const protocol of PROTOCOLS) {
		it.effect(`${protocol.protocolVersion}: added resources are listed and read through the protocol`, () =>
			Effect.gen(function* () {
				const { harness, set } = yield* serve(protocol);
				const result = yield* set.reconcile(notes(["a", "dir/b"], "A title"));
				assert.deepStrictEqual(result, change({ added: uris(["a", "dir/b"]) }));
				const listed = yield* harness.listResources;
				assert.deepStrictEqual(
					listed.map((one) => [one.uri, one.name, one.description, one.mimeType]),
					[
						[uriOf("a"), "a", "A title", "text/markdown"],
						[uriOf("dir/b"), "dir/b", "A title", "text/markdown"],
					],
				);
				const read = (yield* harness.readResource(uriOf("dir/b"))).result as ReadResult;
				assert.deepStrictEqual(
					read.contents.map((one) => [one.uri, one.mimeType, one.text]),
					[[uriOf("dir/b"), "text/markdown", "body of dir/b"]],
				);
			}),
		);

		it.effect(
			`${protocol.protocolVersion}: a removed resource reads as an unknown one, and works again when back`,
			() =>
				Effect.gen(function* () {
					const { harness, set } = yield* serve(protocol);
					yield* set.reconcile(notes(["a", "b"]));
					const result = yield* set.reconcile(notes(["b"]));
					assert.deepStrictEqual(result, change({ removed: uris(["a"]), unchanged: uris(["b"]) }));
					assert.deepStrictEqual(yield* listedUris(harness), uris(["b"]));
					assert.deepStrictEqual(yield* set.listed, uris(["b"]));

					const gone = (yield* harness.readResource(uriOf("a"))).error as WireError;
					const unknown = (yield* harness.readResource(uriOf("never-registered"))).error as WireError;
					// The same answer core gives a URI nobody registered, whatever the revision.
					assert.strictEqual(gone.code, unknown.code);
					assert.strictEqual(gone.message, `Resource '${uriOf("a")}' not found`);
					assert.strictEqual(unknown.message, `Resource '${uriOf("never-registered")}' not found`);
					assert.strictEqual(gone.code, protocol.protocolVersion === "2026-07-28" ? -32602 : -32002);
					// The one still in the set is untouched.
					assert.isUndefined((yield* harness.readResource(uriOf("b"))).error);

					const back = yield* set.reconcile(notes(["a", "b"]));
					assert.deepStrictEqual(back, change({ added: uris(["a"]), unchanged: uris(["b"]) }));
					assert.deepStrictEqual(yield* listedUris(harness), uris(["a", "b"]));
					const read = (yield* harness.readResource(uriOf("a"))).result as ReadResult;
					assert.strictEqual(read.contents[0]?.text, "body of a");
				}),
		);
	}

	it.effect("a changed listing is registered again and replaces the listed entry", () =>
		Effect.gen(function* () {
			const { harness, set, server } = yield* serve();
			yield* set.reconcile(notes(["a", "b"], "old"));
			const before = server.resources.find((one) => one.resource.uri === uriOf("b"));
			const result = yield* set.reconcile([note("a", "new"), note("b", "old")]);
			assert.deepStrictEqual(result, change({ changed: uris(["a"]), unchanged: uris(["b"]) }));
			assert.deepStrictEqual(
				(yield* harness.listResources).map((one) => [one.uri, one.description]),
				[
					[uriOf("a"), "new"],
					[uriOf("b"), "old"],
				],
			);
			// The unchanged one kept the very registration it had.
			assert.strictEqual(
				server.resources.find((one) => one.resource.uri === uriOf("b")),
				before,
			);
		}),
	);

	it.effect("each listed field makes an entry changed, and content does not", () =>
		Effect.gen(function* () {
			const { set } = yield* serve();
			const base: McpResourceEntry = { ...note("a"), audience: ["user"], priority: 0.5 };
			yield* set.reconcile([base]);
			const variants: ReadonlyArray<McpResourceEntry> = [
				{ ...base, name: "renamed" },
				{ ...base, description: "retitled" },
				{ ...base, mimeType: "text/plain" },
				{ ...base, audience: ["user", "assistant"] },
				{ ...base, priority: 1 },
			];
			for (const variant of variants) {
				assert.deepStrictEqual(yield* set.reconcile([variant]), change({ changed: uris(["a"]) }));
				assert.deepStrictEqual(yield* set.reconcile([base]), change({ changed: uris(["a"]) }));
			}
			const sameListing = { ...base, audience: ["user"] as const, content: Effect.succeed("other") };
			assert.deepStrictEqual(yield* set.reconcile([sameListing]), change({ unchanged: uris(["a"]) }));
		}),
	);

	it.effect("an unchanged set registers nothing and announces nothing, and a read runs the latest content", () =>
		Effect.gen(function* () {
			const { harness, set, server } = yield* serve();
			yield* harness.callTool("sync", { ids: ["a", "b"], title: "t" });
			assert.strictEqual(yield* listChanges(harness), 1);
			const before = [...server.resources];

			yield* harness.callTool("sync", { ids: ["a", "b"], title: "t" });
			const again = yield* set.reconcile([note("a", "t", "fresh body"), note("b", "t")]);
			assert.deepStrictEqual(again, change({ unchanged: uris(["a", "b"]) }));
			assert.strictEqual(yield* listChanges(harness), 1);
			assert.strictEqual(server.resources.length, before.length);
			for (const [index, registration] of before.entries()) {
				assert.strictEqual(server.resources[index], registration);
			}
			const read = (yield* harness.readResource(uriOf("a"))).result as ReadResult;
			assert.strictEqual(read.contents[0]?.text, "fresh body");
		}),
	);

	it.effect("a reconcile made inside a request announces its whole batch once", () =>
		Effect.gen(function* () {
			const { harness } = yield* serve();
			const structured = (response: { readonly result?: unknown }) =>
				(response.result as { readonly structuredContent: McpResourceSetChange }).structuredContent;

			const added = structured(yield* harness.callTool("sync", { ids: ["a", "b", "c", "d"], title: "t" }));
			assert.deepStrictEqual(added, change({ added: uris(["a", "b", "c", "d"]) }));
			assert.strictEqual(yield* listChanges(harness), 1);

			// Removal alone registers nothing, so the announcement is the set's own.
			const removed = structured(yield* harness.callTool("sync", { ids: ["a"], title: "t" }));
			assert.deepStrictEqual(removed, change({ removed: uris(["b", "c", "d"]), unchanged: uris(["a"]) }));
			assert.strictEqual(yield* listChanges(harness), 2);

			// Back with the listing it left with: listed again without a registration, announced by the set.
			const back = structured(yield* harness.callTool("sync", { ids: ["a", "b"], title: "t" }));
			assert.deepStrictEqual(back, change({ added: uris(["b"]), unchanged: uris(["a"]) }));
			assert.strictEqual(yield* listChanges(harness), 3);

			// Every class at once: a retitle of two, one new, one back with a new title, one removed.
			const mixed = structured(yield* harness.callTool("sync", { ids: ["b", "c", "e"], title: "new" }));
			assert.deepStrictEqual(mixed, change({ added: uris(["c", "e"]), changed: uris(["b"]), removed: uris(["a"]) }));
			assert.strictEqual(yield* listChanges(harness), 4);
			assert.deepStrictEqual(yield* listedUris(harness), uris(["b", "c", "e"]));
		}),
	);

	it.effect("a reconcile made outside a request announces its batch once", () =>
		Effect.gen(function* () {
			const { harness, set } = yield* serve();
			yield* set.reconcile(notes(["a", "b", "c"]));
			assert.strictEqual(yield* listChanges(harness), 1);
			yield* set.reconcile(notes(["c", "d"]));
			assert.strictEqual(yield* listChanges(harness), 2);
		}),
	);

	it.effect("an announcement an interrupted reconcile did not send is sent by the next one", () =>
		Effect.gen(function* () {
			const { harness, server } = yield* serve();
			const reached = yield* Deferred.make<void>();
			let blocked = false;
			const stalling: McpServer.McpServer["Service"] = {
				...server,
				notifications: {
					...server.notifications,
					[LIST_CHANGED]: (params) =>
						blocked
							? Effect.andThen(Deferred.succeed(reached, undefined), Effect.never)
							: server.notifications[LIST_CHANGED](params),
				},
			};
			const set = yield* McpResourceSet.make().pipe(Effect.provideService(McpServer.McpServer, stalling));
			yield* set.reconcile(notes(["a", "b"]));
			const before = yield* listChanges(harness);
			blocked = true;
			const fiber = yield* Effect.forkChild(set.reconcile(notes(["a"])));
			yield* Deferred.await(reached);
			yield* Fiber.interrupt(fiber);
			blocked = false;
			assert.deepStrictEqual(yield* listedUris(harness), uris(["a"]));
			assert.strictEqual(yield* listChanges(harness), before, "control: the interrupted reconcile announced nothing");
			assert.deepStrictEqual(yield* set.reconcile(notes(["a"])), change({ unchanged: uris(["a"]) }));
			assert.strictEqual(yield* listChanges(harness), before + 1);
			yield* set.reconcile(notes(["a"]));
			assert.strictEqual(yield* listChanges(harness), before + 1, "it is sent once");
		}),
	);

	it.effect("two entries with one URI count once, and the later one is used", () =>
		Effect.gen(function* () {
			const { harness, set } = yield* serve();
			const result = yield* set.reconcile([note("a", "first"), note("a", "second")]);
			assert.deepStrictEqual(result, change({ added: uris(["a"]) }));
			assert.deepStrictEqual(
				(yield* harness.listResources).map((one) => one.description),
				["second"],
			);
		}),
	);

	it.effect("a failing content reaches the client as an internal error with its message", () =>
		Effect.gen(function* () {
			const { harness, set } = yield* serve();
			yield* set.reconcile([{ ...note("a"), content: Effect.fail(new Error("the file is unreadable")) }]);
			const error = (yield* harness.readResource(uriOf("a"))).error as WireError;
			assert.strictEqual(error.code, -32603);
			assert.strictEqual(error.message, "the file is unreadable");
		}),
	);
});

describe("McpResourceSet concurrency", () => {
	class Registered extends Context.Service<Registered, { readonly registered: Array<string> }>()("test/Registered") {}

	/**
	 * A server whose `addResource` gives way before it registers, so an unlocked second reconcile would overtake it,
	 * with the start and end of each registration in order. Provided to the whole test: the server's scope must outlive the reconciles.
	 */
	const SlowServer = Layer.effectContext(
		Effect.gen(function* () {
			const real = yield* McpServer.McpServer;
			const registered: Array<string> = [];
			const slow = {
				...real,
				addResource: (options) =>
					Effect.gen(function* () {
						registered.push(`start ${options.resource.uri}`);
						for (let turn = 0; turn < 10; turn++) yield* Effect.yieldNow;
						yield* real.addResource(options);
						registered.push(`end ${options.resource.uri}`);
					}),
			} satisfies McpServer.McpServer["Service"];
			return Context.make(McpServer.McpServer, slow).pipe(Context.add(Registered, { registered }));
		}),
	).pipe(Layer.provide(Layer.fresh(McpServer.McpServer.layer)));

	it.effect("two concurrent reconciles do not interleave", () =>
		Effect.gen(function* () {
			const { registered } = yield* Registered;
			const set = yield* McpResourceSet.make();
			const [first, second] = yield* Effect.all([set.reconcile(notes(["a", "b", "c"])), set.reconcile(notes(["d"]))], {
				concurrency: "unbounded",
			});
			assert.deepStrictEqual(first, change({ added: uris(["a", "b", "c"]) }));
			// The second compared against everything the first registered, which it could only do by waiting for it.
			assert.deepStrictEqual(second, change({ added: uris(["d"]), removed: uris(["a", "b", "c"]) }));
			// Without the lock the second's registration starts while the first's are still under way.
			assert.deepStrictEqual(registered.slice(6), [`start ${uriOf("d")}`, `end ${uriOf("d")}`]);
			assert.deepStrictEqual(
				registered.filter((event) => event.startsWith("end ")).map((event) => event.slice(4)),
				uris(["a", "b", "c", "d"]),
			);
			assert.deepStrictEqual(yield* set.listed, uris(["d"]));
		}).pipe(Effect.provide(SlowServer)),
	);

	it.effect("two concurrent reconciles of one set register each resource once", () =>
		Effect.gen(function* () {
			const { registered } = yield* Registered;
			const set = yield* McpResourceSet.make();
			const both = yield* Effect.all([set.reconcile(notes(["a", "b"])), set.reconcile(notes(["a", "b"]))], {
				concurrency: "unbounded",
			});
			assert.deepStrictEqual(both, [change({ added: uris(["a", "b"]) }), change({ unchanged: uris(["a", "b"]) })]);
			assert.deepStrictEqual(
				registered.filter((event) => event.startsWith("end ")).map((event) => event.slice(4)),
				uris(["a", "b"]),
			);
		}).pipe(Effect.provide(SlowServer)),
	);

	it.effect("the desired set is read once the lock is held, not when reconcile is called", () =>
		Effect.gen(function* () {
			const set = yield* McpResourceSet.make();
			let read = false;
			const lazy: Iterable<McpResourceEntry> = {
				[Symbol.iterator]: () => {
					read = true;
					return notes(["late"])[Symbol.iterator]();
				},
			};
			const second = set.reconcile(lazy);
			assert.isFalse(read);
			const first = yield* Effect.forkChild(set.reconcile(notes(["a"])));
			yield* Effect.yieldNow;
			const waiting = yield* Effect.forkChild(second);
			yield* Effect.yieldNow;
			// The first still holds the lock: the second has not looked at its desired set yet.
			assert.isFalse(read);
			yield* Fiber.join(first);
			assert.deepStrictEqual(yield* Fiber.join(waiting), change({ added: uris(["late"]), removed: uris(["a"]) }));
		}).pipe(Effect.provide(SlowServer)),
	);
});

describe("McpResourceSet content services", () => {
	class Store extends Context.Service<Store, { readonly read: (id: string) => string }>()("test/Store") {}
	class StoredNotes extends Context.Service<StoredNotes, McpResourceSet<Store>>()("test/StoredNotes") {}

	it.effect("a content effect's services are request-level requirements of make", () =>
		Effect.gen(function* () {
			const StoredNotesLive = Layer.effect(StoredNotes)(
				Effect.gen(function* () {
					const set = yield* McpResourceSet.make<Store>();
					yield* set.reconcile([
						{ uri: uriOf("stored"), name: "stored", content: Effect.map(Store, (store) => store.read("stored")) },
					]);
					return set;
				}),
			);
			// @ts-expect-error without middleware providing `Store`, its request-level marker is left in R.
			const unmet: Layer.Layer<StoredNotes, never, McpServer.McpServer> = StoredNotesLive;
			assert.isDefined(unmet);
			const harness = yield* McpHarness.make(
				McpStdio.layer({
					name: "stored",
					version: "0.0.0",
					registrations: Layer.effectDiscard(StoredNotes).pipe(
						Layer.provide(StoredNotesLive),
						Layer.provide(McpToolkit.provideLifetime(Layer.succeed(Store, { read: (id) => `stored ${id}` }))),
					),
				}),
			);
			yield* harness.initialize;
			const read = (yield* harness.readResource(uriOf("stored"))).result as ReadResult;
			assert.strictEqual(read.contents[0]?.text, "stored stored");
		}),
	);
});
