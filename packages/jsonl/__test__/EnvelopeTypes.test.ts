import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import type { DateTime, Result, Schema as SchemaNs } from "effect";
import { Schema } from "effect";
import * as Envelope from "../src/Envelope.js";
import * as Journal from "../src/Journal.js";
import type * as JsonlError from "../src/JsonlError.js";
import * as JsonlEvent from "../src/JsonlEvent.js";
import type * as LineSlice from "../src/LineSlice.js";

/**
 * The assertions in this file are COMPILE-TIME. `types:check` is what runs
 * them; the single runtime test at the bottom exists so the file registers as
 * a test and its failure mode is visible in the suite rather than only in the
 * build. A `@ts-expect-error` that stops erroring FAILS the typecheck, so each
 * one is a live assertion, not a comment.
 */

// ── the registry under test ─────────────────────────────────────────────────

const MailReceived = JsonlEvent.make("mail-received", {
	data: Schema.Struct({ round: Schema.Number, from: Schema.String }),
});
const Unlinked = JsonlEvent.make("unlinked", { data: Schema.Void, terminal: true });
const Relinked = JsonlEvent.make("relinked", { data: Schema.Struct({ reason: Schema.String }), reopen: true });
const registry = [MailReceived, Unlinked, Relinked] as const;
type Registry = typeof registry;

// ── the DataSchema bound: a service-requiring payload must fail AT make ─────

interface SomeService {
	readonly _: unique symbol;
}
/** A payload schema that needs a service to decode — the thing the bound forbids. */
declare const NeedsAService: SchemaNs.Codec<number, string, SomeService, never>;

/** Never called; it exists so the `@ts-expect-error` below is type-checked. */
const boundIsLoadBearing = (): void => {
	// @ts-expect-error — a payload schema requiring services must be rejected at
	// REGISTRATION. If this line ever stops erroring, the DataSchema bound has
	// silently stopped binding and the sync core's no-runtime guarantee is gone.
	JsonlEvent.make("needs-a-service", { data: NeedsAService });
};

// ── the derived union ───────────────────────────────────────────────────────

assertSame<
	Envelope.Union<Registry>,
	| Envelope.Envelope<"mail-received", { readonly round: number; readonly from: string }>
	| Envelope.Envelope<"unlinked", void>
	| Envelope.Envelope<"relinked", { readonly reason: string }>
>();

assertSame<JsonlEvent.Tag<Registry>, "mail-received" | "unlinked" | "relinked">();
assertSame<JsonlEvent.Data<Registry, "mail-received">, { readonly round: number; readonly from: string }>();
assertSame<JsonlEvent.Data<Registry, "unlinked">, void>();

// terminal / reopen survive onto the definitions as literals
assertSame<JsonlEvent.WithTag<Registry, "unlinked">["terminal"], true>();
assertSame<JsonlEvent.WithTag<Registry, "unlinked">["reopen"], false>();
assertSame<JsonlEvent.WithTag<Registry, "relinked">["reopen"], true>();
assertSame<JsonlEvent.WithTag<Registry, "mail-received">["terminal"], false>();

// ── an envelope keeps its line's position, never the line ───────────────────

assertSame<Envelope.Union<Registry>["position"], LineSlice.LinePosition>();

declare const anEnvelope: Envelope.Union<Registry>;

/** Never called; it exists so the `@ts-expect-error`s below are type-checked. */
const envelopeCarriesNoLine = (): void => {
	// @ts-expect-error — envelopes no longer carry the source `LineSlice`.
	void anEnvelope.line;
	// @ts-expect-error — nor the raw line text.
	void anEnvelope.text;
};

// ── the decode error channel is exactly DecodeError ─────────────────────────

type DecodeFailure =
	ReturnType<typeof Envelope.decodeResult<Registry>> extends Result.Result<infer _A, infer E> ? E : never;
assertSame<DecodeFailure, JsonlError.DecodeError>();
assertSame<
	JsonlError.DecodeError,
	JsonlError.MalformedLineError | JsonlError.InvalidDataError | JsonlError.UnknownEventError
>();

assertSame<
	Envelope.WithTag<Registry, "mail-received">,
	Envelope.Envelope<"mail-received", { readonly round: number; readonly from: string }>
>();

// ── encodeResult is typed per tag ───────────────────────────────────────────

declare const at: DateTime.Utc;

const encodeIsTyped = (): void => {
	// @ts-expect-error — the payload must match the schema registered for the tag.
	Envelope.encodeResult(registry, { event: "mail-received", data: { round: "seven", from: "x" }, at });

	// @ts-expect-error — the tag must be one the registry defines.
	Envelope.encodeResult(registry, { event: "not-in-registry", data: undefined, at });

	// @ts-expect-error — a payload belonging to a DIFFERENT tag is rejected.
	Envelope.encodeResult(registry, { event: "relinked", data: { round: 1, from: "x" }, at });
};

describe("Envelope type-level contract", () => {
	it("is enforced by types:check, not by this assertion", () => {
		// The real assertions above are compile-time. This body only proves the
		// module loaded; if the type contract broke, `types:check` goes red and the
		// build gate fails before this ever runs.
		assert.isFunction(boundIsLoadBearing);
		assert.isFunction(encodeIsTyped);
		assert.isFunction(assertSame);
		assert.isFunction(envelopeCarriesNoLine);
	});
});

// ── P4: typed narrowing on the read surfaces ────────────────────────────────
//
// Runtime filtering and type narrowing are different properties: a surface can
// filter correctly while typing its stream as the full union, and every runtime
// test would still pass. These assertions are the only thing that catches that.

declare const readJournal: Journal.Shape<Registry>;

/**
 * Never called — it exists so the assertions inside are type-checked without
 * evaluating `readJournal`, which is a `declare const` and does not exist at
 * runtime. Written at top level, these expressions threw on import.
 */
const readSurfacesAreNarrowed = (): void => {
	const narrowedQuery = readJournal.query({ events: ["mail-received"] });
	assertSame<
		import("effect").Stream.Success<typeof narrowedQuery>,
		Envelope.Envelope<"mail-received", { readonly round: number; readonly from: string }>
	>();

	const narrowedChanges = readJournal.changes({ events: ["unlinked"] });
	assertSame<import("effect").Stream.Success<typeof narrowedChanges>, Envelope.Envelope<"unlinked", void>>();

	const twoTags = readJournal.changes({ events: ["mail-received", "relinked"] });
	assertSame<
		import("effect").Stream.Success<typeof twoTags>,
		| Envelope.Envelope<"mail-received", { readonly round: number; readonly from: string }>
		| Envelope.Envelope<"relinked", { readonly reason: string }>
	>();

	// Omitting the slice — or omitting `events` — yields the FULL union.
	const unsliced = readJournal.query();
	assertSame<import("effect").Stream.Success<typeof unsliced>, Envelope.Union<Registry>>();
	const scopedOnly = readJournal.changes({ scopes: ["mailbox-a"] });
	assertSame<import("effect").Stream.Success<typeof scopedOnly>, Envelope.Union<Registry>>();

	// A projection over a slice sees only that slice's variants.
	const projected = readJournal.projection(0, (total, envelope) => total + envelope.data.round, {
		events: ["mail-received"],
	});
	assertSame<import("effect").Stream.Success<typeof projected>, number>();
};
void readSurfacesAreNarrowed;

// ── the layer's error channel is honest ─────────────────────────────────────
//
// A runtime test cannot catch this one: an EACCES surfaces as a typed Fail
// whatever the declared channel says, so a layer typed `never` fails at
// runtime in exactly the same shape while no caller can name the error. The
// assertion has to be a type.

class TypedJournal extends Journal.Service<TypedJournal>()("test/TypedJournal", {
	events: registry,
	config: { path: "/never/read.jsonl" },
}) {}

type LayerError = typeof TypedJournal.layer extends import("effect").Layer.Layer<infer _Self, infer E, infer _R>
	? E
	: never;

declare const platformError: import("effect").PlatformError.PlatformError;

const layerErrorIsHonest = (): void => {
	// Assignable INTO the channel, which `never` is not: narrowing the layer's
	// error back to `never` makes this line an error, and construction failures
	// become defects nobody can catch.
	const carried: LayerError = platformError;
	void carried;
};
void layerErrorIsHonest;
