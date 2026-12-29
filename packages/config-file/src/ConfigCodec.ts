import type * as SourceDiagnostic from "@effected/source/SourceDiagnostic";
import type * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null;

const isIndex = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

/**
 * The first positioned diagnostic of a parse failure, read structurally from
 * `cause`: the first entry of a `diagnostics` array (`TomlParseError`,
 * `YamlParseError`, any codec whose error carries `SourceDiagnostic`s), else of
 * an `errors` array (`JsoncParseError`, whose details carry no `message`, so the
 * code stands in for it). An entry missing a string `code` or a non-negative
 * integer `offset`, `length`, `line` or `character` is no diagnostic.
 *
 * Read by shape, never by class, so this root module reaches no format engine.
 */
const firstDiagnostic = (cause: unknown): Option.Option<SourceDiagnostic.SourceDiagnostic> => {
	if (!isRecord(cause)) return Option.none();
	const list = Array.isArray(cause.diagnostics) ? cause.diagnostics : Array.isArray(cause.errors) ? cause.errors : [];
	const first: unknown = list[0];
	if (
		!isRecord(first) ||
		typeof first.code !== "string" ||
		!isIndex(first.offset) ||
		!isIndex(first.length) ||
		!isIndex(first.line) ||
		!isIndex(first.character)
	) {
		return Option.none();
	}
	return Option.some({
		code: first.code,
		message: typeof first.message === "string" ? first.message : first.code,
		offset: first.offset,
		length: first.length,
		line: first.line,
		character: first.character,
	});
};

/**
 * Indicates that a codec failed to parse or stringify configuration content.
 *
 * @remarks
 * The underlying failure is preserved structurally in `cause` — it is never
 * stringified. Route on the `"ConfigCodecError"` tag with `Effect.catchTag`.
 *
 * `path` names the offending file when the error came through `ConfigFile`,
 * which is what makes a failure during multi-candidate discovery reportable.
 *
 * `message` deliberately does NOT name the path — read `path` when you need it.
 * A wrapper that renders its own message almost always names the file too, so
 * a message carrying the path would compose into a rendering that prints the
 * same file twice. The doubling is the default outcome, not an unlucky one:
 * the field is the API, and the message is a bare summary.
 *
 * A parse failure that carries a position names it: the message is then
 * `<codec> parse failed: <code> at <line>:<character>`, the first
 * {@link ConfigCodecError.diagnostic}'s code and its position counted from 1,
 * as an editor shows it (`toml parse failed: ExpectedValue at 1:5`). It never
 * carries the diagnostic's own `message`, which can quote the input: under an
 * `EncryptedCodec` that input is the decrypted plaintext. Read the reason
 * from `diagnostic`. A failure with no position (the JSON codec, a
 * stringify) keeps the bare `<codec> <operation> failed`.
 *
 * @public
 */
export class ConfigCodecError extends Schema.TaggedError<ConfigCodecError>()("ConfigCodecError", {
	/** The codec that failed, e.g. `"json"`. */
	codec: Schema.String,
	/** Which direction failed. */
	operation: Schema.Literals(["parse", "stringify"]),
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
	/**
	 * The file the content came from, when a caller knew it.
	 *
	 * @remarks
	 * A codec sees a string, never a path, so it cannot fill this in itself.
	 * `ConfigFile`'s read/write pipeline does: every site that feeds a codec a
	 * path it resolved re-raises the error with `path` attached, so a discovery
	 * pass over several candidates still names the file that failed. Absent
	 * only when a codec was driven directly, outside that pipeline.
	 */
	path: Schema.optionalKey(Schema.String),
}) {
	/**
	 * The first positioned diagnostic of a parse failure, as a
	 * `SourceDiagnostic` from `@effected/source`, or `Option.none()` when the
	 * failure carries none.
	 *
	 * @remarks
	 * Read from `cause` by shape: the first entry of the `diagnostics` the TOML
	 * and YAML codecs' parse errors carry, or of the `errors` the JSONC codec's
	 * carries. A JSONC detail has no message of its own, so its `message` is its
	 * `code`, and its `line` and `character` count U+2028 and U+2029 as line
	 * breaks, as `@effected/jsonc` does. The JSON codec reports no position, and
	 * a stringify failure has no source text, so both answer `none`.
	 *
	 * `offset` and `length` are a `SourceRange` over the text the codec parsed.
	 * That is the file's text for the four built-in codecs; under an
	 * `EncryptedCodec` it is the decrypted plaintext, never the envelope on
	 * disk. Turn it into an LSP range with
	 * `LineIndex.make(text).spanOf(diagnostic)`, and compare
	 * `index.rangeOf(span)` with the diagnostic to learn whether a range at the
	 * end of the text or on a `\r\n` was clamped.
	 *
	 * @example
	 * ```ts
	 * import { TomlCodec } from "@effected/config-file/toml";
	 * import { LineIndex } from "@effected/source";
	 * import { Effect, Option } from "effect";
	 *
	 * const text = "a = \n";
	 * const program = TomlCodec.parse(text).pipe(
	 * 	Effect.catchTag("ConfigCodecError", (error) =>
	 * 		Effect.succeed(Option.map(error.diagnostic, (diagnostic) => LineIndex.make(text).spanOf(diagnostic))),
	 * 	),
	 * );
	 * ```
	 */
	get diagnostic(): Option.Option<SourceDiagnostic.SourceDiagnostic> {
		return this.operation === "parse" ? firstDiagnostic(this.cause) : Option.none();
	}

	override get message(): string {
		const summary = `${this.codec} ${this.operation} failed`;
		return Option.match(this.diagnostic, {
			onNone: () => summary,
			onSome: (d) => `${summary}: ${d.code} at ${d.line + 1}:${d.character + 1}`,
		});
	}
}

/**
 * A pluggable configuration file codec: how to turn file content into a value
 * and back.
 *
 * @remarks
 * `E` is the codec's error channel. It defaults to {@link ConfigCodecError};
 * decorator codecs such as `EncryptedCodec` and `ConfigMigration.make` widen it
 * rather than flattening their own failures into a string.
 *
 * The four built-in codecs are free-standing named exports, one per module,
 * and are deliberately never collected into a namespace object. `JsonCodec`
 * ships from the package root; `JsoncCodec`, `YamlCodec` and `TomlCodec` ship
 * from the `./jsonc`, `./yaml` and `./toml` subpaths, whose engines are
 * optional peers the root never reaches. Collecting them would make this module
 * a dispatch table: referencing it at all would reach every codec, and every
 * codec would reach its parsing engine, so importing the JSON codec alone would
 * drag the JSONC, YAML and TOML engines into the bundle.
 *
 * @public
 */
export interface ConfigCodec<E = ConfigCodecError> {
	/** The codec's name, e.g. `"json"`; recorded on {@link ConfigCodecError} and in events. */
	readonly name: string;
	/** Turn file content into an unknown document. */
	readonly parse: (raw: string) => Effect.Effect<unknown, E>;
	/** Turn a document back into file content. */
	readonly stringify: (value: unknown) => Effect.Effect<string, E>;
}

/**
 * Type-level helpers over the `ConfigCodec` interface.
 *
 * @public
 */
export declare namespace ConfigCodec {
	/**
	 * The error channel of a codec value, read back from its type.
	 *
	 * @remarks
	 * A decorated codec's error union is already on the value —
	 * `EncryptedCodec(...)` over `ConfigMigration.make(...)` is a
	 * `ConfigCodec<ConfigCodecError | ConfigEncryptionError | ConfigMigrationError>`
	 * — and a `ConfigFile.Service` key has to name the same union as its third
	 * type argument. Spelling it out by hand drifts the moment the codec
	 * changes; `ConfigCodec.ErrorOf<typeof codec>` cannot.
	 *
	 * Anything that is not a `ConfigCodec` resolves to `never`.
	 *
	 * @example
	 * ```ts
	 * import type { ConfigCodec } from "@effected/config-file";
	 * import { ConfigFile, ConfigMigration, EncryptedCodec, EncryptedCodecKey, JsonCodec } from "@effected/config-file";
	 *
	 * const codec = EncryptedCodec(
	 * 	ConfigMigration.make({ codec: JsonCodec, migrations: [] }),
	 * 	EncryptedCodecKey.fromPassphrase("hunter2", new Uint8Array(16)),
	 * );
	 *
	 * // Stays in sync with the codec: ConfigCodecError | ConfigMigrationError | ConfigEncryptionError.
	 * class Secrets extends ConfigFile.Service<Secrets, { port: number }, ConfigCodec.ErrorOf<typeof codec>>()(
	 * 	"app/Secrets",
	 * ) {}
	 * ```
	 */
	type ErrorOf<C> = C extends ConfigCodec<infer E> ? E : never;
}
