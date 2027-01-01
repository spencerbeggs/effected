import {
	BunResolver,
	GitHubAuth,
	GitHubReleaseFeed,
	JsRuntime,
	NodeRelease,
	NodeResolver,
	NodeSchedule,
	ResolvedVersions,
	RuntimeChecksum,
	RuntimeDistribution,
} from "@effected/runtimes";
import { Effect, Layer, Schema } from "effect";

// No return annotations: the emitted declarations have to name the classes and the unions themselves.
export const resolved = (range: string) =>
	Effect.flatMap(NodeResolver.NodeResolver, (resolver) => resolver.resolve({ range })).pipe(
		Effect.provide(NodeResolver.layerOffline),
	);
export const phases = (options: NodeResolver.Options) => options.phases;
export const bun = BunResolver.layer.pipe(Layer.provide(GitHubReleaseFeed.layerDefault));
export const tags = Effect.flatMap(GitHubReleaseFeed.GitHubReleaseFeed, (feed) => feed.listTags("oven-sh", "bun"));
export const auth = GitHubAuth.layerAnonymous;
export const schedule = (data: NodeSchedule.Data) => NodeSchedule.fromData(data);
export const phase = (release: NodeRelease.NodeRelease, at: Parameters<typeof release.phase>[1]) =>
	release.phase(NodeSchedule.empty, at);
export const downloaded = (runtime: JsRuntime.JsRuntime, request: RuntimeDistribution.Request) =>
	Effect.flatMap(RuntimeDistribution.resolve(runtime, request), (found) =>
		Effect.map(RuntimeChecksum.sha256(found), (digest) => ({ digest, found })),
	);
export const host = (os: string, arch: string) => RuntimeDistribution.hostFromRunner(os, arch);
export const isResolved = Schema.is(ResolvedVersions.ResolvedVersions);
