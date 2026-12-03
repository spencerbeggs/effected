import { Context, Effect, Layer, Schema, Stdio, Stream } from "effect";
import { McpSchema, McpServer, Tool, Toolkit } from "effect/ai";
import { McpStdio, type McpStdioOptions, ToolFailure } from "../../src/index.js";

/** A consumer-shaped declared failure: ToolFailure's fields spread into a TaggedError. */
export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", { ...ToolFailure.fields, id: Schema.String }) {}

const remediation = { hint: "Check the id.", suggestedTool: "list_things" };

export const Echo = Tool.make("echo", {
	description: "Echo text back.",
	parameters: Schema.Struct({ text: Schema.String }),
	success: Schema.Struct({ text: Schema.String }),
})
	.annotate(Tool.Title, "Echo")
	.annotate(Tool.Readonly, true);
export const Lookup = Tool.make("lookup", {
	description: "Look a thing up by id.",
	parameters: Schema.Struct({ id: Schema.String }),
	success: Schema.Struct({ id: Schema.String }),
	failure: NotFound,
});
export const Boom = Tool.make("boom", { description: "Always dies.", success: Schema.Struct({ ok: Schema.Boolean }) });
export const Ping = Tool.make("ping", { description: "Takes no parameters.", success: Schema.Struct({ pong: Schema.Boolean }) });
export const Hang = Tool.make("hang", { description: "Never completes.", success: Schema.Struct({ ok: Schema.Boolean }) });
export const Slow = Tool.make("slow", { description: "Completes after a short real delay.", success: Schema.Struct({ ok: Schema.Boolean }) });
export const Garble = Tool.make("garble", {
	description: "Writes a stray line to stdout.",
	success: Schema.Struct({ ok: Schema.Boolean }),
});
export const Grow = Tool.make("grow", {
	description: "Registers another tool at runtime.",
	success: Schema.Struct({ ok: Schema.Boolean }),
});
// A non-object success root that every revision still serves as an outputSchema.
// A top-level string would not do: core serves a string-rooted tool as plain
// text with no outputSchema at all.
export const Tags = Tool.make("tags", { description: "Returns a bare array.", success: Schema.Array(Schema.String) });

export const FixtureKit = Toolkit.make(Echo, Lookup, Boom, Ping, Hang, Slow, Garble, Grow, Tags);

export const FixtureResource = McpServer.resource({
	uri: "fixture://thing",
	name: "thing",
	description: "A single fixture resource.",
	mimeType: "text/plain",
	content: Effect.succeed("fixture content"),
});

/** Stdio and McpServer are captured when the handlers are built, not declared as request-level dependencies. */
export const FixtureHandlers = FixtureKit.toLayer(
	Effect.gen(function* () {
		const stdio = yield* Stdio.Stdio;
		const server = yield* McpServer.McpServer;
		return {
			echo: ({ text }) => Effect.succeed({ text }),
			lookup: ({ id }) =>
				Effect.fail(
					new NotFound({
						id,
						remediation,
						message: ToolFailure.message(`No thing "${ToolFailure.truncate(id)}".`, remediation),
					}),
				),
			boom: () => Effect.die(new Error("kaboom")),
			ping: () => Effect.succeed({ pong: true }),
			hang: () => Effect.never,
			slow: () => Effect.as(Effect.sleep("100 millis"), { ok: true }),
			garble: () => Stream.run(Stream.make("garbage\n"), stdio.stdout()).pipe(Effect.as({ ok: true }), Effect.orDie),
			grow: () =>
				server
					.addTool({
						tool: new McpSchema.Tool({ name: "late", inputSchema: { type: "object" } }),
						annotations: Context.empty(),
						handle: () => Effect.succeed(new McpSchema.CallToolResult({ content: [] })),
					})
					.pipe(Effect.as({ ok: true })),
			tags: () => Effect.succeed(["a", "b"]),
		};
	}),
);

/** The toolkit provided WITH McpStdio.layer — the composition okfit uses. */
export const fixtureServer = (options: Pick<McpStdioOptions, "protocols"> = {}) =>
	Layer.mergeAll(
		McpServer.toolkit(FixtureKit).pipe(Layer.provide(FixtureHandlers)),
		FixtureResource,
	).pipe(Layer.provideMerge(McpStdio.layer({ name: "fixture", version: "0.0.0", ...options })));

const BoomKit = Toolkit.make(Boom);

/** The toolkit MERGED BESIDE McpStdio.layer — it never sees the layer's outputs at build time. */
export const fixtureServerMerged = () =>
	Layer.mergeAll(
		// The shared registry, not McpStdio.layer's output: the toolkit stays a sibling that never inherits LogToStderr.
		McpServer.toolkit(BoomKit).pipe(
			Layer.provide(BoomKit.toLayer({ boom: () => Effect.die(new Error("kaboom")) })),
			Layer.provide(McpServer.McpServer.layer),
		),
		McpStdio.layer({ name: "fixture-merged", version: "0.0.0" }),
	);
