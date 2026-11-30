import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import { Gitmodules } from "../src/Gitmodules.js";

// Gitmodules.resolveUrl over git's own relative_url rules (remote.c). The real-git
// parity table, `git submodule init` over the same kinds of pairs, is
// integration/GitmodulesResolveUrl.int.test.ts.

const resolve = (base: string, url: string) => Gitmodules.resolveUrl(base, url);

describe("Gitmodules.resolveUrl", () => {
	it("returns a URL that is not ./ or ../ relative unchanged, as submodule init does", () => {
		for (const url of ["https://h/x.git", "git@h:x.git", "/srv/x.git", "x.git", "~/x", ".hidden/x", "..x"]) {
			assert.deepStrictEqual(resolve("https://h/o/r", url), Option.some(url), url);
		}
	});

	it("joins a relative URL to each base form, one segment per ../", () => {
		const cases: ReadonlyArray<readonly [string, string, string]> = [
			["https://h/o/r.git", "../s.git", "https://h/o/s.git"],
			["https://h/o/r.git", "../../s.git", "https://h/s.git"],
			["https://h/o/r.git", "./s", "https://h/o/r.git/s"],
			["https://h/o/r.git/", "../s", "https://h/o/s"],
			["https://h", "./s", "https://h/s"],
			["file:///srv/r", "../../s", "file:///s"],
			["git@h:o/r.git", "../s.git", "git@h:o/s.git"],
			["git@h:o/r.git", "../../s.git", "git@h:s.git"],
			["h:r", "../s", "h:s"],
			["h:/srv/r", "../../s", "h:/s"],
			["/srv/w/r", "../s", "/srv/w/s"],
			["/srv/r", "../../s", "/s"],
			["up/r", "../s", "up/s"],
			["up/r", "../../s", "s"],
			["./up/r", "../s", "up/s"],
			["../up/r", "../s", "../up/s"],
			["../up/r", "../../s", "../s"],
			["https://h/o/r", "../s/", "https://h/o/s"],
			["https://h/o/r", "./../s", "https://h/o/s"],
			// Only the leading run of ./ and ../ is consumed, as git does: the rest is appended verbatim.
			["https://h/o/r", "../a/../s", "https://h/o/a/../s"],
			["https://h/o/r", "../", "https://h/o/"],
			["h:r", "../", "h:"],
		];
		for (const [base, url, expected] of cases) {
			assert.deepStrictEqual(resolve(base, url), Option.some(expected), `${base} + ${url}`);
		}
	});

	it("is none where git dies or writes a URL the ../ steps do not mean", () => {
		const cases: ReadonlyArray<readonly [string, string]> = [
			// git: https://s (the host chopped away)
			["https://h/r", "../../s"],
			["https://h", "../s"],
			["file:///srv/r", "../../../s"],
			// git: h:s from a rooted scp path, and .:s past an scp host
			["h:/srv/r", "../../../s"],
			["h:r", "../../s"],
			["h:", "../s"],
			// git writes the relative path s, past the root
			["/srv/r", "../../../s"],
			// git dies: cannot strip one component
			["up/r", "../../../s"],
			["../up/r", "../../../s"],
			// git: ../x, a ../ removing a ../
			["../../r", "../../s"],
			// an empty segment from a doubled slash
			["/srv//r", "../../s"],
			["", "../s"],
			// git writes https://h/o/r/..\x: a leading ..\ or .\ is relative to init but not consumed on POSIX
			["https://h/o/r", "..\\x"],
			["https://h/o/r", ".\\x"],
		];
		for (const [base, url] of cases) assert.deepStrictEqual(resolve(base, url), Option.none(), `${base} + ${url}`);
		// Control: the same bases resolve one step fewer.
		assert.deepStrictEqual(resolve("https://h/r", "../s"), Option.some("https://h/s"));
		assert.deepStrictEqual(resolve("h:r", "../s"), Option.some("h:s"));
	});
});
