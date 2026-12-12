import type { McpGuardHost, McpGuardPolicy, McpGuardRunOptions } from "../../src/guard.js";
import { McpGuard } from "../../src/guard.js";

// Flags: --policy=exit|exitBeforeConnect, --rejection=exit|exitBeforeConnect|log,
// --inject=load|connected|signal:uncaughtException|unhandledRejection, --fail-load, --crash-in-load,
// --trace-load (writes "guard-fixture: load ran" to stderr when load() is called),
// --otlp (exports over OTLP/HTTP JSON to OTEL_EXPORTER_OTLP_ENDPOINT through McpTelemetry, whose flush is beforeExit),
// --genuine-crash=uncaughtException|unhandledRejection (a REAL crash once connected: see below).
const flag = (name: string): string | undefined =>
	process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const has = (name: string): boolean => process.argv.includes(`--${name}`);

const policy: McpGuardPolicy = {
	onUncaught: (flag("policy") ?? "exit") as McpGuardPolicy["onUncaught"],
	onRejection: (flag("rejection") ?? "exit") as NonNullable<McpGuardPolicy["onRejection"]>,
};

// --genuine-crash reuses injectCrash's "connected" point for its timing, but the host turns
// that emit into a real crash Node routes itself: a throw from a timer callback, or a rejected
// promise nothing ever handles. So the guard's listeners meet a genuine post-connect crash.
const genuine = flag("genuine-crash");
const inject = genuine === undefined ? flag("inject")?.split(":") : ["connected", genuine];
const injectCrash = (
	inject === undefined ? undefined : { at: inject[0], kind: inject[1] }
) as McpGuardRunOptions<never, never>["injectCrash"];

const genuineHost: McpGuardHost = {
	on: (event: string, listener: (...args: Array<never>) => void) => process.on(event, listener),
	emit: (event: string) => {
		if (event === "uncaughtException") {
			setTimeout(() => {
				throw new Error("[genuine] uncaughtException");
			}, 0);
		} else {
			void Promise.reject(new Error("[genuine] unhandledRejection"));
		}
		return true;
	},
	stderr: process.stderr,
	exit: (code?: number) => process.exit(code),
} as McpGuardHost;

await McpGuard.run({
	label: "guard-fixture",
	host: genuine === undefined ? process : genuineHost,
	policy,
	injectCrash,
	load: async () => {
		if (has("trace-load")) process.stderr.write("guard-fixture: load ran\n");
		if (has("fail-load")) throw new Error("no server here");
		if (has("crash-in-load")) {
			setTimeout(() => {
				throw new Error("crashed while loading");
			}, 0);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		const NodeRuntime = await import("@effect/platform-node/NodeRuntime");
		const NodeStdio = await import("@effect/platform-node/NodeStdio");
		const { Layer } = await import("effect");
		const { fixtureServer } = await import("./server.js");
		const format = (error: unknown) => `formatted(${error instanceof Error ? error.message : String(error)})`;
		const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
		if (has("otlp") && endpoint !== undefined) {
			const { FetchHttpClient } = await import("effect/http");
			const { Otlp, OtlpExporter } = await import("effect/observability");
			const { McpTelemetry } = await import("../../src/index.js");
			const telemetry = McpTelemetry.make({
				// No interval export inside a test: a span reaches the collector only through a flush or the release.
				layer: Otlp.layerJson({
					baseUrl: endpoint,
					resource: { serviceName: "guard-fixture" },
					tracerExportInterval: "1 hour",
					loggerExportInterval: "1 hour",
				}).pipe(
					Layer.provide(FetchHttpClient.layer),
				),
				flush: OtlpExporter.Flusher.use((flusher) => flusher.flush),
			});
			return {
				layer: fixtureServer().pipe(Layer.provide(telemetry.layer), Layer.provide(NodeStdio.layer)),
				runMain: NodeRuntime.runMain,
				format,
				beforeExit: telemetry.beforeExit,
			};
		}
		return { layer: fixtureServer().pipe(Layer.provide(NodeStdio.layer)), runMain: NodeRuntime.runMain, format };
	},
});
