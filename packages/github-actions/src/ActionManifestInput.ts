// The input declaration, apart from the manifest reader: `Checkout.inputs()` builds these, and a module-level
// `Schema.Class` is a call a bundler cannot drop, so the class must not share a module with the YAML engine
// `ActionManifest` reads `action.yml` through.
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

/** Any value a YAML scalar resolves to. */
type YamlScalarValue = string | number | bigint | boolean | null;

/**
 * A resolved YAML scalar as text: `null` (a bare `key:`, `~`) is `""`, a
 * non-finite number takes YAML's own spelling, and anything else is
 * `String(value)`.
 */
const scalarText = (value: YamlScalarValue): string => {
	if (value === null) return "";
	if (typeof value === "number" && !Number.isFinite(value)) {
		return Number.isNaN(value) ? ".nan" : value > 0 ? ".inf" : "-.inf";
	}
	return String(value);
};

/**
 * A YAML scalar read as the text the runner publishes.
 *
 * @remarks
 * YAML types an unquoted `default: false` as a boolean, `default: 3` as a
 * number and a bare `default:` as null, but the runner hands every value to
 * the action as text. Accepting every scalar and stringifying keeps a
 * manifest author's quoting choice from changing what a test believes the
 * runner sends, and keeps a manifest that published actions really carry
 * from failing to decode.
 *
 * A bare value or `~` reads as `""`, which is what the runner publishes for
 * it. `.inf`, `-.inf` and `.nan` read as those spellings. Any other number is
 * stringified by JavaScript (`String(value)`), so one whose YAML spelling is
 * not its canonical form (`1.0`, `0x10`, `.Inf`) reads as `"1"`, `"16"` or
 * `".inf"` here — quote such a value in `action.yml` to pin its exact text.
 *
 * @internal
 */
export const ScalarText = Schema.Union([Schema.String, Schema.Number, Schema.BigInt, Schema.Boolean, Schema.Null]).pipe(
	Schema.decodeTo(
		Schema.String,
		SchemaTransformation.transform<string, YamlScalarValue>({
			decode: scalarText,
			encode: (text: string) => text,
		}),
	),
);

/**
 * A YAML boolean, or the strings `"true"` and `"false"`, which published
 * manifests quote as often as not.
 */
const LenientBoolean = Schema.Union([Schema.Boolean, Schema.Literals(["true", "false"])]).pipe(
	Schema.decodeTo(
		Schema.Boolean,
		SchemaTransformation.transform<boolean, boolean | "true" | "false">({
			decode: (value) => value === true || value === "true",
			encode: (value) => value,
		}),
	),
);

/**
 * One input an `action.yml` declares under `inputs:`.
 *
 * @remarks
 * `default` is the text the runner publishes when a workflow omits the input;
 * when the manifest declares none, the runner publishes `""` instead — see
 * {@link ActionManifest.runnerInputs}. A `default` written as a workflow
 * expression (`${{ github.token }}`) is evaluated by the runner, so here it is
 * the unevaluated text: supply the evaluated value explicitly in a test.
 *
 * `required` is documentation only — the runner does not enforce it — and
 * `description` is optional here because the runner does not require it
 * either, even though the metadata reference lists it.
 *
 * @public
 */
export class ActionManifestInput extends Schema.Class<ActionManifestInput>("ActionManifestInput")({
	/** What the input is for. */
	description: Schema.optionalKey(Schema.String),
	/**
	 * Whether the manifest marks the input required (not enforced by the
	 * runner); the quoted strings `"true"` and `"false"` decode as booleans.
	 */
	required: Schema.optionalKey(LenientBoolean),
	/**
	 * The text published when a workflow omits the input, stringified from any
	 * YAML scalar; a bare `default:` reads as `""`.
	 */
	default: Schema.optionalKey(ScalarText),
	/** Set when the input is deprecated; the runner warns with this text when a workflow supplies it. */
	deprecationMessage: Schema.optionalKey(Schema.String),
}) {}
