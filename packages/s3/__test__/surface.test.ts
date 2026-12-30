import { assert, describe, it } from "@effect/vitest";
import * as Index from "../src/index.js";
import * as S3Client from "../src/S3Client.js";
import * as S3ListPage from "../src/S3ListPage.js";
import * as S3Object from "../src/S3Object.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("S3Client exports the service, make, layer, its two enumerations and the eight errors", () => {
		assert.deepStrictEqual(keys(S3Client), [
			"InvalidRequestReason",
			"Operation",
			"S3Client",
			"S3ConditionalConflictError",
			"S3InvalidRequestError",
			"S3MalformedResponseError",
			"S3NotFoundError",
			"S3NotModifiedError",
			"S3PreconditionFailedError",
			"S3RequestFailedError",
			"S3TransportError",
			"layer",
			"make",
		]);
	});

	it("S3ListPage and S3Object export their classes", () => {
		assert.deepStrictEqual(keys(S3ListPage), ["S3ListPage", "S3ObjectSummary"]);
		assert.deepStrictEqual(keys(S3Object), ["S3Object", "S3ObjectHead", "S3PutResult"]);
	});

	it("the index lists the three modules", () => {
		assert.deepStrictEqual(keys(Index), ["S3Client", "S3ListPage", "S3Object"]);
		assert.strictEqual(Index.S3Client, S3Client);
		assert.strictEqual(Index.S3ListPage, S3ListPage);
		assert.strictEqual(Index.S3Object, S3Object);
	});

	it("keeps the service key and every class identifier", () => {
		assert.strictEqual(S3Client.S3Client.key, "@effected/s3/S3Client");
		assert.strictEqual(S3ListPage.S3ListPage.identifier, "S3ListPage");
		assert.strictEqual(S3ListPage.S3ObjectSummary.identifier, "S3ObjectSummary");
		assert.strictEqual(S3Object.S3Object.identifier, "S3Object");
		assert.strictEqual(S3Object.S3ObjectHead.identifier, "S3ObjectHead");
		assert.strictEqual(S3Object.S3PutResult.identifier, "S3PutResult");
	});

	it("names every error's identifier and tag after its class", () => {
		const put = { operation: "put", bucket: "b", key: "k" } as const;
		const errors = [
			[S3Client.S3NotFoundError, new S3Client.S3NotFoundError(put), "S3NotFoundError"],
			[S3Client.S3NotModifiedError, new S3Client.S3NotModifiedError(put), "S3NotModifiedError"],
			[S3Client.S3PreconditionFailedError, new S3Client.S3PreconditionFailedError(put), "S3PreconditionFailedError"],
			[S3Client.S3ConditionalConflictError, new S3Client.S3ConditionalConflictError(put), "S3ConditionalConflictError"],
			[
				S3Client.S3RequestFailedError,
				new S3Client.S3RequestFailedError({ ...put, status: 500 }),
				"S3RequestFailedError",
			],
			[
				S3Client.S3MalformedResponseError,
				new S3Client.S3MalformedResponseError({ ...put, status: 200, expected: "e", received: "r" }),
				"S3MalformedResponseError",
			],
			[S3Client.S3TransportError, new S3Client.S3TransportError({ ...put, cause: "c" }), "S3TransportError"],
			[
				S3Client.S3InvalidRequestError,
				new S3Client.S3InvalidRequestError({ ...put, reason: "empty-key", field: "key" }),
				"S3InvalidRequestError",
			],
		] as const;
		for (const [errorClass, error, name] of errors) {
			assert.strictEqual(errorClass.identifier, name);
			assert.strictEqual(error._tag, name);
		}
	});
});
