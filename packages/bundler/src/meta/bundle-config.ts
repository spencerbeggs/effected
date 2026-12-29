import type * as BundleManifest from "@effected/manifest/BundleManifest";
import type { BundleConfig } from "../config/BuildConfig.js";

/**
 * What an Open Graph image generator receives: the merged identity of the
 * package being built, after the config, leaf and project tiers resolved.
 *
 * @public
 */
export interface OgImageInfo {
	/** Display name — the merged `name`, falling back to the npm name. */
	readonly name: string;
	/** The npm package name. */
	readonly packageName: string;
	/** The emitted version (the optimistic next version when enabled). */
	readonly version: string;
	readonly tagline?: string | undefined;
	readonly description?: string | undefined;
	/** The inherited project tier, when the workspace root declares one. */
	readonly project?: { readonly name?: string | undefined; readonly tagline?: string | undefined } | undefined;
}

/**
 * An `openGraph.generate` renderer. A renderer whose output is fully determined by its input can
 * carry its own `cacheSalt`, naming everything else that shapes the bytes (its version, its
 * options); that turns on the cross-build cache without any config. `ogImage.satori()` does.
 *
 * @public
 */
export interface OgImageGenerator {
	(info: OgImageInfo): Promise<Uint8Array>;
	readonly cacheSalt?: string | undefined;
}

/**
 * The `meta.bundle` block: the CONFIG tier of the emitted `bundle.json`,
 * ranked over the package's `bundle.json` (leaf) and the workspace root's
 * (project).
 *
 * @public
 */
export interface BundleMetaOptions {
	readonly name?: string | undefined;
	readonly tagline?: string | undefined;
	readonly description?: string | undefined;
	readonly openGraph?:
		| {
				/** Static images, path (bundle-relative) or url. Listed after a generated image. */
				readonly images?: ReadonlyArray<BundleManifest.OpenGraphImage> | undefined;
				readonly themeColor?: string | undefined;
				/** Render an image at build time; the bytes are written to `meta/og/<unscoped>.<png|jpg|webp>` and listed first. */
				readonly generate?: OgImageGenerator | undefined;
				/**
				 * The cross-build image cache, keyed on the {@link OgImageInfo} plus this salt. A string
				 * caches under it: change it whenever the generator's output changes for the same input,
				 * since the cache cannot see code. `false` always regenerates. Omitted, the generator's own
				 * {@link OgImageGenerator.cacheSalt} is used when it has one, otherwise it always regenerates.
				 */
				readonly cacheSalt?: string | false | undefined;
		  }
		| undefined;
	/** Registries; `false` disables the default derived from `targets.json`. */
	readonly registries?: ReadonlyArray<BundleManifest.RegistryRef> | false | undefined;
}

/**
 * The options the meta pass takes, from the decoded `[package.bundle]` table. The table names a renderer, and the
 * caller passes the generator it resolved to; a table that asks for none needs none.
 */
export function bundleMetaOptionsOf(config: BundleConfig, generate?: OgImageGenerator): BundleMetaOptions {
	const { name, tagline, description, registries, openGraph } = config;
	return {
		...(name !== undefined ? { name } : {}),
		...(tagline !== undefined ? { tagline } : {}),
		...(description !== undefined ? { description } : {}),
		...(registries !== undefined
			? { registries: registries === false ? false : registries.map((r) => ({ ...r })) }
			: {}),
		...(openGraph !== undefined
			? {
					openGraph: {
						...(openGraph.images !== undefined ? { images: openGraph.images.map((image) => ({ ...image })) } : {}),
						...(openGraph.themeColor !== undefined ? { themeColor: openGraph.themeColor } : {}),
						...(openGraph.cacheSalt !== undefined ? { cacheSalt: openGraph.cacheSalt } : {}),
						...(generate !== undefined ? { generate } : {}),
					},
				}
			: {}),
	};
}
