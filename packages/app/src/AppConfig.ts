import type {
	ConfigCodec,
	ConfigCodecError,
	ConfigEvents,
	ConfigEventsShape,
	ConfigFileShape,
	ConfigValidationError,
	MergeStrategy as MergeStrategyShape,
} from "@effected/config-file";
import { ConfigFile, ConfigResolver, MergeStrategy } from "@effected/config-file";
import type { Xdg } from "@effected/xdg";
import { AppDirs, XdgConfig } from "@effected/xdg";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type * as Path from "effect/Path";
import type * as Schema from "effect/Schema";
import type * as SchemaAST from "effect/SchemaAST";
import { badFilename } from "./internal/filename.js";

/**
 * Options for {@link AppConfig.layer}.
 *
 * @remarks
 * `RR` is the requirements of any caller-supplied `resolvers`; it defaults to
 * `never`, so a chain of built-in resolvers — whose requirements are already in
 * this layer's `R` — never has to be named.
 *
 * `CE` is the codec's error channel, inferred from `codec`. It defaults to
 * `ConfigCodecError`, so a built-in codec never has to name it; a decorated
 * codec (`EncryptedCodec`, `ConfigMigration.make`) widens it, and the widened
 * union is forwarded to `ConfigFile.layer` and so into the service's own
 * method error types.
 *
 * @public
 */
export interface AppConfigOptions<A, I, RR = never, CE = ConfigCodecError> {
	/**
	 * The config file's name within the app's config directory.
	 *
	 * @remarks
	 * No default — a config filename is the consumer's decision. A single path
	 * component: an empty name, or one containing a separator, **dies** at
	 * layer construction.
	 */
	readonly filename: string;
	/** The schema every discovered document is decoded through. */
	readonly schema: Schema.Codec<A, I>;
	/**
	 * How file content becomes an unknown document, and back.
	 *
	 * @remarks
	 * Required — never inferred, never defaulted. Defaulting it, or inferring
	 * one from `filename`'s extension, would hard-code a *format* choice into a
	 * composition layer, which is not this package's decision to make. The
	 * named import (`JsonCodec`, `TomlCodec`, …) is also what keeps the other
	 * engines out of the consumer's bundle.
	 *
	 * Any `ConfigCodec<CE>`, decorated ones included: an `EncryptedCodec` or a
	 * `ConfigMigration.make` codec goes straight in, and the `tag`'s
	 * `ConfigFile.Service` key must name the same `CE` as its third type
	 * argument — `ConfigCodec.ErrorOf<typeof codec>` reads it back.
	 */
	readonly codec: ConfigCodec<CE>;
	/** How several discovered sources become one value. Default `MergeStrategy.firstMatch`. */
	readonly strategy?: MergeStrategyShape<A>;
	/**
	 * Where `save` and `update` write. Default `"default"`: always
	 * `XdgConfig.savePath(filename)`, the app's own config file.
	 *
	 * @remarks
	 * The preset pins `"default"` whatever the strategy, overriding
	 * config-file's strategy-dependent default, because where an app saves
	 * its config is part of the preset's contract. Pass `"source"` to write
	 * back to the highest-priority file the chain found instead (a
	 * `--config` file, a project file), falling back to the XDG path.
	 */
	readonly saveTarget?: "default" | "source";
	/** An optional caller-supplied check run after schema decoding. */
	readonly validate?: (value: A) => Effect.Effect<A, ConfigValidationError>;
	/**
	 * Parse options threaded into every schema decode, chiefly
	 * `onExcessProperty`.
	 *
	 * @remarks
	 * Defaults to core's `"ignore"`, so a config file's unknown keys are dropped
	 * silently — which means a typo'd section cannot be reported, and a field
	 * this schema deliberately removed cannot be flagged in a user's older file.
	 * `{ onExcessProperty: "error" }` turns both into a `ConfigValidationError`
	 * naming the offending path.
	 *
	 * `validate` cannot do this: it runs on the decoded value, after the excess
	 * keys are gone. Keys covered by a `Schema.StructWithRest` rest are not
	 * excess, so a deliberate pass-through section still works under `"error"`.
	 *
	 * Pair it with `errors: "all"`. Core defaults to `"first"`, which for a
	 * *loader* means a file with three typos surfaces one per run — fix,
	 * re-run, discover the next. The extra work only happens on a document
	 * that is already failing.
	 */
	readonly parseOptions?: SchemaAST.ParseOptions;
	/** The opt-in event hook. Pass the `ConfigEvents` class itself. */
	readonly events?: Context.Key<ConfigEvents, ConfigEventsShape>;
	/**
	 * Resolvers composed **ahead** of the XDG chain, in priority order.
	 *
	 * @remarks
	 * The case this exists for is a CLI's `--config` flag: pass
	 * `ConfigResolver.explicitPath` for a file, or `ConfigResolver.staticDir` for
	 * a directory, and the flag wins — with the app's XDG search path, and the
	 * native probe, still behind it as the fallback. `ConfigResolver.upwardWalk`
	 * for a project-local file goes here too.
	 *
	 * Absent, the chain is `XdgConfig.resolver`, then `XdgConfig.nativeResolver`.
	 *
	 * A layer is built before a CLI parses anything, so getting the parsed flag
	 * here is the one wiring question this option raises. `effect/cli`
	 * answers it twice, and neither answer needs an `Effect.provide` inside the
	 * handler: `Command.provide` accepts a **function of the parsed input**, and
	 * for several subcommands sharing one flag, `GlobalFlag.setting` makes the
	 * parsed value a `Context.Service` so the layer can take it in `R` and attach
	 * once at the root. The README shows both.
	 *
	 * Two properties to be deliberate about:
	 *
	 * - **A resolver that finds nothing falls through.** `explicitPath` resolves
	 *   `Option.none()` for a path that does not exist — every `ConfigResolver`'s
	 *   error channel is `never` by contract — so a `--config` pointing at a
	 *   missing file silently loads the XDG config instead. If the flag must be
	 *   an error when it names nothing, check the path before building the layer;
	 *   discovery cannot make that distinction for you.
	 * - **The save path is unaffected.** `save` still writes to
	 *   `XdgConfig.savePath(filename)`, not to whatever a prepended resolver
	 *   discovered. Loading from `--config` and writing back to that same file is
	 *   `write(value, path)`, which takes the path explicitly.
	 */
	readonly resolvers?: ReadonlyArray<ConfigResolver<RR>>;
	/**
	 * Probe the OS-native config directory as a fallback. Defaults to `true`.
	 *
	 * @remarks
	 * The native probe sits **after** the XDG resolver, so an existing
	 * `~/.config/<app>` still beats the native directory; on Linux it resolves
	 * to nothing and never touches the filesystem. Pass `false` to drop it.
	 *
	 * Ignored when `xdg` is `false`: the native probe is the tail of the XDG
	 * fallback chain, not an independent tier.
	 */
	readonly native?: boolean;
	/**
	 * Probe the app's XDG config search path. Defaults to `true`.
	 *
	 * @remarks
	 * Pass `false` to build the chain from `resolvers` (and `resolversAfter`,
	 * and `systemEtc`) alone. The case it exists for is a CLI's
	 * `--config <path>` branch, where a search-path fallback defeats the flag's
	 * purpose: without it, a `--config` naming a file that fails to resolve
	 * silently loads the user's XDG config instead.
	 *
	 * It drops **both** XDG resolvers — `XdgConfig.resolver` and, since it is
	 * documented as sitting behind it, `XdgConfig.nativeResolver`. `native` has
	 * no effect while `xdg` is `false`.
	 *
	 * `defaultPath` is unaffected: `save` still writes to
	 * `XdgConfig.savePath(filename)`. Dropping the *discovery* tier is not a
	 * statement about where this app saves its config.
	 */
	readonly xdg?: boolean;
	/**
	 * Append the system tier — `<dir>/<namespace>/<filename>`, `/etc` by
	 * default — after the XDG chain. Defaults to absent (no system tier).
	 *
	 * @remarks
	 * `true` uses `/etc`; an object overrides the system config root, which is
	 * chiefly how a test points the tier at a writable directory. The app name
	 * is the ambient `AppDirs` namespace, never a parameter — the same rule the
	 * XDG resolvers follow, so the two cannot drift apart.
	 *
	 * It is appended **after** the XDG pair because a machine-wide default must
	 * lose to a user's own config, which is the whole convention. A chain that
	 * wants the system tier somewhere else passes
	 * `ConfigResolver.systemEtc` through `resolvers` or `resolversAfter`
	 * instead and leaves this absent.
	 */
	readonly systemEtc?: boolean | { readonly dir?: string };
	/**
	 * Resolvers composed **after** every built-in tier, in priority order —
	 * the lowest-priority end of the chain.
	 *
	 * @remarks
	 * The counterpart to `resolvers`, which prepends. Together the two make the
	 * whole chain caller-controlled without giving up what this preset does for
	 * free (the ambient namespace and `defaultPath`): the built-ins can be
	 * surrounded, and with `xdg: false` they can be removed entirely, at which
	 * point the chain is exactly `[...resolvers, ...resolversAfter]`.
	 *
	 * These come last, after the system tier, so a caller who needs a different
	 * order around `systemEtc` leaves that option absent and passes
	 * `ConfigResolver.systemEtc` here in the position it wants.
	 */
	readonly resolversAfter?: ReadonlyArray<ConfigResolver<RR>>;
}

/**
 * The xdg-flavored `ConfigFile` preset: discovery through the app's XDG
 * config search path, saves into the app's own config directory.
 *
 * @remarks
 * A free-standing export, deliberately separate from anything that reaches
 * the sqlite driver: `AppConfig` reaches `@effected/xdg` and
 * `@effected/config-file` only, so a consumer who wants XDG-placed config
 * files and no database imports it without pulling a SQLite driver into
 * their graph.
 *
 * @public
 */
export class AppConfig {
	private constructor() {}

	/**
	 * Build the xdg-flavored config layer for a `ConfigFile.Service` class.
	 *
	 * @remarks
	 * Wraps `ConfigFile.layer(tag, …)` with the resolver chain xdg documents, in
	 * xdg's documented order — `XdgConfig.resolver`, then `XdgConfig.nativeResolver`
	 * — and with `defaultPath: XdgConfig.savePath(filename)`, which fits
	 * config-file's infallible `defaultPath` slot without an `orDie` because xdg
	 * resolves at layer-construction time.
	 *
	 * The chain is caller-controlled at both ends: `options.resolvers` prepends,
	 * `options.resolversAfter` appends, `options.systemEtc` adds the `/etc`
	 * tier behind the XDG pair, and `options.xdg: false` removes the XDG pair
	 * altogether — at which point the chain is exactly the caller's own, and
	 * the preset contributes the ambient namespace and `defaultPath` alone.
	 *
	 * **The namespace is never a parameter.** It is read from the ambient
	 * `AppDirs` service at layer build time, so it is typed exactly once, in
	 * `App.layer` — the two-strings drift where an app passes `"myapp"` to
	 * `App.layer` and `"my-app"` to its config preset cannot happen.
	 *
	 * `tag` is a `ConfigFile.Service` key — its service type
	 * `ConfigFileShape<A, CE>` for the schema's `A` and the codec's error `CE`.
	 * A key whose shape adds members (`ConfigFileShape<A> & { … }`) is a compile
	 * error, reported as an argument "not assignable to parameter of type
	 * 'never'", because this layer could not supply them. The check cannot see
	 * through method-syntax parameter bivariance: a member redeclared as a
	 * method with a wider parameter still compiles.
	 *
	 * The codec's error is part of the checked shape. A decorated codec —
	 * `EncryptedCodec`, `ConfigMigration.make` — is accepted as-is, and the key
	 * must then name the widened union as `ConfigFile.Service`'s third type
	 * argument (`ConfigCodec.ErrorOf<typeof codec>` reads it off the value); a
	 * key declared over the default `ConfigCodecError` alone rejects it, since
	 * its methods would otherwise fail with an error their type never names.
	 * The union is forwarded to `ConfigFile.layer` unchanged, so `load`, `save`
	 * and the rest carry the decorator's failure on their own error channels.
	 *
	 * This is a layer-returning function: bind the result to a `const` and reuse
	 * that binding, or two provide sites mint two independent service instances.
	 *
	 * @example
	 * ```ts
	 * import { AppConfig } from "@effected/app";
	 * import { ConfigFile, JsonCodec } from "@effected/config-file";
	 * import { Schema } from "effect";
	 *
	 * class Settings extends Schema.Class<Settings>("Settings")({
	 * 	registry: Schema.String,
	 * }) {}
	 * class SettingsFile extends ConfigFile.Service<SettingsFile, Settings>()("myapp/Settings") {}
	 *
	 * // The namespace comes from the ambient `AppDirs`, provided by `App.layer`.
	 * const ConfigLive = AppConfig.layer(SettingsFile, {
	 * 	filename: "config.json",
	 * 	schema: Settings,
	 * 	codec: JsonCodec,
	 * });
	 * ```
	 *
	 * @example
	 * A decorated codec, with the key naming the codec's own error union:
	 * ```ts
	 * import { AppConfig } from "@effected/app";
	 * import type { ConfigCodec } from "@effected/config-file";
	 * import { ConfigFile, EncryptedCodec, EncryptedCodecKey, JsonCodec } from "@effected/config-file";
	 * import { Schema } from "effect";
	 *
	 * class Secrets extends Schema.Class<Secrets>("Secrets")({ token: Schema.String }) {}
	 *
	 * const SecretsCodec = EncryptedCodec(JsonCodec, EncryptedCodecKey.fromPassphrase("hunter2", new Uint8Array(16)));
	 *
	 * // ConfigCodecError | ConfigEncryptionError, read back from the codec.
	 * class SecretsFile extends ConfigFile.Service<SecretsFile, Secrets, ConfigCodec.ErrorOf<typeof SecretsCodec>>()(
	 * 	"myapp/Secrets",
	 * ) {}
	 *
	 * const SecretsLive = AppConfig.layer(SecretsFile, {
	 * 	filename: "secrets.enc",
	 * 	schema: Secrets,
	 * 	codec: SecretsCodec,
	 * });
	 * ```
	 */
	static readonly layer =
		// `tag` is pinned by three intersected parts, exactly as `ConfigFile.layer` pins its own. `Context.Key<Self, S>`
		// captures the key's real shape; `Context.Key<Self, ConfigFileShape<A, CE>>` keeps `A` (and `CE`) inferable
		// from the key, which a bare `MergeStrategy.firstMatch()` as `strategy` needs; the conditional only checks
		// (`NoInfer`), rejecting a shape wider than ConfigFileShape<A, CE> — and a key whose CE is narrower than the
		// codec's. It cannot see through method-syntax parameter bivariance: a member redeclared as a method with a
		// wider parameter still passes.
		<Self, A, I, RR = never, CE = ConfigCodecError, S extends ConfigFileShape<A, CE> = ConfigFileShape<A, CE>>(
			tag: Context.Key<Self, S> &
				Context.Key<Self, ConfigFileShape<A, CE>> &
				([ConfigFileShape<NoInfer<A>, NoInfer<CE>>] extends [S] ? unknown : never),
			options: AppConfigOptions<A, I, RR, CE>,
		): Layer.Layer<Self, never, FileSystem.FileSystem | Path.Path | AppDirs | Xdg | RR> =>
			Layer.unwrap(
				Effect.gen(function* () {
					const invalid = badFilename("AppConfig.layer", options.filename);
					if (invalid !== undefined) return yield* Effect.die(invalid);

					const appDirs = yield* AppDirs;
					// TS infers the resolvers' `RR` from the FIRST array element and will
					// not union in the rest, so the chain is annotated up front.
					const xdg = options.xdg !== false;
					const systemEtc = options.systemEtc ?? false;
					const systemEtcDir = typeof systemEtc === "object" ? systemEtc.dir : undefined;
					const resolvers: ReadonlyArray<ConfigResolver<AppDirs | Xdg | FileSystem.FileSystem | Path.Path | RR>> = [
						// Caller resolvers lead: a `--config` flag outranks the app's own
						// search path, which is the whole point of passing one.
						...(options.resolvers ?? []),
						// The XDG pair is one tier: `native` is the tail of the XDG fallback
						// chain, so `xdg: false` drops both rather than leaving an orphan.
						...(xdg ? [XdgConfig.resolver({ filename: options.filename })] : []),
						...(xdg && options.native !== false
							? [XdgConfig.nativeResolver({ namespace: appDirs.namespace, filename: options.filename })]
							: []),
						// A machine-wide default loses to the user's own config, so the
						// system tier sits behind the XDG pair.
						...(systemEtc === false
							? []
							: [
									ConfigResolver.systemEtc({
										app: appDirs.namespace,
										filename: options.filename,
										...(systemEtcDir !== undefined && { dir: systemEtcDir }),
									}),
								]),
						...(options.resolversAfter ?? []),
					];

					return ConfigFile.layer(tag, {
						schema: options.schema,
						codec: options.codec,
						strategy: options.strategy ?? MergeStrategy.firstMatch<A>(),
						resolvers,
						defaultPath: XdgConfig.savePath(options.filename),
						saveTarget: options.saveTarget ?? "default",
						// Conditional spreads: a present key holding `undefined` is not an
						// absent key.
						...(options.validate !== undefined && { validate: options.validate }),
						...(options.parseOptions !== undefined && { parseOptions: options.parseOptions }),
						...(options.events !== undefined && { events: options.events }),
					});
				}),
			);
}
