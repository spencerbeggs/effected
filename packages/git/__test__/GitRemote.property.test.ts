// @module-tag property
import { describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Option, Schema } from "effect";
import type { GitRemoteForm } from "../src/GitRemote.js";
import { GitRemote } from "../src/GitRemote.js";

const parsed = (raw: string): GitRemoteForm => Option.getOrThrow(GitRemote.parse(raw));

describe("GitRemote properties", () => {
	// An alphabet dense in every character the grammar branches on, so random
	// strings hit the transport, scheme, userinfo, bracket and scp/path
	// decisions often.
	const ALPHABET = ["a", "B", "1", ".", "-", "+", "_", "/", ":", "@", "[", "]", "?", "#", "\\", " ", "\n", "é"];
	const gitish = Arbitrary.array(Arbitrary.schema(Schema.Literals(ALPHABET)), { maxLength: 40 }).pipe(
		Arbitrary.map((chars) => chars.join("")),
	);
	const schemed = Arbitrary.all([
		Arbitrary.schema(Schema.Literals(["https://", "ssh://", "git+ssh://", "file://", "zz::https://", "a::"])),
		gitish,
	]).pipe(Arbitrary.map(([scheme, rest]) => `${scheme}${rest}`));

	/**
	 * Whether a URL-form input carries a password — the one part format cannot
	 * restore. Written from the documented rule (userinfo runs to the last `@`
	 * after `://`), not from the implementation.
	 */
	const hasPassword = (raw: string): boolean => {
		const transport = /^[A-Za-z0-9][A-Za-z0-9+.-]*::/.exec(raw);
		const address = transport === null ? raw : raw.slice(transport[0].length);
		const separator = address.indexOf("://");
		if (separator === -1) return false;
		const rest = address.slice(separator + 3);
		const at = rest.lastIndexOf("@");
		return at !== -1 && rest.slice(0, at).includes(":");
	};

	const roundTrips = (raw: string): boolean => {
		const result = GitRemote.parse(raw);
		if (Option.isNone(result)) return raw.trim() === "";
		return hasPassword(raw) || GitRemote.format(result.value) === raw;
	};

	it.prop(
		"parse is total and format(parse(raw)) === raw for git-alphabet strings",
		[gitish],
		([raw]) => roundTrips(raw),
		{
			arbitrary: { runs: Depth.pick({ sample: 2_000, full: 20_000 }) },
		},
	);

	it.prop(
		"parse is total and round-trips for scheme- and transport-led strings",
		[schemed],
		([raw]) => roundTrips(raw),
		{
			arbitrary: { runs: Depth.pick({ sample: 2_000, full: 20_000 }) },
		},
	);

	it.prop("parse is total and round-trips for arbitrary strings", [Schema.String], ([raw]) => roundTrips(raw), {
		arbitrary: { runs: Depth.pick({ sample: 1_000, full: 10_000 }) },
	});

	// No filter on the password: it may hold `/`, `:`, `@`, `?`, `#` and
	// anything else in the alphabet. The user is the one constraint, because a
	// `:` in it would move the user/password split.
	it.prop(
		"a password of any git-alphabet text is dropped whole: format removes exactly it, and no part holds it",
		[gitish, gitish, Arbitrary.schema(Schema.Literals(["", "persistent::"]))],
		([user, tail, transport]) => {
			if (user.includes(":")) return true;
			const password = `S3CRET${tail}`;
			const remote = parsed(`${transport}https://${user}:${password}@host/o/n`);
			return (
				GitRemote.format(remote) === `${transport}https://${user}@host/o/n` &&
				!JSON.stringify(remote).includes("S3CRET") &&
				!GitRemote.format(GitRemote.redact(remote)).includes("S3CRET")
			);
		},
		{ arbitrary: { runs: Depth.pick({ sample: 2_000, full: 20_000 }) } },
	);

	it.prop(
		"redact leaves no user or query text behind",
		[gitish, gitish],
		([user, query]) => {
			if (user.includes(":") || user.includes("@") || query.includes("@")) return true;
			const out = GitRemote.format(GitRemote.redact(parsed(`https://U${user}@host/o/n?Q${query}`)));
			return out === "https://<redacted>@host/o/n?<redacted>";
		},
		{ arbitrary: { runs: Depth.pick({ sample: 1_000, full: 10_000 }) } },
	);
});

describe("GitRemote.redact — conservative whatever the form, generated", () => {
	const redacted = (raw: string): string =>
		Option.match(GitRemote.parse(raw), {
			onNone: () => raw,
			onSome: (remote) => GitRemote.format(GitRemote.redact(remote)),
		});

	const ALPHABET = ["a", "B", "1", ".", "-", "+", "_", "/", ":", "@", "[", "]", "?", "#", "\\", " ", "é"];
	const text = Arbitrary.array(Arbitrary.schema(Schema.Literals(ALPHABET)), { maxLength: 24 }).pipe(
		Arbitrary.map((chars) => chars.join("")),
	);
	const KNOWN = [
		"https://",
		"https:://",
		"https:/",
		"//",
		"https:",
		"persistent::https:/",
		"zz::",
		"ssh:/",
		"",
		"https::",
		"ext::",
		"git+ssh::",
		"a::https://",
		"https:///",
		"http:\\\\",
		":",
	];
	const head = Arbitrary.all([Arbitrary.schema(Schema.Literals(KNOWN)), text]).pipe(
		Arbitrary.map(([known, random]) => (random.length % 2 === 0 ? known : random)),
	);

	// A tail that often holds `://`, `//` or `/`: the shape that puts a free-text
	// scheme or a URL after a transport's `::`. Pure random text almost never does.
	const tailText = Arbitrary.all([
		Arbitrary.schema(Schema.Literals(["://", "//", "/", ":", "://x", "", "://u", "/x"])),
		text,
	]).pipe(Arbitrary.map(([known, random]) => (random.length % 2 === 0 ? known : random)));

	it.prop(
		"no user:secret@ survives redact, whatever form the value parses as",
		[head, text, tailText, text],
		([prefix, user, tail, rest]) => {
			if (user.includes("@") || rest.includes("@")) return true;
			return !redacted(`${prefix}${user}:S3CRET${tail}@${rest}`).includes("S3CRET");
		},
		{ arbitrary: { runs: Depth.pick({ sample: 5_000, full: 50_000 }) } },
	);
});

describe("GitRemote.identity — one key per repository, generated", () => {
	const ALPHABET = ["a", "B", "1", ".", "-", "+", "_", "/", ":", "@", "[", "]", "?", "#", "\\", " ", "é"];
	const gitish = Arbitrary.array(Arbitrary.schema(Schema.Literals(ALPHABET)), { maxLength: 40 }).pipe(
		Arbitrary.map((chars) => chars.join("")),
	);
	const schemes = Arbitrary.schema(Schema.Literals(["", "https://", "ssh://git@", "git@", "zz::https://"]));

	// Generated forms of one repository: the same host and path written as an
	// HTTPS URL, an ssh URL with a user and port, and an scp form, with random
	// case, `www.`, trailing `/` and `.git` decoration.
	const SEGMENT = ["a", "B", "c", "1", "-", "_", "."];
	const segment = Arbitrary.array(Arbitrary.schema(Schema.Literals(SEGMENT)), { minLength: 1, maxLength: 8 }).pipe(
		Arbitrary.map((chars) => chars.join("")),
		Arbitrary.filter((s) => s !== "." && s !== ".." && !s.endsWith(".git")),
	);
	const repoPath = Arbitrary.array(segment, { minLength: 1, maxLength: 4 }).pipe(
		Arbitrary.map((segments) => segments.join("/")),
	);
	const host = Arbitrary.schema(
		Schema.Literals([
			"github.com",
			"GitHub.com",
			"gitlab.com",
			"bitbucket.org",
			"git.example.com",
			"Git.Example.COM",
			"[::1]",
		]),
	);
	const decoration = Arbitrary.schema(Schema.Literals(["", ".git", "/", ".git/", ".git.git"]));
	const forms = (h: string, path: string, suffix: string, www: boolean): ReadonlyArray<string> => {
		const shown = www && !h.startsWith("[") ? `www.${h}` : h;
		return [
			`https://${shown}/${path}${suffix}`,
			`ssh://git@${h}:2222/${path}${suffix}`,
			`git@${h}:${path}${suffix}`,
			`persistent::https://tok@${h}/${path}${suffix}`,
		];
	};
	const known = (h: string): boolean => ["github.com", "gitlab.com", "bitbucket.org"].includes(h.toLowerCase());

	it.prop(
		"every form of one repository gives one identity, and the identity is idempotent",
		[host, repoPath, decoration, Arbitrary.schema(Schema.Boolean)],
		([h, path, suffix, www]) => {
			const ids = forms(h, path, suffix, www && known(h)).map((raw) => GitRemote.identity(parsed(raw)));
			const first = ids[0];
			if (first === undefined || Option.isNone(first)) return false;
			const key = first.value;
			const expected = `${h.toLowerCase()}/${known(h) ? path.toLowerCase() : path}`;
			const reparsed = GitRemote.identity(parsed(`https://${key}`));
			return (
				key === expected &&
				ids.every((id) => Option.isSome(id) && id.value === key) &&
				Option.isSome(reparsed) &&
				reparsed.value === key
			);
		},
		{ arbitrary: { runs: Depth.pick({ sample: 1_000, full: 10_000 }) } },
	);

	it.prop(
		"path case decides equality only off the known forges",
		[host, repoPath],
		([h, path]) => {
			const upper = path.toUpperCase();
			const same = GitRemote.equals(parsed(`https://${h}/${path}`), parsed(`git@${h}:${upper}`));
			return same === (known(h) || upper === path);
		},
		{ arbitrary: { runs: Depth.pick({ sample: 1_000, full: 10_000 }) } },
	);

	it.prop(
		"identity is total and, when present, is a fixed point under https:// re-parsing",
		[schemes, gitish],
		([scheme, rest]) => {
			const result = GitRemote.parse(`${scheme}${rest}`);
			if (Option.isNone(result)) return true;
			const id = GitRemote.identity(result.value);
			if (Option.isNone(id)) return true;
			const again = GitRemote.identity(parsed(`https://${id.value}`));
			return Option.isSome(again) && again.value === id.value && !id.value.includes("@");
		},
		{ arbitrary: { runs: Depth.pick({ sample: 2_000, full: 20_000 }) } },
	);
});

describe("GitRemote.parseIdentity — round trip and totality, generated", () => {
	const ALPHABET = ["a", "B", "1", ".", "-", "_", "/", ":", "@", "[", "]", "?", "#", "\\", " ", "\t", "é"];
	const gitish = Arbitrary.array(Arbitrary.schema(Schema.Literals(ALPHABET)), { maxLength: 40 }).pipe(
		Arbitrary.map((chars) => chars.join("")),
	);
	const prefixes = Arbitrary.schema(
		Schema.Literals(["", "https://", "ssh://git@", "git@", "zz::https://", "github.com/", "[::1]/", "/", "./"]),
	);
	const OPTION_SETS = {
		none: undefined,
		shorthand: { defaultHost: "github.com" },
		fold: { foldCase: "always" },
		strict: { defaultHost: "github.com", strict: true },
		min2: { foldCase: "always", minSegments: 2 },
		okfit: { defaultHost: "github.com", foldCase: "always", minSegments: 2, strict: true },
		"dotless-default": { defaultHost: "localhost", foldCase: "always", strict: true },
	} as const;
	const optionSets = Arbitrary.schema(
		Schema.Literals(Object.keys(OPTION_SETS) as Array<keyof typeof OPTION_SETS>),
	).pipe(Arbitrary.map((name) => OPTION_SETS[name]));
	const FORBIDDEN = [" ", "\t", "@", "?", "#"];

	it.prop(
		"parseIdentity is total, carries no forbidden character, and a dotted or bracketed key round-trips",
		[prefixes, gitish, optionSets],
		([prefix, rest, options]) => {
			const first = GitRemote.parseIdentity(`${prefix}${rest}`, options);
			if (Option.isNone(first)) return true;
			const id = first.value;
			if (FORBIDDEN.some((char) => id.includes(char))) return false;
			const slash = id.indexOf("/");
			const host = id.slice(0, slash);
			const segments = id.slice(slash + 1).split("/");
			if (host === "" || segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
				return false;
			}
			if (options !== undefined && "minSegments" in options && segments.length < options.minSegments) return false;
			if (options !== undefined && "strict" in options && segments.at(-1)?.endsWith(".git")) return false;
			// No identity host carries an empty dot label (`.`, `a..b`, `x.com.`).
			if (!host.startsWith("[") && host.split(".").includes("")) return false;
			// A dotless host re-reads as a shorthand owner: the documented blind spot.
			if (!host.startsWith("[") && !host.includes(".")) return true;
			const again = GitRemote.parseIdentity(id, options);
			return Option.isSome(again) && again.value === id;
		},
		{ arbitrary: { runs: Depth.pick({ sample: 3_000, full: 30_000 }) } },
	);

	const SEGMENT = ["a", "B", "c", "1", "-", "_", "."];
	const segment = Arbitrary.array(Arbitrary.schema(Schema.Literals(SEGMENT)), { minLength: 1, maxLength: 8 }).pipe(
		Arbitrary.map((chars) => chars.join("")),
		Arbitrary.filter((s) => s !== "." && s !== ".." && !s.endsWith(".git")),
	);
	const owner = Arbitrary.array(Arbitrary.schema(Schema.Literals(["a", "B", "c", "1", "-", "_"])), {
		minLength: 1,
		maxLength: 8,
	}).pipe(Arbitrary.map((chars) => chars.join("")));
	const repoPath = Arbitrary.all([owner, Arbitrary.array(segment, { minLength: 1, maxLength: 3 })]).pipe(
		Arbitrary.map(([head, tail]) => [head, ...tail].join("/")),
	);
	const host = Arbitrary.schema(
		Schema.Literals(["github.com", "GitLab.com", "git.example.com", "Git.Example.COM", "[::1]"]),
	);

	it.prop(
		"shorthand, scheme-less host/path and every remote form of one repository give one key under okfit's options",
		[host, repoPath],
		([h, path]) => {
			const options = { defaultHost: h, foldCase: "always", minSegments: 2, strict: true } as const;
			const expected = `${h.toLowerCase()}/${path.toLowerCase()}`;
			const texts = [`${h}/${path}`, `https://${h}/${path}.git`, `git@${h}:${path}`, `ssh://git@${h}:2222/${path}`];
			const is = (text: string, want: string | undefined): boolean => {
				const id = GitRemote.parseIdentity(text, options);
				return want === undefined ? Option.isNone(id) : Option.isSome(id) && id.value === want;
			};
			// Shorthand is exactly owner/name. Strict forgives ONE trailing `/` on a
			// URL or scp form and on scheme-less host/path text: never on shorthand,
			// never a second one, and never a `//` or a second `.git` anywhere.
			return (
				texts.every((text) => is(text, expected)) &&
				is(path, path.split("/").length === 2 ? expected : undefined) &&
				is(`ssh://git@${h}:2222/${path}/`, expected) &&
				is(`https://${h}/${path}.git/`, expected) &&
				is(`git@${h}:${path}/`, expected) &&
				is(`ssh://git@${h}:2222/${path}//`, undefined) &&
				is(`git@${h}:${path}//`, undefined) &&
				is(`${h}/${path}/`, expected) &&
				is(`${h}/${path}.git/`, expected) &&
				is(`${h}/${path}//`, undefined) &&
				is(`${path}/`, undefined) &&
				is(`https://${h}//${path}`, undefined) &&
				is(`https://${h}/${path}.git.git`, undefined)
			);
		},
		{ arbitrary: { runs: Depth.pick({ sample: 1_000, full: 10_000 }) } },
	);
});
