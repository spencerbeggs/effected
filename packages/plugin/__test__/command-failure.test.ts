import { assert, describe, it } from "@effect/vitest";
import { DEFAULT_STREAM_LIMIT, commandFailure } from "./utils/command-failure.js";

describe("commandFailure", () => {
	it("reports the command, its exit code, its stderr and its stdout", () => {
		const message = commandFailure("pnpm install", {
			exitCode: 1,
			stdout: "Progress: resolved 12\n ERR_PNPM_TARBALL_EXTRACT  Failed to unpack\n",
			stderr: "tar: PAX extended header is not UTF-8\n",
		});
		assert.strictEqual(
			message,
			[
				"pnpm install exited 1",
				"stderr:",
				"tar: PAX extended header is not UTF-8",
				"stdout:",
				"Progress: resolved 12",
				" ERR_PNPM_TARBALL_EXTRACT  Failed to unpack",
			].join("\n"),
		);
	});

	it("says a stream was empty rather than leaving a blank", () => {
		assert.strictEqual(
			commandFailure("npm install", { exitCode: 127, stdout: "", stderr: "\n" }),
			"npm install exited 127\nstderr: (empty)\nstdout: (empty)",
		);
	});

	it("keeps the end of a long stream, where the error is, and says how much it cut", () => {
		const stderr = `${"x".repeat(50)}\nnpm error code E404`;
		const message = commandFailure("npm install", { exitCode: 1, stdout: "", stderr }, 19);
		assert.strictEqual(
			message,
			`npm install exited 1\nstderr (last 19 of ${stderr.length} characters):\nnpm error code E404\nstdout: (empty)`,
		);
	});

	it("bounds the whole message whatever the streams hold", () => {
		const huge = "line of install output\n".repeat(200_000);
		const message = commandFailure("pnpm install", { exitCode: 1, stdout: huge, stderr: huge });
		assert.isBelow(message.length, 2 * DEFAULT_STREAM_LIMIT + 200);
		assert.include(message, "pnpm install exited 1");
		assert.include(message, `stderr (last ${DEFAULT_STREAM_LIMIT} of ${huge.trimEnd().length} characters):`);
	});

	it("keeps a stream that is exactly at the limit whole", () => {
		const message = commandFailure("tar", { exitCode: 2, stdout: "", stderr: "abcde" }, 5);
		assert.strictEqual(message, "tar exited 2\nstderr:\nabcde\nstdout: (empty)");
	});
});
