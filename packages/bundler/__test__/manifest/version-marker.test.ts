import { assert, describe, it } from "@effect/vitest";
import * as Range from "@effected/semver/Range";
import * as SemVer from "@effected/semver/SemVer";
import { Effect } from "effect";
import { markedVersion } from "../../src/manifest/version-marker.js";

describe("markedVersion", () => {
	it("adds the next version as build metadata, a prerelease on either side included", () => {
		assert.strictEqual(markedVersion("0.44.0", "0.45.0"), "0.44.0+next.0.45.0");
		assert.strictEqual(markedVersion("1.0.0-beta.1", "1.0.0-beta.2"), "1.0.0-beta.1+next.1.0.0-beta.2");
	});

	it("marks nothing with no bump, no version, no plan, or metadata already there", () => {
		assert.isUndefined(markedVersion("0.44.0", "0.44.0"));
		assert.isUndefined(markedVersion(undefined, "0.45.0"));
		assert.isUndefined(markedVersion("0.44.0", undefined));
		assert.isUndefined(markedVersion("0.44.0+build.1", "0.45.0"));
		assert.isUndefined(markedVersion("0.44.0", "0.45.0+build.1"));
	});

	it.effect("answers a version every range over the plain one still admits, where the next version is refused", () =>
		Effect.gen(function* () {
			const plain = yield* SemVer.parse("0.44.0");
			const marked = yield* SemVer.parse(markedVersion("0.44.0", "0.45.0") ?? "");
			const next = yield* SemVer.parse("0.45.0");
			assert.isFalse(marked.gt(plain));
			assert.isTrue(marked.gte(plain));
			for (const text of ["^0.44.0", "~0.44.0", "0.44.0", "^0.43.0 || ^0.44.0"]) {
				const range = yield* Range.parse(text);
				assert.isTrue(range.test(marked), text);
				assert.isFalse(range.test(next), text);
			}
		}),
	);
});
