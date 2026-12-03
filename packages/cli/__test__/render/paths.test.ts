import { assert, describe, it } from "@effect/vitest";
import { onDisk, shown } from "../../src/render/paths.js";

describe("shown", () => {
	it("a path under the directory is relative to it", () => {
		assert.strictEqual(shown("/repo/pkg", "/repo/pkg/schemas/a.json"), "schemas/a.json");
	});

	it("a path beside or above the directory climbs to it", () => {
		assert.strictEqual(
			shown("/repo/packages/bundler", "/repo/schemas/1.0/config.json"),
			"../../schemas/1.0/config.json",
		);
		assert.strictEqual(shown("/repo/pkg", "/repo/pkg-two/a.json"), "../pkg-two/a.json");
	});

	it("the directory itself is a dot", () => {
		assert.strictEqual(shown("/repo/pkg", "/repo/pkg"), ".");
	});

	it("a path more than three directories away stays absolute", () => {
		assert.strictEqual(shown("/a/b/c/d/e", "/x/y.json"), "/x/y.json");
	});

	it("a relative path, a URL and a path on another drive are left as they are", () => {
		assert.strictEqual(shown("/repo", "schemas/a.json"), "schemas/a.json");
		assert.strictEqual(shown("/repo", "https://example.com/a.json"), "https://example.com/a.json");
		assert.strictEqual(shown("C:\\repo", "D:\\other\\a.json"), "D:\\other\\a.json");
	});

	it("a Windows path under the directory is relative to it", () => {
		assert.strictEqual(shown("C:\\repo\\pkg", "C:\\repo\\pkg\\schemas\\a.json"), "schemas/a.json");
	});
});

describe("onDisk", () => {
	it("an absolute path is itself, and a relative one is under the directory", () => {
		assert.strictEqual(onDisk("/repo", "/else/a.json"), "/else/a.json");
		assert.strictEqual(onDisk("/repo", "schemas/a.json"), "/repo/schemas/a.json");
		assert.strictEqual(onDisk("C:\\repo", "D:\\a.json"), "D:\\a.json");
	});
});
