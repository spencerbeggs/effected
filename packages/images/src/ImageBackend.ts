/**
 * The storage port behind the image cache, its directory backend, its no-store backend and the adapter for any
 * structurally matching service.
 *
 * @packageDocumentation
 */

import * as Sha256Hex from "@effected/crypto/Sha256Hex";
import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import type { ImageFormat } from "./ImageFormat.js";
import { EXTENSIONS, MIME_TYPES } from "./internal/formats.js";

/**
 * Bytes and media type a backend holds for one key.
 *
 * @public
 */
export interface StoredImage {
	readonly value: Uint8Array;
	readonly contentType: string;
}

/**
 * What {@link ImageBackend.Shape.set} writes.
 *
 * @public
 */
export interface SetParams {
	readonly key: string;
	readonly value: Uint8Array;
	readonly contentType?: string;
	readonly tags?: ReadonlyArray<string>;
}

/**
 * The port an image cache stores through.
 *
 * @remarks
 * Failures are {@link ImageBackendError}. `@effected/store`'s `SqlCache` is adapted through
 * `ImageBackend.layerFromService`, which {@link ImageBackend.Source} describes structurally.
 *
 * @public
 */
export interface Shape {
	readonly get: (key: string) => Effect.Effect<Option.Option<StoredImage>, ImageBackendError>;
	readonly set: (params: SetParams) => Effect.Effect<void, ImageBackendError>;
}

/**
 * Any service whose shape can stand behind the image cache.
 *
 * @remarks
 * `@effected/store`'s `SqlCache.Shape` satisfies it: its `get` yields a wider `SqlCache.Entry`, and its `set` accepts these
 * params plus a `ttl`. Failures may be of any type; `ImageBackend.layerFromService` wraps them.
 *
 * @public
 */
export interface Source {
	readonly get: (key: string) => Effect.Effect<Option.Option<StoredImage>, unknown>;
	readonly set: (params: SetParams) => Effect.Effect<void, unknown>;
}

/**
 * An image backend read or write failed.
 *
 * @remarks
 * `reason` says why, so a caller branches on a literal rather than reading
 * the message: `backend` is a failure of the store underneath (the file
 * system for `layerDirectory`, the adapted service for `layerFromService`), and
 * `unsupported-content-type` is a `set` whose content type the directory
 * backend has no file extension for. `backend` names the source rather than
 * claiming file IO, because `layerFromService` wraps any source failure — a store
 * `SqlCache` error included — under it.
 *
 * `reason` is required: a hand-written backend states which case it hit.
 *
 * @public
 */
export class ImageBackendError extends Schema.TaggedError<ImageBackendError>()("ImageBackendError", {
	/** The backend operation that failed. */
	operation: Schema.Literals(["get", "set"]),
	/** Why it failed: the store underneath, or a content type the backend cannot store. */
	reason: Schema.Literals(["backend", "unsupported-content-type"]),
	/** The key involved. */
	key: Schema.String,
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		const summary = `Image backend ${this.operation} failed for key "${this.key}" (${this.reason})`;
		const detail = CauseMessage.fromUnknown(this.cause);
		return detail === undefined ? summary : `${summary}: ${detail}`;
	}
}

/** `[extension, media type]` pairs, in the fixed order `get` probes them, from the package's one extension table. */
const FILES = Object.entries(EXTENSIONS).map(([format, ext]) => [ext, MIME_TYPES[format as ImageFormat]] as const);
/** Media type to extension. Read only through `Object.hasOwn`: a content type is caller input. */
const EXTENSION_BY_TYPE: Readonly<Record<string, string>> = Object.fromEntries(FILES.map(([ext, type]) => [type, ext]));

const decodeDigest = Schema.decodeUnknownOption(Sha256Hex.Sha256Hex);

/** The key as the lower-case digest a file is named by, or a defect when it is not a SHA-256 hex digest. */
const digestOf = (key: string): Effect.Effect<Sha256Hex.Sha256Hex> =>
	Option.match(decodeDigest(key), {
		onNone: () => Effect.die(new TypeError(`image backend key ${JSON.stringify(key)} is not a 64-char hex digest`)),
		onSome: Effect.succeed,
	});

/**
 * The storage port behind `ImageCache`.
 *
 * @public
 */
export class ImageBackend extends Context.Service<ImageBackend, Shape>()("@effected/images/ImageBackend") {}

/**
 * The backend that stores nothing: `get` always misses and `set` discards the bytes.
 *
 * @remarks
 * "The cache is off" as a layer, so a program keeps one `ImageCache.getOrGenerate` code path whether caching is
 * enabled or not: provide this when it is off and `layerDirectory` (or `layerFromService`) when it is on. Every call runs
 * the generator and returns `hit: false`; the generated bytes are still read and checked against `accept`. It needs
 * nothing in `R`, never fails, and is a plain value, so it builds once however often it is provided.
 *
 * @public
 */
export const layerNoop: Layer.Layer<ImageBackend> = Layer.succeed(ImageBackend)({
	get: () => Effect.succeedNone,
	set: () => Effect.void,
});

/**
 * A backend over one directory: `<directory>/<key>.<ext>`.
 *
 * @remarks
 * Writes go to a temp file in the same directory and are renamed into place, so a failed or interrupted write
 * never leaves a file that reads as a hit. Tags are accepted and ignored — a directory has no tag index. Keys must
 * be SHA-256 hex digests, 64 hex digits (as `ImageCacheKey` produces), decoded through `@effected/crypto`'s
 * `Sha256Hex.Sha256Hex`: an upper- or mixed-case key is lowered, so it names the same file as its lower-case spelling, and
 * anything else is a defect, so a key can never name a path outside the directory. No expiry or eviction.
 *
 * Each call mints a fresh layer; bind the result to a `const` or the backend builds twice.
 *
 * @public
 */
export function layerDirectory(options: {
	readonly directory: string;
}): Layer.Layer<ImageBackend, never, FileSystem.FileSystem | Path.Path> {
	return Layer.effect(
		ImageBackend,
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const fileFor = (key: string, ext: string) => path.join(options.directory, `${key}.${ext}`);

			const get = Effect.fn("effected.images.ImageBackendDirectory.get")(function* (key: string) {
				const digest = yield* digestOf(key);
				for (const [ext, contentType] of FILES) {
					const bytes = yield* fs.readFile(fileFor(digest, ext)).pipe(
						Effect.map(Option.some),
						Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
						Effect.mapError((cause) => new ImageBackendError({ operation: "get", reason: "backend", key, cause })),
					);
					if (Option.isSome(bytes)) return Option.some<StoredImage>({ value: bytes.value, contentType });
				}
				return Option.none<StoredImage>();
			}, SpanSeal.seal);

			const set = Effect.fn("effected.images.ImageBackendDirectory.set")(function* (params: SetParams) {
				const digest = yield* digestOf(params.key);
				const ext =
					params.contentType !== undefined && Object.hasOwn(EXTENSION_BY_TYPE, params.contentType)
						? EXTENSION_BY_TYPE[params.contentType]
						: undefined;
				if (ext === undefined) {
					return yield* new ImageBackendError({
						operation: "set",
						reason: "unsupported-content-type",
						key: params.key,
						cause: new Error(`unsupported content type ${JSON.stringify(params.contentType ?? null)}`),
					});
				}
				const target = fileFor(digest, ext);
				const suffix = yield* Random.nextIntBetween(0, 0x7fffffff);
				const temp = path.join(options.directory, `.${digest}.${suffix.toString(36)}.tmp`);
				// Stale other-format files are removed BEFORE the rename. Removing them after would let two concurrent
				// writers of different formats each delete the other's freshly renamed file, leaving no hit at all.
				// Removing first can at worst leave two complete files, and get's fixed extension order picks one.
				const write = Effect.gen(function* () {
					yield* fs.makeDirectory(options.directory, { recursive: true });
					yield* fs.writeFile(temp, params.value);
					for (const [other] of FILES) {
						if (other !== ext) yield* fs.remove(fileFor(digest, other), { force: true });
					}
					yield* fs.rename(temp, target);
				});
				yield* write.pipe(
					Effect.onError(() => fs.remove(temp, { force: true }).pipe(Effect.ignore)),
					Effect.mapError(
						(cause) => new ImageBackendError({ operation: "set", reason: "backend", key: params.key, cause }),
					),
				);
			}, SpanSeal.seal);

			return { get, set };
		}),
	);
}

/**
 * Adapt any structurally matching service, `@effected/store`'s `SqlCache` being the intended one, as the backend.
 *
 * @remarks
 * `ImageBackend.layerFromService(SqlCache.SqlCache)` gives the image cache store's TTL, eviction and tag invalidation. Every source
 * failure is wrapped as {@link ImageBackendError} with the original as `cause`.
 *
 * Each call mints a fresh layer; bind the result to a `const` or the backend builds twice.
 *
 * @public
 */
export function layerFromService<I>(key: Context.Key<I, Source>): Layer.Layer<ImageBackend, never, I> {
	return Layer.effect(
		ImageBackend,
		Effect.map(key, (source) => ({
			get: (k: string) =>
				source.get(k).pipe(
					Effect.map(Option.map((entry) => ({ value: entry.value, contentType: entry.contentType }))),
					Effect.mapError((cause) => new ImageBackendError({ operation: "get", reason: "backend", key: k, cause })),
					SpanSeal.seal,
					Effect.withSpan("effected.images.ImageBackendSource.get"),
				),
			set: (params: SetParams) =>
				source.set(params).pipe(
					Effect.mapError(
						(cause) => new ImageBackendError({ operation: "set", reason: "backend", key: params.key, cause }),
					),
					SpanSeal.seal,
					Effect.withSpan("effected.images.ImageBackendSource.set"),
				),
		})),
	);
}
