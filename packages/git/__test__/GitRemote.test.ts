import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import { Gitmodules } from "../src/Gitmodules.js";
import type { GitRemoteForm } from "../src/GitRemote.js";
import { GitRemote, GitRemotePath, GitRemoteScp, GitRemoteTransport, GitRemoteUrl } from "../src/GitRemote.js";
import { HOSTILE_REMOTES } from "./hostileRemotes.js";

const parsed = (raw: string): GitRemoteForm => Option.getOrThrow(GitRemote.parse(raw));

describe("GitRemote.parse — forms and verbatim parts", () => {
	const cases: ReadonlyArray<readonly [string, GitRemoteForm]> = [
		["https://github.com/o/n.git", GitRemoteUrl.make({ scheme: "https", host: "github.com", path: "/o/n.git" })],
		[
			"ssh://git@github.com:22/o/n.git",
			GitRemoteUrl.make({ scheme: "ssh", user: "git", host: "github.com", port: "22", path: "/o/n.git" }),
		],
		[
			"git+ssh://git@github.com/o/n.git",
			GitRemoteUrl.make({ scheme: "git+ssh", user: "git", host: "github.com", path: "/o/n.git" }),
		],
		["HTTPS://GitHub.com/O/N/", GitRemoteUrl.make({ scheme: "HTTPS", host: "GitHub.com", path: "/O/N/" })],
		["file:///srv/r.git", GitRemoteUrl.make({ scheme: "file", host: "", path: "/srv/r.git" })],
		["https://host", GitRemoteUrl.make({ scheme: "https", host: "host", path: "" })],
		["https://", GitRemoteUrl.make({ scheme: "https", host: "", path: "" })],
		["https://h/o/n?x=1#f", GitRemoteUrl.make({ scheme: "https", host: "h", path: "/o/n?x=1#f" })],
		["https://h?tok=1", GitRemoteUrl.make({ scheme: "https", host: "h", path: "?tok=1" })],
		["ssh://[::1]:2222/o/n", GitRemoteUrl.make({ scheme: "ssh", host: "[::1]", port: "2222", path: "/o/n" })],
		["ssh://[::1]/o/n", GitRemoteUrl.make({ scheme: "ssh", host: "[::1]", path: "/o/n" })],
		// git's scheme grammar admits a leading digit, and git treats ANY `://` as a URL (probed).
		["1http://h/x", GitRemoteUrl.make({ scheme: "1http", host: "h", path: "/x" })],
		["host:path://x", GitRemoteUrl.make({ scheme: "host:path", host: "x", path: "" })],
		["git@github.com:o/n.git", GitRemoteScp.make({ user: "git", host: "github.com", path: "o/n.git" })],
		["github.com:o/n", GitRemoteScp.make({ host: "github.com", path: "o/n" })],
		["github:foo/bar", GitRemoteScp.make({ host: "github", path: "foo/bar" })],
		["git@[::1]:o/n", GitRemoteScp.make({ user: "git", host: "[::1]", path: "o/n" })],
		["[host:22]:o/n", GitRemoteScp.make({ host: "[host:22]", path: "o/n" })],
		// git 2.56, recorded through GIT_SSH_COMMAND: a plain strchr(':') picks
		// scp, and host_end's bracket rule only moves the separator search.
		["[a:b/c]:d", GitRemoteScp.make({ host: "[a:b/c]", path: "d" })],
		["[::1]/foo:bar", GitRemoteScp.make({ host: "[::1]/foo", path: "bar" })],
		["foo[:]/bar", GitRemoteScp.make({ host: "foo[", path: "]/bar" })],
		["git@host:[x]:y", GitRemoteScp.make({ user: "git", host: "host", path: "[x]:y" })],
		// git dies "no path specified" here; the parser falls back to the first `:`.
		["[a:b]", GitRemoteScp.make({ host: "[a", path: "b]" })],
		["u:s3cret@host:repo", GitRemoteScp.make({ host: "u", path: "s3cret@host:repo" })],
		["C:/x/y", GitRemoteScp.make({ host: "C", path: "/x/y" })],
		["C:\\x\\y", GitRemoteScp.make({ host: "C", path: "\\x\\y" })],
		["host:", GitRemoteScp.make({ host: "host", path: "" })],
		[":leading-colon", GitRemoteScp.make({ host: "", path: "leading-colon" })],
		["user@:x", GitRemoteScp.make({ user: "user", host: "", path: "x" })],
		["/srv/repo.git", GitRemotePath.make({ path: "/srv/repo.git" })],
		["../sibling.git", GitRemotePath.make({ path: "../sibling.git" })],
		["./a:b", GitRemotePath.make({ path: "./a:b" })],
		["owner/name", GitRemotePath.make({ path: "owner/name" })],
		["not-a-url", GitRemotePath.make({ path: "not-a-url" })],
		[
			"persistent::https://u:s3cret@host/r",
			GitRemoteTransport.make({
				transport: "persistent",
				address: GitRemoteUrl.make({ scheme: "https", user: "u", host: "host", path: "/r" }),
			}),
		],
		["1a::x", GitRemoteTransport.make({ transport: "1a", address: GitRemotePath.make({ path: "x" }) })],
		[
			"ext::ssh -i k host %S",
			GitRemoteTransport.make({ transport: "ext", address: GitRemotePath.make({ path: "ssh -i k host %S" }) }),
		],
		// The helper receives everything after the FIRST `::` (probed with a stub helper).
		["a::b::c", GitRemoteTransport.make({ transport: "a", address: GitRemoteScp.make({ host: "b", path: ":c" }) })],
		["host::path", GitRemoteTransport.make({ transport: "host", address: GitRemotePath.make({ path: "path" }) })],
		// Not transports: `_` is not a scheme character, and the run must start alphanumeric.
		["a_b::x", GitRemoteScp.make({ host: "a_b", path: ":x" })],
		["-a::x", GitRemoteScp.make({ host: "-a", path: ":x" })],
	];
	for (const [raw, expected] of cases) {
		it(`parses ${JSON.stringify(raw)}`, () => {
			assert.deepStrictEqual(parsed(raw), expected);
		});
	}

	it("is Option.none only for blank input", () => {
		for (const raw of ["", "   ", "\t\n"]) {
			assert.isTrue(Option.isNone(GitRemote.parse(raw)), JSON.stringify(raw));
		}
	});

	it("splits an scp user at the LAST @, as ssh does (a first-@ split would give user 'u', host 'a@b')", () => {
		assert.deepStrictEqual(parsed("u@a@b:o/n"), GitRemoteScp.make({ user: "u@a", host: "b", path: "o/n" }));
	});

	it("does not trim: surrounding whitespace stays in the parts", () => {
		assert.deepStrictEqual(parsed(" /srv/r "), GitRemotePath.make({ path: " /srv/r " }));
	});
});

describe("GitRemote — a URL password is never retained", () => {
	// Each password holds a character that ends an authority in some parser.
	const passwords = ["pa/ss", "p@ss", "p?ss", "p:ss", "p#ss", "a/b@c?d:e#f", "s3cret"];
	for (const password of passwords) {
		it(`drops ${JSON.stringify(password)} whole`, () => {
			for (const raw of [`https://u:${password}@host/r`, `persistent::https://u:${password}@host/r`]) {
				const remote = parsed(raw);
				const address = remote._tag === "GitRemoteTransport" ? remote.address : remote;
				assert.deepStrictEqual(address, GitRemoteUrl.make({ scheme: "https", user: "u", host: "host", path: "/r" }));
				assert.notInclude(JSON.stringify(remote), password, raw);
				assert.notInclude(GitRemote.format(remote), password, raw);
			}
		});
	}

	it("an empty user with a password keeps the empty user and drops the password", () => {
		assert.deepStrictEqual(
			parsed("https://:tok3n@host/r"),
			GitRemoteUrl.make({ scheme: "https", user: "", host: "host", path: "/r" }),
		);
	});
});

describe("GitRemote.format, redact and repositoryPath", () => {
	it("re-renders each form", () => {
		for (const raw of [
			"ssh://git@h:22/o/n.git",
			"git@h:o/n.git",
			"/srv/r",
			"https://h",
			"ssh://[::1]:1/x",
			"persistent::git@h:o/n",
		]) {
			assert.strictEqual(GitRemote.format(parsed(raw)), raw);
		}
	});

	it("redact masks the user and the query, keeping scheme, host, port and path", () => {
		const redacted = (raw: string): string => GitRemote.format(GitRemote.redact(parsed(raw)));
		assert.strictEqual(redacted("https://ghp_tok@github.com/o/n.git"), "https://<redacted>@github.com/o/n.git");
		assert.strictEqual(redacted("https://u:p@h:8443/o/n?token=abc#frag"), "https://<redacted>@h:8443/o/n?<redacted>");
		assert.strictEqual(redacted("https://h?tok=1"), "https://h?<redacted>");
		assert.strictEqual(redacted("git@github.com:o/n.git"), "<redacted>@github.com:o/n.git");
		assert.strictEqual(
			redacted("persistent::https://ghp_tok@host/r?x=1"),
			"persistent::https://<redacted>@host/r?<redacted>",
		);
		assert.strictEqual(redacted("https://github.com/o/n"), "https://github.com/o/n");
		// An invalid scheme is text before a late `://` and may hold anything.
		assert.strictEqual(redacted("u:pw@h://x"), "<redacted>://x");
		assert.strictEqual(redacted("1http://h/x"), "<redacted>://h/x");
		assert.strictEqual(redacted("git+ssh://h/x"), "git+ssh://h/x");
		// git reads `u:s3cret@host:repo` as path `s3cret@host:repo`: the scp
		// path is masked through its LAST `@` (over-masks by design), because
		// the secret may itself hold a `/` (`h:s3c/ret@x`).
		assert.strictEqual(redacted("u:s3cret@host:repo"), "u:<redacted>@host:repo");
		assert.strictEqual(redacted("h:s3c/ret@x"), "h:<redacted>@x");
		assert.strictEqual(redacted("git@h:o/n@v1"), "<redacted>@h:<redacted>@v1");
		assert.strictEqual(redacted("git@host:o/n@v1"), "<redacted>@host:<redacted>@v1");
		// An `@` in a URL path is read as userinfo, by design: the host is lost.
		assert.deepStrictEqual(
			parsed("https://h/pkg@1.0/r.git"),
			GitRemoteUrl.make({ scheme: "https", user: "h/pkg", host: "1.0", path: "/r.git" }),
		);
		assert.strictEqual(redacted("https://h/pkg@1.0/r.git"), "https://<redacted>@1.0/r.git");
		assert.strictEqual(redacted("git@h:o/n.git"), "<redacted>@h:o/n.git");
		assert.strictEqual(redacted("/srv/r?x"), "/srv/r?x");
	});

	it("repositoryPath strips a URL's leading /, then one trailing /, then one .git", () => {
		assert.strictEqual(GitRemote.repositoryPath(parsed("https://github.com/o/n.git")), "o/n");
		assert.strictEqual(GitRemote.repositoryPath(parsed("https://github.com/o/n.git/")), "o/n");
		assert.strictEqual(GitRemote.repositoryPath(parsed("git@github.com:o/n.git")), "o/n");
		assert.strictEqual(GitRemote.repositoryPath(parsed("/srv/r.git")), "/srv/r");
		assert.strictEqual(GitRemote.repositoryPath(parsed("https://h/O/N")), "O/N");
		assert.strictEqual(GitRemote.repositoryPath(parsed("persistent::https://h/o/n.git")), "o/n");
	});
});

// `GitRemote.hostile.test.ts` holds that each of these parses in time linear in its length.
describe("GitRemote hardening — hostile input stays total", () => {
	for (const [label, make] of HOSTILE_REMOTES) {
		it(`${label}: returns without throwing`, () => {
			const raw = make(200_000);
			const result = GitRemote.parse(raw);
			if (Option.isSome(result) && !raw.includes("://")) assert.strictEqual(GitRemote.format(result.value), raw);
		});
	}
});

describe("GitRemote — reproducing a persisted host/path key byte for byte (vitest-agent [persisted])", () => {
	// vitest-agent's canonicalizeGitUrl (sdk/src/utils/canonicalize-git-url.ts at
	// 1b61fcc6), copied as an ORACLE: the key it produced is stored on disk, so a
	// consumer moving onto GitRemote must reproduce it from the parts.
	const SCHEME_PREFIXES = ["git+ssh://", "git+https://", "ssh://", "https://", "http://"];
	const legacy = (raw: string): string | null => {
		const trimmed = raw.trim();
		if (trimmed.length === 0) return null;
		let value = trimmed;
		const prefix = SCHEME_PREFIXES.find((p) => value.startsWith(p));
		if (prefix !== undefined) {
			value = value.slice(prefix.length);
			const at = value.indexOf("@");
			const slash = value.indexOf("/");
			if (at !== -1 && (slash === -1 || at < slash)) value = value.slice(at + 1);
		} else {
			const ssh = value.match(/^(?:[\w.-]+@)?([\w.-]+):(.+)$/);
			if (ssh !== null) value = `${ssh[1]}/${ssh[2]}`;
		}
		if (value.endsWith(".git")) value = value.slice(0, -4);
		if (value.endsWith("/")) value = value.slice(0, -1);
		value = value.toLowerCase();
		if (value.length === 0 || !value.includes("/")) return null;
		const slash = value.indexOf("/");
		if (slash === 0 || slash === value.length - 1) return null;
		return value;
	};

	// The consumer-side composition: the parts, then the consumer's own steps 4-7.
	const FIVE = new Set(["git+ssh", "git+https", "ssh", "https", "http"]);
	const fromParts = (raw: string): string | null =>
		Option.match(GitRemote.parse(raw.trim()), {
			onNone: () => null,
			onSome: (remote) => {
				let value =
					remote._tag === "GitRemoteUrl" && FIVE.has(remote.scheme)
						? `${remote.host}${remote.port !== undefined ? `:${remote.port}` : ""}${remote.path}`
						: remote._tag === "GitRemoteScp"
							? `${remote.host}/${remote.path}`
							: remote._tag === "GitRemotePath"
								? remote.path
								: raw.trim();
				if (value.endsWith(".git")) value = value.slice(0, -4);
				if (value.endsWith("/")) value = value.slice(0, -1);
				value = value.toLowerCase();
				if (value.length === 0 || !value.includes("/")) return null;
				const slash = value.indexOf("/");
				if (slash === 0 || slash === value.length - 1) return null;
				return value;
			},
		});

	const reproduced = [
		// every input vitest-agent's own suite pins
		"git@github.com:spencerbeggs/vitest-agent.git",
		"https://github.com/spencerbeggs/vitest-agent.git",
		"https://github.com/spencerbeggs/vitest-agent",
		"ssh://git@github.com/spencerbeggs/vitest-agent.git",
		"https://GitHub.com/SpencerBeggs/Vitest-Agent",
		"git+https://github.com/foo/bar.git",
		"git+ssh://git@github.com/foo/bar.git",
		"http://example.com/foo/bar.git",
		"https://github.com/foo/bar/",
		"",
		"   ",
		"not-a-url",
		"https://",
		"github.com/foo/bar",
		"github.com/spencerbeggs/vitest-agent",
		// and the wider well-formed classes
		"ssh://git@github.com:22/o/n.git",
		"https://github.com/o/n.git/",
		"https://h/o/n?x=1",
		"ssh://[::1]/o/n",
		"https://host",
		"https://x-access-token:secret@github.com/o/n.git",
		"github:foo/bar",
		"gist:abc",
		"foo/bar",
		"./repo",
		"/srv/x",
		"C:/x/y",
		"git+http://h/o/n",
		"  git@github.com:O/N.git  ",
	];
	for (const raw of reproduced) {
		it(`reproduces ${JSON.stringify(raw)}`, () => {
			assert.strictEqual(fromParts(raw), legacy(raw));
		});
	}

	// Where the legacy key is a regex fall-through artifact, the parts give the
	// honest answer instead; the consumer holds the raw string for these.
	const artifacts: ReadonlyArray<readonly [string, string | null]> = [
		["git://github.com/o/n.git", "git///github.com/o/n"],
		["HTTPS://github.com/o/n", "https///github.com/o/n"],
		["file:///srv/r.git", "file////srv/r"],
		["https://u:p@ss@host/o/n", "ss@host/o/n"],
		["user+x@host:o/n", "user+x@host:o/n"],
	];
	for (const [raw, legacyKey] of artifacts) {
		it(`diverges only on the regex artifact ${JSON.stringify(raw)}`, () => {
			assert.strictEqual(legacy(raw), legacyKey);
			if (raw === "https://u:p@ss@host/o/n") assert.strictEqual(fromParts(raw), "host/o/n");
			if (raw === "user+x@host:o/n") assert.strictEqual(fromParts(raw), "host/o/n");
		});
	}
});

describe("GitRemote.redact — conservative whatever the form", () => {
	const redacted = (raw: string): string =>
		Option.match(GitRemote.parse(raw), {
			onNone: () => raw,
			onSome: (remote) => GitRemote.format(GitRemote.redact(remote)),
		});

	it("masks a mistyped credential URL that parses as a transport, scp or path form", () => {
		assert.strictEqual(redacted("https:://u:tok3n@github.com/o/r"), "https:://<redacted>@github.com/o/r");
		assert.strictEqual(redacted("https:/u:tok@h/r"), "https:/<redacted>@h/r");
		assert.strictEqual(redacted("https::tok:x@h"), "https::<redacted>@h");
		assert.strictEqual(redacted("https::tok@h"), "https::<redacted>@h");
		assert.strictEqual(redacted("//u:tok@h/r"), "//<redacted>@h/r");
	});

	it("leaves a credential-free path and scp path alone", () => {
		assert.strictEqual(redacted("/srv/r.git"), "/srv/r.git");
		assert.strictEqual(redacted("./a@b"), "./a@b");
		assert.strictEqual(redacted("host:o/n.git"), "host:o/n.git");
	});

	it("masks a free-text scheme after a transport's `::` (shrunk property counterexample)", () => {
		assert.strictEqual(redacted("https::S3CRET://@"), "https::<redacted>://<redacted>@");
		assert.isFalse(redacted("https::S3CRET://u@h").includes("S3CRET"));
		// Control: a well-known scheme behind a transport stays readable.
		assert.strictEqual(redacted("persistent::git+ssh://u@h/r"), "persistent::git+ssh://<redacted>@h/r");
	});
});

describe("GitRemote.parse — the input is not trimmed (#1137)", () => {
	// git keeps the whitespace too: cloning " https://h/o/n" fails with
	// "protocol ' https' is not supported" (probed against git 2.56), so a
	// padded address parses as what git would make of it.
	it("keeps surrounding whitespace in the parts, as git does", () => {
		const parsed = Option.getOrThrow(GitRemote.parse(" https://h/o/n.git "));
		assert.instanceOf(parsed, GitRemoteUrl);
		if (parsed._tag === "GitRemoteUrl") {
			assert.strictEqual(parsed.scheme, " https");
			assert.strictEqual(parsed.path, "/o/n.git ");
		}
		assert.strictEqual(GitRemote.repositoryPath(parsed), "o/n.git ");
		assert.strictEqual(GitRemote.format(parsed), " https://h/o/n.git ");
	});

	it("parses the trimmed address the way a caller who trims first expects", () => {
		const parsed = Option.getOrThrow(GitRemote.parse(" https://h/o/n.git ".trim()));
		assert.strictEqual(GitRemote.repositoryPath(parsed), "o/n");
	});

	it("needs no trimming for a url read through Gitmodules, whose reader drops it", () => {
		const modules = Result.getOrThrow(
			Gitmodules.parseResult('[submodule "a"]\n\tpath = a\n\turl =   https://h/o/n.git   \n'),
		);
		const url = modules.entries[0]?.url ?? "";
		assert.strictEqual(url, "https://h/o/n.git");
		assert.strictEqual(GitRemote.repositoryPath(Option.getOrThrow(GitRemote.parse(url))), "o/n");
	});
});

describe("GitRemote.identity and equals", () => {
	const identity = (raw: string): Option.Option<string> => GitRemote.identity(parsed(raw));

	it("gives none for a host with an empty dot label", () => {
		for (const form of [
			"https://./x",
			"https://../x/y",
			"https://a..b/x/y",
			"https://.example.com/x/y",
			"https://example.com./x/y",
			"ssh://git@a..b/x/y",
			"git@a..b:x/y",
		]) {
			assert.isTrue(Option.isNone(identity(form)), form);
		}
		assert.deepStrictEqual(identity("https://[::1]/a/b"), Option.some("[::1]/a/b"));
	});

	it("gives one key for the HTTPS, ssh-URL and scp forms of one repository", () => {
		const forms = [
			"https://github.com/o/n.git",
			"https://github.com/o/n.git/",
			"https://github.com/o/n",
			"http://github.com/o/n",
			"ssh://git@github.com/o/n.git",
			"ssh://git@github.com:22/o/n.git",
			"git+ssh://git@github.com/o/n",
			"ssh+git://git@github.com/o/n",
			"git+https://github.com/o/n.git",
			"git://github.com/o/n.git",
			"git@github.com:o/n.git",
			"github.com:o/n",
			"https://ghp_token@github.com/o/n.git",
			"persistent::https://github.com/o/n",
		];
		for (const form of forms) {
			assert.deepStrictEqual(identity(form), Option.some("github.com/o/n"), form);
		}
		for (const form of forms) {
			assert.isTrue(GitRemote.equals(parsed(form), parsed("git@github.com:o/n.git")), form);
			assert.isTrue(GitRemote.equals(parsed("git@github.com:o/n.git"))(parsed(form)), form);
		}
	});

	it("folds path case on known case-insensitive forges and never elsewhere", () => {
		assert.deepStrictEqual(identity("https://GitHub.com/Effected/Kit.git"), Option.some("github.com/effected/kit"));
		assert.deepStrictEqual(identity("git@GITLAB.com:Group/Sub/Repo.GIT"), Option.some("gitlab.com/group/sub/repo"));
		assert.deepStrictEqual(identity("https://bitbucket.org/O/N"), Option.some("bitbucket.org/o/n"));
		assert.isTrue(GitRemote.equals(parsed("https://github.com/O/N"), parsed("git@github.com:o/n")));

		assert.deepStrictEqual(identity("https://Git.Example.com/Team/Repo.git"), Option.some("git.example.com/Team/Repo"));
		assert.isFalse(
			GitRemote.equals(parsed("https://git.example.com/Team/Repo"), parsed("https://git.example.com/team/repo")),
		);
		assert.isTrue(
			GitRemote.equals(parsed("https://GIT.example.com/Team/Repo"), parsed("git@git.example.com:Team/Repo")),
		);
	});

	it("drops www. on known forges only, and ports and userinfo everywhere", () => {
		assert.deepStrictEqual(identity("https://www.github.com/o/n"), Option.some("github.com/o/n"));
		assert.deepStrictEqual(identity("https://www.example.com/o/n"), Option.some("www.example.com/o/n"));
		assert.isTrue(
			GitRemote.equals(
				parsed("ssh://git@git.example.com:2222/team/repo.git"),
				parsed("https://git.example.com/team/repo"),
			),
		);
		assert.deepStrictEqual(identity("ssh://[::1]:2222/o/n"), Option.some("[::1]/o/n"));
		assert.deepStrictEqual(identity("git@[::1]:o/n"), Option.some("[::1]/o/n"));
	});

	it("strips leading slashes and repeated trailing / and .git", () => {
		assert.deepStrictEqual(identity("host:/srv/r.git"), Option.some("host/srv/r"));
		assert.deepStrictEqual(identity("ssh://host//srv/r.git/"), Option.some("host/srv/r"));
		assert.deepStrictEqual(identity("https://h/o/n.git.git/"), Option.some("h/o/n"));
		assert.deepStrictEqual(identity("https://h/o/n.git/.git"), Option.some("h/o/n"));
	});

	it("is none for remotes that name no network repository or cannot make a clean key", () => {
		const none = [
			"/srv/repo.git",
			"../sibling.git",
			"owner/name",
			"file:///srv/r.git",
			"file://host/srv/r.git",
			"zz://h/o/n",
			" https://h/o/n",
			"https://h/o/n ",
			"https://",
			"https://h",
			"https://h/",
			"https://h/.git",
			"https://h/o/n?tok=1",
			"https://h/o/n#frag",
			"https://h/o//n",
			"https://h/o/../n",
			"https://h/./n",
			"u:s3cret@host:repo",
			"[::1]/foo:bar",
			"[a:b/c]:d",
			":path",
			"ext::ssh host %S",
		];
		for (const raw of none) {
			assert.isTrue(Option.isNone(identity(raw)), raw);
		}
	});

	it("never carries a credential", () => {
		const key = identity("https://user:S3CRET@github.com/o/n.git");
		assert.deepStrictEqual(key, Option.some("github.com/o/n"));
		assert.isTrue(Option.isNone(identity("u:S3CRET@host:repo")));
	});

	it("is idempotent: the key re-parsed as an HTTPS URL or an scp form gives the key back", () => {
		for (const raw of [
			"git@GitHub.com:O/N.git",
			"ssh://h:22/Team/Repo/",
			"git@[::1]:o/n",
			"https://www.gitlab.com/A/B",
		]) {
			const key = Option.getOrThrow(identity(raw));
			assert.deepStrictEqual(identity(`https://${key}`), Option.some(key), raw);
			const slash = key.indexOf("/");
			assert.deepStrictEqual(identity(`${key.slice(0, slash)}:${key.slice(slash + 1)}`), Option.some(key), raw);
		}
	});

	// Every row is an existing identity result above; neither new option may move it.
	const DEFAULTS: ReadonlyArray<readonly [string, string | undefined]> = [
		["https://github.com/o/n.git/", "github.com/o/n"],
		["git@GITLAB.com:Group/Sub/Repo.GIT", "gitlab.com/group/sub/repo"],
		["https://Git.Example.com/Team/Repo.git", "git.example.com/Team/Repo"],
		["host:/srv/r.git", "host/srv/r"],
		["ssh://host//srv/r.git/", "host/srv/r"],
		["https://h/o/n.git.git/", "h/o/n"],
		["https://h/o/n.git/.git", "h/o/n"],
		["https://example.com/a", "example.com/a"],
		["https://h/.git", undefined],
		["https://h/o//n", undefined],
		["https://./x", undefined],
		["/srv/repo.git", undefined],
	];

	it("is unchanged with no options, an empty options object, or strict false", () => {
		for (const [raw, expected] of DEFAULTS) {
			const want = expected === undefined ? Option.none() : Option.some(expected);
			assert.deepStrictEqual(GitRemote.identity(parsed(raw)), want, raw);
			assert.deepStrictEqual(GitRemote.identity(parsed(raw), {}), want, raw);
			assert.deepStrictEqual(GitRemote.identity(parsed(raw), { strict: false }), want, raw);
			assert.deepStrictEqual(GitRemote.identity(parsed(raw), { minSegments: 0 }), want, raw);
		}
	});

	it("under strict, refuses empty segments and extra .git, and strips one / and one .git", () => {
		const strict = (raw: string) => GitRemote.identity(parsed(raw), { strict: true });
		for (const raw of [
			"https://h/o/n//",
			"https://h/o/n.git//",
			"https://h/o//n",
			"https://h/o//n/",
			"https://h//o/n",
			"ssh://host//srv/r.git/",
			"https://h/o/n.git.git",
			"https://h/o/n.git.git/",
			"https://h/o/n.git/.git",
			"https://h/o/.git",
			"https://h/o/.git/",
			"https://h/.git",
			"https://h/",
			"https://h//",
			"git@h:o/n.git.git",
			"git@h:o/n//",
			"git@h:/",
		]) {
			assert.isTrue(Option.isNone(strict(raw)), raw);
		}
		assert.deepStrictEqual(strict("https://h/o/n.git"), Option.some("h/o/n"));
		assert.deepStrictEqual(strict("https://GitHub.com/O/N.GIT"), Option.some("github.com/o/n"));
		assert.deepStrictEqual(strict("git@h:o/n.git"), Option.some("h/o/n"));
		// One trailing `/` on a URL or scp form is what a browser copy carries
		// and git accepts (okfit round 2, item 5).
		assert.deepStrictEqual(strict("https://h/o/n/"), Option.some("h/o/n"));
		assert.deepStrictEqual(strict("https://h/o/n.git/"), Option.some("h/o/n"));
		assert.deepStrictEqual(strict("https://github.com/a/b/"), Option.some("github.com/a/b"));
		assert.deepStrictEqual(strict("git@github.com:a/b/"), Option.some("github.com/a/b"));
		assert.deepStrictEqual(strict("git@h:o/"), Option.some("h/o"));
		assert.deepStrictEqual(strict("persistent::https://h/o/n/"), Option.some("h/o/n"));
		// The `/` after the host is a separator, never an empty segment: the scp
		// form's absolute path still shares the ssh URL's key.
		assert.deepStrictEqual(strict("host:/srv/r.git"), Option.some("host/srv/r"));
		assert.deepStrictEqual(strict("ssh://host/srv/r.git"), Option.some("host/srv/r"));
		// A middle segment ending in .git is a name like any other.
		assert.deepStrictEqual(strict("https://h/a.git/b"), Option.some("h/a.git/b"));
	});

	it("gives none below minSegments", () => {
		const min = (raw: string, minSegments: number) => GitRemote.identity(parsed(raw), { minSegments });
		assert.isTrue(Option.isNone(min("https://example.com/a", 2)));
		assert.isTrue(Option.isNone(min("git@example.com:a", 2)));
		assert.deepStrictEqual(min("https://example.com/a/b", 2), Option.some("example.com/a/b"));
		assert.isTrue(Option.isNone(min("https://example.com/a/b", 3)));
		assert.deepStrictEqual(min("https://example.com/a", 1), Option.some("example.com/a"));
		// Counted on the canonical path: decoration never adds a segment.
		assert.isTrue(Option.isNone(min("https://example.com/a.git/", 2)));
	});

	it("dies on a minSegments that is not a non-negative integer, whatever the remote", () => {
		for (const minSegments of [1.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
			for (const raw of ["https://h/o/n", "/srv/repo.git"]) {
				assert.throws(() => GitRemote.identity(parsed(raw), { minSegments }), RangeError);
			}
			assert.throws(() => GitRemote.parseIdentity("owner/name", { minSegments }), RangeError);
		}
	});

	it("equals nothing, itself included, when a remote has no identity", () => {
		const local = parsed("/srv/repo.git");
		assert.isFalse(GitRemote.equals(local, local));
		assert.isFalse(GitRemote.equals(local, parsed("https://github.com/o/n")));
	});
});

describe("GitRemote.parseIdentity", () => {
	const okfit = { defaultHost: "github.com", foldCase: "always", minSegments: 2, strict: true } as const;
	const key = (text: string, options?: Parameters<typeof GitRemote.parseIdentity>[1]): Option.Option<string> =>
		GitRemote.parseIdentity(text, options);

	it("gives what okfit needs for every row of its round-1 probe table (#1480)", () => {
		const rows: ReadonlyArray<string> = [
			"a",
			"a/b/c",
			"localhost/o/n",
			"owner/",
			"owner/name/",
			"owner/name//",
			"example.com/a/b//",
			"github.com/owner/name//",
			"[::1]/a/b//",
			"https://example.com/a/b//",
			"git@example.com:a/b//",
			"https://example.com/a",
			"git@example.com:a",
			"x.y/a",
			"a.b/c",
			"https://example.com//a/b",
			"a/.git",
			"https://e.com/a/.git",
			"a/b.git.git",
			"https://./x",
		];
		for (const text of rows) {
			assert.isTrue(Option.isNone(key(text, okfit)), text);
		}
	});

	it("reproduces okfit's RepoIdentity table under okfit's options (#1480)", () => {
		const rows: ReadonlyArray<readonly [string, string | undefined]> = [
			["owner/name", "github.com/owner/name"],
			["Owner/Name", "github.com/owner/name"],
			["github.com/Owner/Name", "github.com/owner/name"],
			["example.com/Foo/Bar", "example.com/foo/bar"],
			["[::1]/a/b", "[::1]/a/b"],
			["https://Example.com/Foo/Bar.git", "example.com/foo/bar"],
			["git@example.com:Foo/Bar", "example.com/foo/bar"],
			["ssh://git@example.com:2222/Foo/Bar.git", "example.com/foo/bar"],
			["https://[::1]:8080/a/b", "[::1]/a/b"],
			["a/b.git", "github.com/a/b"],
			["https://example.com/a/b.git", "example.com/a/b"],
			["git@github.com:O/N.git", "github.com/o/n"],
			// One trailing `/` on a URL or scp form (okfit round 2, item 5).
			["https://github.com/a/b/", "github.com/a/b"],
			["https://github.com/a/b.git/", "github.com/a/b"],
			["git@github.com:a/b/", "github.com/a/b"],
			["ssh://git@example.com:2222/Foo/Bar/", "example.com/foo/bar"],
			// One trailing `/` on scheme-less host/path text: the key's own spelling
			// plus a slash (okfit round 3, item 5).
			["example.com/a/b/", "example.com/a/b"],
			["github.com/owner/name/", "github.com/owner/name"],
			["github.com/owner/name.git/", "github.com/owner/name"],
			["[::1]/a/b/", "[::1]/a/b"],
		];
		for (const [text, expected] of rows) {
			assert.deepStrictEqual(key(text, okfit), expected === undefined ? Option.none() : Option.some(expected), text);
		}
	});

	it("leaves the default unchanged: no shorthand, known-hosts folding, remotes as identity reads them", () => {
		assert.isTrue(Option.isNone(key("owner/name")));
		assert.isTrue(Option.isNone(key("Owner/Name")));
		assert.deepStrictEqual(key("https://Example.com/Foo/Bar.git"), Option.some("example.com/Foo/Bar"));
		assert.deepStrictEqual(key("git@example.com:Foo/Bar"), Option.some("example.com/Foo/Bar"));
		assert.deepStrictEqual(key("ssh://git@example.com:2222/Foo/Bar.git"), Option.some("example.com/Foo/Bar"));
		assert.deepStrictEqual(key("https://example.com/a"), Option.some("example.com/a"));
		assert.deepStrictEqual(key("example.com/Foo/Bar"), Option.some("example.com/Foo/Bar"));
		assert.deepStrictEqual(key("github.com/Owner/Name"), Option.some("github.com/owner/name"));
		assert.deepStrictEqual(key("[::1]/a/b"), Option.some("[::1]/a/b"));
		// identity itself is unchanged without options.
		assert.deepStrictEqual(
			GitRemote.identity(parsed("https://Example.com/Foo/Bar")),
			Option.some("example.com/Foo/Bar"),
		);
	});

	it("gives a remote exactly what identity gives, with the same foldCase", () => {
		for (const raw of [
			"https://Example.com/Foo/Bar.git",
			"git@GitHub.com:O/N.git",
			"persistent::https://tok@h.example/A/B",
			"file:///srv/r.git",
			"zz://h/o/n",
		]) {
			for (const options of [undefined, { foldCase: "always" } as const, { foldCase: "known-hosts" } as const]) {
				assert.deepStrictEqual(key(raw, options), GitRemote.identity(parsed(raw), options), raw);
			}
		}
	});

	it("folds every host's path under foldCase always, on identity too", () => {
		assert.deepStrictEqual(
			GitRemote.identity(parsed("https://Git.Example.com/Team/Repo"), { foldCase: "always" }),
			Option.some("git.example.com/team/repo"),
		);
		assert.deepStrictEqual(
			GitRemote.identity(parsed("https://Git.Example.com/Team/Repo"), { foldCase: "known-hosts" }),
			Option.some("git.example.com/Team/Repo"),
		);
	});

	it("reads shorthand only with a defaultHost, on that host, as exactly owner/name", () => {
		for (const text of ["a", "a/b/c", "group/sub/repo", "localhost/o/n", "a.git/", "a/.git"]) {
			assert.isTrue(Option.isNone(key(text, { defaultHost: "gitlab.com" })), text);
		}
		// Two segments once stripped: without strict, decoration is normalised away.
		assert.deepStrictEqual(key("o/n.git/", { defaultHost: "GitHub.com" }), Option.some("github.com/o/n"));
		assert.deepStrictEqual(key("owner/name/", { defaultHost: "github.com" }), Option.some("github.com/owner/name"));
		assert.isTrue(Option.isNone(key("owner/name/", { defaultHost: "github.com", strict: true })));
		assert.deepStrictEqual(
			key("Team/Repo", { defaultHost: "git.example.com" }),
			Option.some("git.example.com/Team/Repo"),
		);
		assert.deepStrictEqual(key("o/n", { defaultHost: "www.github.com" }), Option.some("github.com/o/n"));
		// A dotless host written scheme-less is shorthand: the documented blind spot.
		assert.deepStrictEqual(key("localhost/o", { defaultHost: "github.com" }), Option.some("github.com/localhost/o"));
		// Scheme-less host/path text keeps its subgroups.
		assert.deepStrictEqual(key("gitlab.com/group/sub/repo"), Option.some("gitlab.com/group/sub/repo"));
	});

	it("applies strict and minSegments to scheme-less and bracketed text", () => {
		for (const text of [
			"example.com//a/b",
			"example.com/a/b//",
			"example.com/a//b/",
			"example.com/a/b/.git",
			"[::1]//a/b",
			"[::1]/a/b//",
			"[::1]/a/b.git.git",
			"[::1]/a/b.git.git/",
			"example.com/a",
			"example.com/a/",
		]) {
			assert.isTrue(Option.isNone(key(text, { strict: true, minSegments: 2 })), text);
		}
		// Exactly one trailing `/` is forgiven on scheme-less host/path text, as on
		// a URL or scp form; shorthand keeps refusing it.
		assert.deepStrictEqual(key("example.com/a/b/", { strict: true }), Option.some("example.com/a/b"));
		assert.deepStrictEqual(key("example.com/a/b.git/", { strict: true }), Option.some("example.com/a/b"));
		assert.deepStrictEqual(key("[::1]/a/b/", { strict: true, minSegments: 2 }), Option.some("[::1]/a/b"));
		assert.isTrue(Option.isNone(key("owner/name/", { defaultHost: "github.com", strict: true })));
		assert.deepStrictEqual(key("example.com/a/b.git", { strict: true }), Option.some("example.com/a/b"));
		assert.deepStrictEqual(key("[::1]/a/b", { strict: true, minSegments: 2 }), Option.some("[::1]/a/b"));
		// Without strict, the same text normalises as before.
		assert.deepStrictEqual(key("example.com//a/b"), Option.some("example.com/a/b"));
		assert.deepStrictEqual(key("[::1]//a/b"), Option.some("[::1]/a/b"));
	});

	it("drops www. and .git on scheme-less hosts as on remotes", () => {
		assert.deepStrictEqual(key("www.github.com/O/N.git"), Option.some("github.com/o/n"));
		assert.deepStrictEqual(key("www.example.com/o/n/"), Option.some("www.example.com/o/n"));
	});

	it("is none for hostile or unclean text, whatever the options", () => {
		const none = [
			"",
			" ",
			"/srv/repo.git",
			"//host/o/n",
			"./a/b",
			"../a/b",
			"a..b/o/n",
			".example.com/o/n",
			"example.com./o/n",
			"example.com",
			"example.com/",
			"example.com/.git",
			" github.com/o/n",
			"github.com/o/n ",
			"github.com/o n",
			"own er/name",
			"owner/na\tme",
			"owner/name\n",
			"owner/na\u0000me",
			"owner/na\u007fme",
			"u@example.com/o/n",
			"owner/n@me",
			"owner/name?x=1",
			"owner/name#frag",
			"example.com/o/n?tok=1",
			"example.com/o//n",
			"example.com/o/../n",
			"example.com/./n",
			"owner/../name",
			"owner//name",
			"[::1]/a/../b",
			"[::1]/",
			"[]/a/b",
			"[a[b]/c/d",
			"[::1]x/a/b",
			"ext::ssh host %S",
		];
		for (const text of none) {
			for (const options of [undefined, okfit, { defaultHost: "github.com" } as const]) {
				assert.isTrue(Option.isNone(key(text, options)), JSON.stringify(text));
			}
		}
	});

	it("gives none for every shorthand when defaultHost is not a clean host", () => {
		for (const defaultHost of ["", "git@github.com", "github.com/x", "a b", "h:22", "h?x", "h#x"]) {
			assert.isTrue(Option.isNone(key("owner/name", { defaultHost })), defaultHost);
		}
	});

	it("round-trips: a key fed back in gives the key back under the same options", () => {
		const inputs = [
			"owner/name",
			"Group/Sub/Repo",
			"github.com/Owner/Name",
			"example.com/Foo/Bar",
			"[::1]/a/b",
			"https://Example.com/Foo/Bar.git",
			"git@example.com:Foo/Bar",
			"ssh://git@[::1]:2222/A/b:c",
			"https://h.example/a:b/c",
		];
		for (const options of [
			undefined,
			okfit,
			{ defaultHost: "gitlab.com" } as const,
			{ foldCase: "always" } as const,
			{ strict: true } as const,
		]) {
			for (const text of inputs) {
				const first = key(text, options);
				if (Option.isNone(first)) continue;
				assert.deepStrictEqual(key(first.value, options), first, `${text} ${JSON.stringify(options)}`);
			}
		}
	});
});

describe("GitRemote.credentials", () => {
	const none = {
		userIsSecret: false,
		hasPassword: false,
		strayUserinfo: false,
		hasCredential: false,
	};

	it("a clean remote carries none, in every form", () => {
		for (const text of ["https://github.com/o/n.git", "/srv/r.git", "owner/name", "file:///srv/r", ""]) {
			assert.deepStrictEqual(GitRemote.credentials(text), none, text);
		}
	});

	it("an ssh-family user is a login, not a secret; any other user is", () => {
		for (const text of ["git@github.com:o/n.git", "ssh://git@h/o/n", "git+ssh://git@h/o/n", "ssh+git://git@h/o/n"]) {
			assert.deepStrictEqual(GitRemote.credentials(text), { ...none, user: "git" }, text);
		}
		assert.deepStrictEqual(GitRemote.credentials("https://ghp_x@github.com/o/n"), {
			...none,
			user: "ghp_x",
			userIsSecret: true,
			hasCredential: true,
		});
		// Compared case-insensitively, as git reads the scheme.
		assert.isFalse(GitRemote.credentials("SSH://git@h/o/n").userIsSecret);
		assert.isTrue(GitRemote.credentials("git://u@h/o/n").userIsSecret);
	});

	it("reports a password the parsed form drops, on any scheme, behind a transport too", () => {
		assert.deepStrictEqual(GitRemote.credentials("ssh://git:pw@h/o/n"), {
			...none,
			user: "git",
			hasPassword: true,
			hasCredential: true,
		});
		const https = GitRemote.credentials("https://u:t@ken@github.com/o/n");
		assert.strictEqual(https.user, "u");
		assert.isTrue(https.hasPassword);
		assert.isTrue(GitRemote.credentials("persistent::https://u:pw@h/r").hasPassword);
		// An empty password is still a password field.
		assert.isTrue(GitRemote.credentials("https://u:@h/r").hasPassword);
	});

	it("reports a URL's query and fragment, a `?` after `#` belonging to the fragment", () => {
		assert.deepStrictEqual(GitRemote.credentials("https://h/o/n.git?token=abc#frag"), {
			...none,
			query: "token=abc",
			fragment: "frag",
			hasCredential: true,
		});
		const late = GitRemote.credentials("https://h/o/n#a?b");
		assert.isUndefined(late.query);
		assert.strictEqual(late.fragment, "a?b");
		assert.strictEqual(GitRemote.credentials("https://h/o/n?").query, "");
		// git reads `?` and `#` literally in an scp or path form: no query there.
		assert.deepStrictEqual(GitRemote.credentials("git@h:o/n?x#y"), { ...none, user: "git" });
	});

	it("reports userinfo-shaped text git does not read as userinfo", () => {
		for (const text of ["u:s3cret@host:repo", "https:/u:tok@h/r", "//u:tok@h/r", "https::tok@h", "u:pw@h://x"]) {
			const found = GitRemote.credentials(text);
			assert.isTrue(found.strayUserinfo, text);
			assert.isTrue(found.hasCredential, text);
		}
	});
});

describe("GitRemote.sameRepository", () => {
	it("treats the https, .git and scp spellings of one repository as one", () => {
		const forms = [
			"https://h.example/o/n",
			"https://h.example/o/n.git",
			"git@h.example:o/n",
			"ssh://git@h.example:2222/o/n/",
		];
		for (const a of forms) for (const b of forms) assert.isTrue(GitRemote.sameRepository(a, b), `${a} ~ ${b}`);
		assert.isFalse(GitRemote.sameRepository("https://h.example/o/n", "https://h.example/o/m"));
		assert.isFalse(GitRemote.sameRepository("https://h.example/o/n", "https://other.example/o/n"));
	});

	it("reads shorthand on the defaultHost, and is data-last too", () => {
		assert.isTrue(
			GitRemote.sameRepository("Owner/Name", "git@github.com:owner/name.git", { defaultHost: "github.com" }),
		);
		assert.isFalse(GitRemote.sameRepository("owner/name", "git@github.com:owner/name.git"));
		assert.isTrue(GitRemote.sameRepository("https://github.com/o/n")("git@github.com:O/N.git"));
		assert.isTrue(GitRemote.sameRepository("git@github.com:o/n", { defaultHost: "github.com" })("o/n"));
	});

	it("a local remote is the same as nothing, not even itself: that is sameLocal's question", () => {
		for (const local of ["/srv/r.git", "file:///srv/r.git", "../r.git"]) {
			assert.isFalse(GitRemote.sameRepository(local, local), local);
		}
		assert.isFalse(GitRemote.sameRepository("", ""));
	});
});
