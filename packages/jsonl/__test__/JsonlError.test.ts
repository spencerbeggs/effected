import { assert, describe, it } from "@effect/vitest";
import { Option, Result, Schema } from "effect";
import * as JsonlError from "../src/JsonlError.js";
import type * as LineSlice from "../src/LineSlice.js";

/**
 * Every error's `message` getter is exercised.
 *
 * Not a coverage exercise. A `message` getter is the one piece of an error that
 * runs at the moment something has already gone wrong — usually inside a
 * reporter — so a throw there converts a legible failure into an unreadable
 * one. This branch paid for that shape once already, when a test-runner SDK
 * crashed recording an error and made a failing test impossible to read.
 */

const slice: LineSlice.LineSlice = { offset: 12, end: 20, length: 7, text: '{"a":1}', terminated: true };

/** A real `SchemaError`, obtained the way the package obtains one. */
const schemaError = (() => {
	const decoded = Schema.decodeUnknownResult(Schema.Struct({ n: Schema.Number }))({ n: "no" });
	assert.isTrue(Result.isFailure(decoded));
	return (decoded as Extract<typeof decoded, { readonly _tag: "Failure" }>).failure;
})();

describe("error messages render", () => {
	it("MalformedLineError", () => {
		const message = new JsonlError.MalformedLineError({ line: slice }).message;
		assert.include(message, "12");
		assert.include(message, "malformed line", "a terminated line is a hole in the history");
	});

	it("MalformedLineError distinguishes an UNTERMINATED tail", () => {
		// The two cases have different recoveries — a torn tail heals when the
		// writer finishes its line, a terminated malformed line never does — so the
		// rendering has to tell them apart, and the branch that does needs a
		// fixture that reaches it.
		// Unterminated, so `end` is exactly `offset + length`.
		const torn: LineSlice.LineSlice = { offset: 12, end: 15, length: 3, text: '{"a', terminated: false };
		const message = new JsonlError.MalformedLineError({ line: torn }).message;
		assert.include(message, "unterminated final line");
		assert.include(message, "12");
	});

	it("UnknownEventError", () => {
		const message = new JsonlError.UnknownEventError({ line: slice, event: "ghost", known: ["a"] }).message;
		assert.include(message, "ghost");
		assert.include(message, "at byte offset 12");
	});

	it("UnknownEventError with no line (the encode path) invents no offset", () => {
		const error = new JsonlError.UnknownEventError({ event: "ghost", known: ["a"] });
		assert.notProperty(error, "line");
		assert.strictEqual(error.message, 'unknown JSONL event "ghost"');
	});

	it("InvalidDataError", () => {
		const error = new JsonlError.InvalidDataError({ line: slice, event: Option.some("noted"), error: schemaError });
		assert.include(error.message, "noted");
	});

	it("InvalidDataError locates its line by byte offset", () => {
		const error = new JsonlError.InvalidDataError({ line: slice, event: Option.some("noted"), error: schemaError });
		assert.include(error.message, "at byte offset 12");
	});

	it("InvalidDataError with no line (the encode path) invents no offset", () => {
		const error = new JsonlError.InvalidDataError({ event: Option.some("noted"), error: schemaError });
		assert.notProperty(error, "line");
		assert.notInclude(error.message, "byte offset");
		assert.isTrue(error.message.startsWith('invalid JSONL payload for event "noted": '), error.message);
	});

	it("InvalidDataError with no event names the envelope", () => {
		const error = new JsonlError.InvalidDataError({ line: slice, event: Option.none(), error: schemaError });
		assert.include(error.message, "envelope");
	});

	it("UnserializableDataError", () => {
		const error = new JsonlError.UnserializableDataError({ event: "noted", cause: new TypeError("boom") });
		assert.include(error.message, "noted");
		assert.include(error.message, "boom", "an Error cause contributes its own message");
	});

	it("UnserializableDataError reads a cross-realm-like plain { message } cause, which instanceof Error would miss", () => {
		const error = new JsonlError.UnserializableDataError({ event: "noted", cause: { message: "foreign" } });
		assert.include(error.message, "foreign");
	});

	it("UnserializableDataError falls back to the generic detail when the cause's message is empty", () => {
		const error = new JsonlError.UnserializableDataError({ event: "noted", cause: new TypeError("") });
		assert.include(error.message, "value is not JSON-serializable");
	});

	it("UnserializableDataError accepts a non-Error cause and keeps it as-is", () => {
		// `cause` is a `Schema.Defect()`: anything `JSON.stringify` could throw.
		const cause = { thrown: "not an Error" };
		const error = new JsonlError.UnserializableDataError({ event: "noted", cause });
		assert.strictEqual(error.cause, cause, "carried structurally, not stringified");
		assert.include(error.message, "value is not JSON-serializable");
	});

	it("TerminalViolationError", () => {
		assert.include(new JsonlError.TerminalViolationError({ event: "noted", terminal: "ended" }).message, "ended");
	});

	it("JournalClosedError", () => {
		assert.include(new JsonlError.JournalClosedError({ event: "noted" }).message, "closed");
	});

	it("JournalNotFoundError", () => {
		assert.include(new JsonlError.JournalNotFoundError({ path: "/tmp/j.jsonl" }).message, "/tmp/j.jsonl");
	});

	it("JournalResyncError", () => {
		const error = new JsonlError.JournalResyncError({
			path: "/tmp/j.jsonl",
			reason: "truncated",
			expected: 90,
			actual: 10,
		});
		assert.include(error.message, "truncated");
	});
});

describe("UnserializableDataError renders a CIRCULAR cause safely", () => {
	const circular = (): unknown => {
		const node: Record<string, unknown> = { name: "loop" };
		node.self = node;
		return node;
	};

	it("returns without throwing", () => {
		// The cause here is, by construction, the very value that could not be
		// serialized. Rendering it is the plausible "better diagnostics" change,
		// and it would reintroduce a throw inside an error's own accessor — at the
		// exact moment a reporter is trying to print the failure.
		const error = new JsonlError.UnserializableDataError({ event: "noted", cause: circular() });
		let threw: unknown;
		let rendered = "";
		try {
			rendered = error.message;
		} catch (caught) {
			threw = caught;
		}
		assert.isUndefined(threw, `message must not throw, but threw: ${String(threw)}`);
		assert.isString(rendered);
	});

	it("does NOT include the cause", () => {
		const error = new JsonlError.UnserializableDataError({ event: "noted", cause: circular() });
		assert.notInclude(error.message, "loop", "the cyclic cause is not rendered into the message");
		assert.include(error.message, "noted", "but the event tag still is");
	});
});
