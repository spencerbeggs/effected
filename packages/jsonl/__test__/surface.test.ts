import { assert, describe, it } from "@effect/vitest";
import * as Envelope from "../src/Envelope.js";
import * as Index from "../src/index.js";
import * as Journal from "../src/Journal.js";
import * as JournalWatcher from "../src/JournalWatcher.js";
import * as JsonlError from "../src/JsonlError.js";
import * as JsonlEvent from "../src/JsonlEvent.js";
import * as Line from "../src/Line.js";
import * as LineSlice from "../src/LineSlice.js";
import * as Node from "../src/node.js";
import * as Slice from "../src/Slice.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("each module exports its members", () => {
		assert.deepStrictEqual(keys(Envelope), ["decodeAllResult", "decodeResult", "encodeResult", "lastValid"]);
		assert.deepStrictEqual(keys(Journal), ["Service"]);
		assert.deepStrictEqual(keys(JournalWatcher), ["JournalWatcher"]);
		assert.deepStrictEqual(keys(JsonlEvent), ["make"]);
		assert.deepStrictEqual(keys(Line), ["byteLength", "parseResult", "split"]);
		assert.deepStrictEqual(keys(LineSlice), ["LineSlice"]);
		// `Slice` holds a type alone.
		assert.deepStrictEqual(keys(Slice), []);
		assert.deepStrictEqual(keys(JsonlError), [
			"InvalidDataError",
			"JournalClosedError",
			"JournalNotFoundError",
			"JournalResyncError",
			"MalformedLineError",
			"TerminalViolationError",
			"UnknownEventError",
			"UnserializableDataError",
		]);
	});

	it("the index lists the eight modules", () => {
		assert.deepStrictEqual(keys(Index), [
			"Envelope",
			"Journal",
			"JournalWatcher",
			"JsonlError",
			"JsonlEvent",
			"Line",
			"LineSlice",
			"Slice",
		]);
		assert.strictEqual(Index.Envelope, Envelope);
		assert.strictEqual(Index.Journal, Journal);
		assert.strictEqual(Index.JsonlError, JsonlError);
		assert.strictEqual(Index.JournalWatcher.JournalWatcher, JournalWatcher.JournalWatcher);
		assert.strictEqual(Index.JsonlError.JournalNotFoundError, JsonlError.JournalNotFoundError);
	});

	it("./node lists its two modules", () => {
		assert.deepStrictEqual(keys(Node), ["JournalFile", "NodeJournalWatcher"]);
		assert.deepStrictEqual(keys(Node.JournalFile), ["JournalCursor", "lastValidResult", "readFromResult"]);
		assert.deepStrictEqual(keys(Node.NodeJournalWatcher), ["layer"]);
	});

	it("keeps the service key", () => {
		assert.strictEqual(JournalWatcher.JournalWatcher.key, "@effected/jsonl/JournalWatcher");
	});

	it("names every error's identifier and tag after its class", () => {
		const names = keys(JsonlError);
		assert.lengthOf(names, 8);
		for (const name of names) {
			const ErrorClass = (JsonlError as unknown as Record<string, { readonly identifier: string; name: string }>)[name];
			assert.strictEqual(ErrorClass?.identifier, name);
			assert.strictEqual(ErrorClass?.name, name);
		}
		const tags = [
			new JsonlError.MalformedLineError({
				line: { offset: 0, end: 1, length: 1, text: "{", terminated: false },
			}),
			new JsonlError.UnknownEventError({ event: "e", known: [] }),
			new JsonlError.UnserializableDataError({ event: "e", cause: "c" }),
			new JsonlError.TerminalViolationError({ event: "e", terminal: "t" }),
			new JsonlError.JournalClosedError({ event: "e" }),
			new JsonlError.JournalNotFoundError({ path: "p" }),
			new JsonlError.JournalResyncError({ path: "p", reason: "truncated", expected: 1, actual: 0 }),
		].map((error) => error._tag);
		assert.deepStrictEqual(tags, [
			"MalformedLineError",
			"UnknownEventError",
			"UnserializableDataError",
			"TerminalViolationError",
			"JournalClosedError",
			"JournalNotFoundError",
			"JournalResyncError",
		]);
		// `InvalidDataError` needs a real `SchemaError`, so it is asserted from the envelope that raises it.
		const invalid = Envelope.decodeResult([], { offset: 0, end: 2, length: 2, text: "{}", terminated: false });
		assert.strictEqual(invalid._tag === "Failure" ? invalid.failure._tag : "", "InvalidDataError");
	});
});
