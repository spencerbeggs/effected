// GitCommandError.display and SigningFailedError.display: the line that is safe to show. The service's own errors are
// held to it structurally (every construction in src/Git.ts sets `displayDetail`), and an error built outside the
// service derives a line from its structured fields alone.

import { assert, describe, it } from "@effect/vitest";
import { GitCommandError, SigningFailedError } from "../src/Git.js";
import { gitSource } from "./shapeMembers.js";

/** The object literal each `GitCommandError` construction in `src/Git.ts` passes, by brace matching. */
const constructions = (): ReadonlyArray<string> => {
	const found: Array<string> = [];
	for (const match of gitSource.matchAll(/(?:new GitCommandError\(|GitCommandError\.make\()\{/g)) {
		const open = match.index + match[0].length - 1;
		let depth = 0;
		let at = open;
		do {
			const char = gitSource[at];
			if (char === "{") depth++;
			if (char === "}") depth--;
			at++;
		} while (depth > 0 && at < gitSource.length);
		found.push(gitSource.slice(open, at));
	}
	return found;
};

const SECRET_PATH = "/Users/someone/work/secret-repo";

describe("GitCommandError.display", () => {
	it("every GitCommandError the service builds sets displayDetail", () => {
		const literals = constructions();
		// A walk that finds nothing would pass: the service builds well over twenty.
		assert.isAbove(literals.length, 20);
		const missing = literals.filter((literal) => !/[\s{,]displayDetail[,:\s}]/.test(literal));
		assert.deepStrictEqual(missing, []);
	});

	it("is displayDetail when the error carries one", () => {
		const error = GitCommandError.make({
			kind: "failed",
			args: ["status"],
			cwd: SECRET_PATH,
			exitCode: 128,
			stderr: `fatal: ${SECRET_PATH}: bad`,
			displayDetail: "a sentence the service chose",
		});
		assert.strictEqual(error.display, "a sentence the service chose");
		assert.include(error.message, SECRET_PATH);
	});

	it("derives a line from the structured fields when no displayDetail is set, never echoing text or arguments", () => {
		const failed = GitCommandError.make({
			kind: "failed",
			args: ["-c", "core.editor=:", "fetch", `${SECRET_PATH}/remote.git`],
			cwd: SECRET_PATH,
			exitCode: 128,
			stderr: `fatal: '${SECRET_PATH}/remote.git' does not appear to be a git repository`,
			access: "not-found",
		});
		assert.strictEqual(failed.display, "git fetch failed (exit 128): the remote repository was not found");
		// A first argument that is no plain subcommand word is never echoed.
		const odd = GitCommandError.make({
			kind: "failed",
			args: [SECRET_PATH],
			cwd: SECRET_PATH,
			exitCode: 1,
			stderr: "",
		});
		assert.strictEqual(odd.display, "git failed (exit 1)");
		const spawn = GitCommandError.make({
			kind: "failed",
			args: ["status"],
			cwd: SECRET_PATH,
			stderr: "",
			detail: `spawn failed: PermissionDenied: ${SECRET_PATH}`,
		});
		assert.strictEqual(spawn.display, "git status could not be run, or its answer could not be used");
		const refused = GitCommandError.make({
			kind: "refused",
			args: [SECRET_PATH],
			cwd: SECRET_PATH,
			stderr: "",
			detail: `refused: ${SECRET_PATH}`,
		});
		assert.strictEqual(refused.display, "the call was refused before git ran");
		for (const reason of ["work-tree-moved", "repository-config", "repository-local-remote"] as const) {
			const error = GitCommandError.make({
				kind: "refused",
				reason,
				args: [],
				cwd: SECRET_PATH,
				stderr: "",
				detail: `x ${SECRET_PATH}`,
				keys: [`includeif.gitdir:${SECRET_PATH}.path`],
				workTree: SECRET_PATH,
			});
			assert.include(error.display, "untrusted mode refused");
			assert.notInclude(error.display, SECRET_PATH);
			// An untrusted-mode refusal's message is its display line alone: neither the detail nor a directory.
			assert.strictEqual(error.message, error.display);
			assert.strictEqual(error.messageWithOutput(), `${error.display}:\nx ${SECRET_PATH}`);
		}
	});

	it("a signing failure's display holds neither the program's text nor the directory", () => {
		const error = new SigningFailedError({ cwd: SECRET_PATH, stderr: `error: gpg failed in ${SECRET_PATH}` });
		assert.notInclude(error.display, SECRET_PATH);
		assert.include(error.display, "could not sign the commit");
		assert.include(error.message, SECRET_PATH);
	});
});
