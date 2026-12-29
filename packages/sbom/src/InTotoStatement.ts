// in-toto Statement v1: the value that gets signed.
//
// This module reaches nothing but `effect` and `@effected/crypto`'s `Sha256Hex`
// schema — no `@sigstore/*`, no filesystem, no clock. That is deliberate: a
// statement, a subject and a digest are exactly what a VERIFIER needs, and a
// verifier must be able to depend on the shapes without loading Fulcio's
// transport. It is also what lets a caller build, inspect and
// serialize a statement in a test with no layers at all.

import * as Sha256Hex from "@effected/crypto/Sha256Hex";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

/**
 * The in-toto Statement v1 type URI, stamped onto every statement this package
 * emits.
 *
 * @see {@link https://github.com/in-toto/attestation/blob/main/spec/v1/statement.md | in-toto Statement v1}
 *
 * @public
 */
export const IN_TOTO_STATEMENT_V1 = "https://in-toto.io/Statement/v1" as const;

/**
 * The CycloneDX BOM predicate type, for attesting an SBOM.
 *
 * @public
 */
export const CYCLONEDX_BOM_PREDICATE = "https://cyclonedx.org/bom" as const;

/**
 * The URI naming what a statement asserts about its subjects.
 *
 * @remarks
 * Deliberately an open string rather than a union: the predicate vocabulary is
 * extensible by design, and a closed union here would refuse a valid statement
 * for a predicate type this package has never heard of.
 * {@link (SlsaProvenance:class).predicateType} and {@link CYCLONEDX_BOM_PREDICATE}
 * are the two the kit produces.
 *
 * @public
 */
export type PredicateType = string;

/**
 * Raised when a string is not a SHA-256 digest.
 *
 * @public
 */
export class InvalidSha256DigestError extends Schema.TaggedError<InvalidSha256DigestError>()(
	"InvalidSha256DigestError",
	{
		/** The offending input, preserved verbatim. */
		input: Schema.String,
	},
) {
	override get message(): string {
		return `Invalid SHA-256 digest "${this.input}": expected 64 hexadecimal characters`;
	}
}

/** The `sha256:` prefix a caller may have carried in from a digest reference. */
const SHA256_PREFIX_RE = /^sha256:/i;

const decodeHex = Schema.decodeUnknownResult(Sha256Hex.Sha256Hex);

/**
 * Statics attached to the {@link (Sha256Digest:variable)} schema.
 *
 * @public
 */
export interface Sha256DigestStatics {
	/** Whether the value is, or normalizes to, a SHA-256 digest. */
	readonly isValid: (value: string) => boolean;
	/**
	 * Validate and normalize synchronously: an optional `sha256:` prefix is
	 * stripped and hex in any case is lowered. The sync primitive
	 * {@link Sha256DigestStatics.parse} is defined in terms of.
	 */
	readonly parseResult: (value: string) => Result.Result<Sha256Digest, InvalidSha256DigestError>;
	/** {@link Sha256DigestStatics.parseResult} in the `Effect` channel. */
	readonly parse: (value: string) => Effect.Effect<Sha256Digest, InvalidSha256DigestError>;
}

const parseResult = (value: string): Result.Result<Sha256Digest, InvalidSha256DigestError> =>
	Result.mapError(decodeHex(value.replace(SHA256_PREFIX_RE, "")), () =>
		InvalidSha256DigestError.make({ input: value }),
	);

/**
 * A SHA-256 digest as 64 lowercase hexadecimal characters, without an
 * algorithm prefix.
 *
 * @remarks
 * The schema is `@effected/crypto`'s `Sha256Hex.Sha256Hex`: decoding accepts the 64
 * digits in any case and lowers them, and encoding writes lower case, so a
 * digest from a checksum file that prints upper case decodes to the same value
 * the kit computes. The schema itself takes no `sha256:` prefix; the statics
 * strip one, then decode the same way. A value is interchangeable with a
 * `Sha256Hex.Sha256Hex` from `@effected/crypto`.
 *
 * @public
 */
export const Sha256Digest: Schema.decodeTo<Schema.brand<Schema.String, "Sha256Hex">, Schema.String> &
	Sha256DigestStatics = Object.assign(
	// A copy, so the statics never land on crypto's exported schema.
	Sha256Hex.Sha256Hex.annotate({}),
	{
		isValid: (value: string): boolean => Result.isSuccess(parseResult(value)),
		parseResult,
		parse: Effect.fn("effected.sbom.Sha256Digest.parse")(
			(value: string) => Effect.fromResult(parseResult(value)),
			SpanSeal.seal,
		),
	} satisfies Sha256DigestStatics,
);

/**
 * A SHA-256 digest as 64 lowercase hexadecimal characters: `@effected/crypto`'s
 * `Sha256Hex.Sha256Hex`.
 *
 * @public
 */
export type Sha256Digest = Sha256Hex.Sha256Hex;

/**
 * A content-addressed artifact an attestation is about.
 *
 * @remarks
 * `name` is conventionally a package URL (`pkg:npm/%40scope/name@1.0.0`), but
 * the specification requires only that it be unique within the statement.
 * `digest` is an open algorithm → hex map because in-toto permits several; this
 * package writes `sha256`.
 *
 * @public
 */
export class InTotoSubject extends Schema.Class<InTotoSubject>("InTotoSubject")({
	/** How the subject is identified — a purl for an npm package. */
	name: Schema.String,
	/** Algorithm to hex digest. */
	digest: Schema.Record(Schema.String, Schema.String),
}) {
	/**
	 * A subject identified by a SHA-256 digest.
	 *
	 * @remarks
	 * **Total** — the digest is already validated, which is what
	 * {@link Sha256DigestStatics.parseResult} is for.
	 */
	static forSha256(name: string, digest: Sha256Digest): InTotoSubject {
		return InTotoSubject.make({ name, digest: { sha256: digest } });
	}
}

/**
 * Input to {@link (InTotoStatement:class).of}.
 *
 * @privateRemarks
 * The two predicate members are spelled out here and again on
 * {@link InTotoSubjectInput} rather than shared through a base interface: an
 * internal type named on a `@public` signature is a forgotten export, and a
 * named alias is still a named symbol. Structural duplication is the only form
 * the API gate accepts.
 *
 * @public
 */
export interface InTotoStatementInput {
	/** The artifacts the statement is about. */
	readonly subject: ReadonlyArray<InTotoSubject>;
	/** What the statement asserts. */
	readonly predicateType: PredicateType;
	/** The assertion's body — a `SlsaProvenance`, a BOM, or a caller's own shape. */
	readonly predicate: unknown;
}

/**
 * Input to {@link (InTotoStatement:class).forSubject}.
 *
 * @remarks
 * A record rather than positional arguments on purpose: `name` and
 * `predicateType` are both strings, and a positional constructor invites a
 * statement that silently attests the wrong thing.
 *
 * @public
 */
export interface InTotoSubjectInput {
	/** How the single subject is identified. */
	readonly name: string;
	/** Its SHA-256 digest. */
	readonly digest: Sha256Digest;
	/** What the statement asserts. */
	readonly predicateType: PredicateType;
	/** The assertion's body — a `SlsaProvenance`, a BOM, or a caller's own shape. */
	readonly predicate: unknown;
}

/**
 * An in-toto Statement v1.
 *
 * @remarks
 * `predicate` is `unknown` by design — SLSA provenance, a CycloneDX BOM and a
 * caller's own predicate all travel here, and the statement layer has no reason
 * to introspect any of them.
 *
 * @example
 * ```ts
 * import { InTotoStatement, Sha256Digest, SlsaProvenance } from "@effected/sbom";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const digest = yield* Sha256Digest.parse("ab".repeat(32));
 *   return InTotoStatement.forSubject({
 *     name: "pkg:npm/%40scope/pkg@1.0.0",
 *     digest,
 *     predicateType: SlsaProvenance.predicateType,
 *     predicate: {}, // a SlsaProvenance, a BOM, or any predicate body
 *   });
 * });
 * ```
 *
 * @public
 */
export class InTotoStatement extends Schema.Class<InTotoStatement>("InTotoStatement")({
	/** Always the in-toto Statement v1 URI. */
	_type: Schema.Literal(IN_TOTO_STATEMENT_V1),
	/** The artifacts attested. */
	subject: Schema.Array(InTotoSubject),
	/** What is being asserted about them. */
	predicateType: Schema.String,
	/** The assertion body. */
	predicate: Schema.Unknown,
}) {
	/** A statement over any number of subjects. **Total.** */
	static of(input: InTotoStatementInput): InTotoStatement {
		return InTotoStatement.make({
			_type: IN_TOTO_STATEMENT_V1,
			subject: input.subject,
			predicateType: input.predicateType,
			predicate: input.predicate,
		});
	}

	/** A statement over a single artifact — the common case. **Total.** */
	static forSubject(input: InTotoSubjectInput): InTotoStatement {
		return InTotoStatement.of({
			subject: [InTotoSubject.forSha256(input.name, input.digest)],
			predicateType: input.predicateType,
			predicate: input.predicate,
		});
	}

	/**
	 * The statement as JSON — the bytes a DSSE envelope carries as its payload.
	 *
	 * @remarks
	 * Compact and in a fixed key order by default, so the same statement
	 * serializes to the same bytes on every run. Pass `space` for a form meant to
	 * be read by a person.
	 */
	toJson(options?: { readonly space?: number | undefined }): string {
		return JSON.stringify(
			{
				_type: this._type,
				subject: this.subject.map((subject) => ({ name: subject.name, digest: subject.digest })),
				predicateType: this.predicateType,
				predicate: this.predicate,
			},
			null,
			options?.space ?? 0,
		);
	}
}
