// `NodeCrypto.layerDigest` is the one backend this module still provides itself: the cache key needs `Digest`, and
// requiring it in `R` would widen `Bundler.build`'s requirements past `FileSystem | Path`. Files go through `R`.
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as ImageBackend from "@effected/images/ImageBackend";
import * as ImageCache from "@effected/images/ImageCache";
import * as ImageCacheKey from "@effected/images/ImageCacheKey";
import type * as ImageFormat from "@effected/images/ImageFormat";
import type * as BundleManifest from "@effected/manifest/BundleManifest";
import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import type { OgImageGenerator, OgImageInfo } from "./bundle-config.js";

/**
 * A configured `openGraph.generate` renderer threw, returned no bytes, or returned bytes that are
 * not an image. Fails the build: a half-written OG image is worse than none.
 *
 * @public
 */
export class OgGenerateError extends Data.TaggedError("OgGenerateError")<{
	readonly packageName: string;
	readonly cause: unknown;
}> {
	get message(): string {
		const reason = this.cause instanceof Error ? this.cause.message : String(this.cause);
		return `Open Graph image generation failed for ${this.packageName}: ${reason}`;
	}
}

/**
 * The renderer an `[package.bundle.openGraph] generate` name selects.
 *
 * @remarks
 * Nothing renders here, but a build asking for an image fails now rather than after its passes when a peer is absent.
 * Both peers are optional, so the renderer's module and its peers load only for a package that asks. `importModule`
 * replaces the dynamic import of a peer.
 *
 * @public
 */
export const resolveOgGenerator = (
	name: "satori",
	options: { readonly packageName: string; readonly importModule?: (specifier: string) => Promise<unknown> },
): Effect.Effect<OgImageGenerator, OgGenerateError> =>
	Effect.tryPromise({
		try: async () => {
			const importModule = options.importModule ?? ((specifier: string) => import(specifier));
			const peers = OG_RENDERER_PEERS[name];
			await Promise.all(
				peers.map((peer) =>
					importModule(peer).catch((cause: unknown) => {
						// "Install both" is only true of the peer itself: one installed but broken, say a native binding missing
						// for this platform, needs its own error.
						throw new Error(
							isPeerNotFound(cause, peer)
								? `generate = "${name}" needs the optional peers ${peers.join(" and ")}; install both to generate Open Graph images`
								: `generate = "${name}" could not load the installed peer ${peer}: ${CauseMessage.fromUnknown(cause) ?? String(cause)}`,
							{ cause },
						);
					}),
				),
			);
			const { ogImage } = await import("./og-satori.js");
			return ogImage.satori();
		},
		catch: (cause) => new OgGenerateError({ packageName: options.packageName, cause }),
	});

/** Whether an import failed because the peer itself is not installed, rather than something it loads in turn. */
const isPeerNotFound = (cause: unknown, peer: string): boolean =>
	Predicate.hasProperty(cause, "code") &&
	(cause.code === "ERR_MODULE_NOT_FOUND" || cause.code === "MODULE_NOT_FOUND") &&
	(CauseMessage.fromUnknown(cause) ?? "").includes(`'${peer}'`);

/** The optional peers each renderer needs. */
const OG_RENDERER_PEERS = { satori: ["satori", "@resvg/resvg-js"] } as const;

/** The image types an Open Graph consumer can render; anything else fails rather than shipping a mislabeled file. */
const ACCEPT = ["png", "jpeg", "webp"] as const satisfies ReadonlyArray<ImageFormat.ImageFormat>;

/**
 * The cache key's params: exactly what the generator receives, so any change to its input is a miss.
 * `Schema.Struct` drops undeclared keys, so the `satisfies` clauses fail to compile when a field is
 * added to {@link OgImageInfo} without being keyed here (or removed from it but kept here).
 */
const OgImageInfoKey = Schema.Struct({
	name: Schema.String,
	packageName: Schema.String,
	version: Schema.String,
	tagline: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	project: Schema.optional(
		Schema.Struct({
			name: Schema.optional(Schema.String),
			tagline: Schema.optional(Schema.String),
		} satisfies Record<keyof NonNullable<OgImageInfo["project"]>, Schema.Top>),
	),
} satisfies Record<keyof OgImageInfo, Schema.Top>);

/**
 * The cache is an optimization, never a reason to fail a build that rendered a valid image: an
 * unreadable entry is a miss and a failed store is dropped. Generator and validation failures still
 * surface, because those come from `ImageCache` itself, not the backend.
 */
const tolerantDirectory = (directory: string) =>
	Layer.effect(
		ImageBackend.ImageBackend,
		Effect.gen(function* () {
			const backend = yield* ImageBackend.ImageBackend;
			return {
				get: (key: string) => backend.get(key).pipe(Effect.orElseSucceed(() => Option.none())),
				set: (params: ImageBackend.SetParams) => backend.set(params).pipe(Effect.ignore),
			};
		}),
	).pipe(Layer.provide(ImageBackend.layerDirectory({ directory })));

/**
 * Where generated images persist across builds, and the salt naming the generator's identity.
 *
 * @public
 */
export interface OgImageCacheOptions {
	readonly directory: string;
	/** Change it whenever the generator's output changes for the same input; the cache cannot see code. */
	readonly salt: string;
}

/**
 * The salt the cross-build cache runs under, or `undefined` to always regenerate: an explicit
 * `cacheSalt` string wins, `false` disables, and otherwise the generator's own salt applies.
 *
 * @public
 */
export function resolveOgCacheSalt(
	generate: OgImageGenerator,
	cacheSalt: string | false | undefined,
): string | undefined {
	if (cacheSalt === false) return undefined;
	return cacheSalt ?? generate.cacheSalt;
}

/**
 * Options for {@link writeGeneratedOgImage}.
 *
 * @public
 */
export interface WriteGeneratedOgImageOptions {
	readonly generate: (info: OgImageInfo) => Promise<Uint8Array>;
	readonly info: OgImageInfo;
	/** The meta bundle dir; the image lands at `og/<unscopedName>.<ext>` beneath it. */
	readonly outMetaDir: string;
	readonly unscopedName: string;
	/** Reuse a previous build's image for the same info and salt; omitted, the generator always runs. */
	readonly cache?: OgImageCacheOptions | undefined;
}

/**
 * Run the generator (or reuse a cached render), size the bytes, and write `og/<unscoped>.<ext>`
 * under the meta dir. Returns the manifest image entry (bundle-relative path, MIME type, dimensions).
 *
 * @public
 */
export const writeGeneratedOgImage = (
	options: WriteGeneratedOgImageOptions,
): Effect.Effect<BundleManifest.OpenGraphImage, OgGenerateError, FileSystem.FileSystem | Path.Path> => {
	const { packageName } = options.info;
	const backend = options.cache === undefined ? ImageBackend.layerNoop : tolerantDirectory(options.cache.directory);
	return Effect.gen(function* () {
		const { bytes, facts } = yield* Effect.gen(function* () {
			const key = yield* ImageCacheKey.fromParams(OgImageInfoKey, options.info, {
				salt: options.cache?.salt ?? "",
				namespace: "og",
			});
			const cache = yield* ImageCache.ImageCache;
			return yield* cache.getOrGenerate(
				key,
				// A consumer-supplied generator: its rejection is passed through for the cache to wrap.
				// @effect-diagnostics-next-line unknownInEffectCatch:off
				() => Effect.tryPromise({ try: () => options.generate(options.info), catch: (cause) => cause }),
				{ accept: ACCEPT },
			);
		}).pipe(
			Effect.provide(ImageCache.layer.pipe(Layer.provide(backend), Layer.provideMerge(NodeCrypto.layerDigest))),
			Effect.mapError((cause) => new OgGenerateError({ packageName, cause })),
		);
		const fs = yield* FileSystem.FileSystem;
		const { join } = yield* Path.Path;
		const relative = `og/${options.unscopedName}.${facts.extension}`;
		yield* fs.makeDirectory(join(options.outMetaDir, "og"), { recursive: true }).pipe(
			Effect.andThen(fs.writeFile(join(options.outMetaDir, relative), bytes)),
			// A read-only or full disk is still an OG failure as far as issues.json is concerned.
			Effect.mapError((cause) => new OgGenerateError({ packageName, cause })),
		);
		return { path: relative, type: facts.mimeType, width: facts.width, height: facts.height };
	});
};
