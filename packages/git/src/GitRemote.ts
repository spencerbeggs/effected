// A pure parser for git remote addresses: the forms git itself accepts for a
// remote (`git clone`, `remote.<name>.url`, a `.gitmodules` url), split into
// VERBATIM parts.
//
// Nothing is normalized. No lowercasing, no `.git` stripping, no trailing-slash
// trimming, no percent-decoding, no shorthand expansion (`github:o/n` is git's
// scp form with host `github`, exactly as git reads it). A caller that needs a
// canonical key composes one from the parts; the parts reproduce the input
// (see `GitRemote.format`), with one exception: a URL's password is never
// retained.
//
// The classification follows git, probed against git 2.56 with a recording
// GIT_SSH_COMMAND and a stub remote helper:
//
//   1. `<transport>::<address>` first (transport.c transport_get): a run of
//      scheme characters, `[A-Za-z0-9][A-Za-z0-9+.-]*`, then `::`. The remote
//      helper receives everything after that first `::`.
//   2. Any `://` makes a URL (connect.c parse_connect_url: `strstr(url,
//      "://")`); the text before it is the scheme, whatever it is.
//   3. Otherwise git's url_is_local_not_ssh: no `:`, or a `/` before the first
//      `:`, is a local path. A plain strchr, with no bracket skipping.
//   4. Otherwise the scp form, whose host ends at the first `:` after
//      host_end's bracket rule (a leading `[...]`, or one right after `@[`).
//
// The parser is total and linear: index scans only, no regex, no recursion.
//
// One member is not pure: `GitRemote.sameLocal` compares two local-path
// remotes by real path, so it requires `FileSystem` and `Path` in R. Every
// other member is a plain function.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { REDACTED, mapTextTokens, maskUserinfoAnywhere } from "./internal/redact.js";
import { isSchemeChar, schemeRunLength } from "./internal/scheme.js";

/** DEL, built at run time: a bundler may print a control-character escape into a bundle as a raw byte. */
const DEL = String.fromCodePoint(0x7f);

/**
 * A remote in URL form: `<scheme>://[<user>[:<password>]@]<host>[:<port>]<path>`
 * (`https://github.com/o/n.git`, `ssh://git@host:22/o/n`, `file:///srv/r.git`).
 *
 * @remarks
 * The userinfo ends at the LAST `@` after `://`, wherever it falls. That is
 * stricter than git's own credential parser, which splits at the first `@`
 * inside the first `/?#`-bounded span — so an unencoded password containing
 * `@`, `/`, `?` or `#` would leak part of itself into git's host or path. Here
 * such a password is consumed whole and dropped. The cost, accepted by design:
 * an `@` in a URL path or query is read as the end of userinfo, so the text
 * before it becomes `user` and the host is lost — `https://h/pkg@1.0/r.git`
 * parses as user `h/pkg`, host `1.0`, and redacts to
 * `https://<redacted>@1.0/r.git`. Such paths are rare in git remotes.
 *
 * @public
 */
export class GitRemoteUrl extends Schema.TaggedClass<GitRemoteUrl>()("GitRemoteUrl", {
	/**
	 * The text before `://`, as written: `https`, `git+ssh`, `HTTPS`. git
	 * accepts any `://`-bearing address as a URL and rejects an unknown scheme
	 * only when it connects, so this is not validated.
	 */
	scheme: Schema.String,
	/**
	 * The userinfo before its first `:`, verbatim. A token used as the user
	 * (`https://ghp_x@github.com/...`) is kept here; mask it with
	 * {@link GitRemote.redact} before logging.
	 */
	user: Schema.optionalKey(Schema.String),
	/**
	 * The host as written, case included. An IPv6 literal keeps its brackets
	 * (`[::1]`). Empty for `file:///path`.
	 */
	host: Schema.String,
	/** The port as written (unvalidated). */
	port: Schema.optionalKey(Schema.String),
	/**
	 * Everything after the host and port, verbatim: from the first `/`, `?` or
	 * `#` on, including any `.git` suffix, trailing `/`, query and fragment.
	 * Empty when the URL ends at the host.
	 */
	path: Schema.String,
}) {}

/**
 * A remote in git's scp-like form: `[<user>@]<host>:<path>`
 * (`git@github.com:o/n.git`). Git reads an address as this form when a `:`
 * comes before any `/`.
 *
 * @remarks
 * The rule is git's own on POSIX, applied on every platform: a Windows drive
 * path such as `C:/repo` is this form, with host `C`. The host ends at the
 * first `:` after git's bracket rule, so `[::1]:o/n` has host `[::1]` and
 * `git@[::1]:o/n` has user `git`; the brackets are kept verbatim. `user` is
 * split at the LAST `@`, as ssh splits `user@host`.
 *
 * The scp form has no password syntax. git reads `u:s3cret@host:repo` as host
 * `u` and path `s3cret@host:repo` (probed: it sends that path to ssh host
 * `u`), so this parser does too, and that text is in `path`.
 *
 * @public
 */
export class GitRemoteScp extends Schema.TaggedClass<GitRemoteScp>()("GitRemoteScp", {
	/** The text before the last `@` of the host part, when there is one. */
	user: Schema.optionalKey(Schema.String),
	/** The host as written, brackets and case included. May be empty (`:path`). */
	host: Schema.String,
	/** Everything after the separating `:`, verbatim. May be empty. */
	path: Schema.String,
}) {}

/**
 * A remote that is a filesystem path: no `:`, or a `/` before the first `:`
 * (`/srv/repo.git`, `../sibling.git`, `./a:b`, `owner/name`).
 *
 * @public
 */
export class GitRemotePath extends Schema.TaggedClass<GitRemotePath>()("GitRemotePath", {
	/** The path as written. */
	path: Schema.String,
}) {}

/**
 * A remote routed through a named remote helper: `<transport>::<address>`
 * (`persistent::https://host/r`, `ext::ssh host %S`). git runs
 * `git-remote-<transport>` and hands it `address`.
 *
 * @remarks
 * `address` is parsed once more as a URL, scp or path form (never as a second
 * transport: `a::b::c` is transport `a` over the scp address `b::c`), so a
 * password inside it is dropped like any other.
 *
 * @public
 */
export class GitRemoteTransport extends Schema.TaggedClass<GitRemoteTransport>()("GitRemoteTransport", {
	/** The helper name before `::`, as written. */
	transport: Schema.String,
	/** The address handed to the helper. */
	address: Schema.Union([GitRemoteUrl, GitRemoteScp, GitRemotePath]),
}) {}

/**
 * A parsed git remote address.
 *
 * @public
 */
export type GitRemoteForm = GitRemoteUrl | GitRemoteScp | GitRemotePath | GitRemoteTransport;

/** The index of the first `/`, `?` or `#` in `text`, or `text.length`. */
const authorityEnd = (text: string): number => {
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (char === "/" || char === "?" || char === "#") return index;
	}
	return text.length;
};

/** Splits `host[:port]`; a bracketed IPv6 host ends at its `]`. */
const splitHostPort = (hostport: string): { readonly host: string; readonly port: string | undefined } => {
	if (hostport.startsWith("[")) {
		const close = hostport.indexOf("]");
		if (close !== -1 && (close === hostport.length - 1 || hostport[close + 1] === ":")) {
			const host = hostport.slice(0, close + 1);
			return close === hostport.length - 1 ? { host, port: undefined } : { host, port: hostport.slice(close + 2) };
		}
		// An unclosed or trailing-junk bracket is not an IPv6 literal: keep it whole.
		return { host: hostport, port: undefined };
	}
	const colon = hostport.indexOf(":");
	return colon === -1
		? { host: hostport, port: undefined }
		: { host: hostport.slice(0, colon), port: hostport.slice(colon + 1) };
};

const parseUrl = (scheme: string, rest: string): GitRemoteUrl => {
	// Userinfo runs to the LAST `@`: a password may hold `@`, `/`, `?` or `#`,
	// and none of it may survive outside the dropped password.
	const at = rest.lastIndexOf("@");
	const userinfo = at === -1 ? undefined : rest.slice(0, at);
	const afterUserinfo = at === -1 ? rest : rest.slice(at + 1);
	const end = authorityEnd(afterUserinfo);
	const { host, port } = splitHostPort(afterUserinfo.slice(0, end));
	const colon = userinfo === undefined ? -1 : userinfo.indexOf(":");
	const user = userinfo === undefined ? undefined : colon === -1 ? userinfo : userinfo.slice(0, colon);
	return GitRemoteUrl.make({
		scheme,
		host,
		path: afterUserinfo.slice(end),
		...(user !== undefined && { user }),
		...(port !== undefined && { port }),
	});
};

/**
 * git's host_end: the index the scp host-separator search starts from. A
 * bracket at the start, or right after the first `@[`, extends the host to its
 * closing `]`; anything else starts at 0.
 */
const hostEnd = (raw: string): number => {
	const atBracket = raw.indexOf("@[");
	const start = atBracket === -1 ? 0 : atBracket + 1;
	if (raw[start] !== "[") return 0;
	const close = raw.indexOf("]", start + 1);
	return close === -1 ? 0 : close;
};

/** Parses an address that is not a transport form: URL, scp or path. Total. */
const parseAddress = (raw: string): GitRemoteUrl | GitRemoteScp | GitRemotePath => {
	const separator = raw.indexOf("://");
	if (separator !== -1) return parseUrl(raw.slice(0, separator), raw.slice(separator + 3));
	const colon = raw.indexOf(":");
	const slash = raw.indexOf("/");
	if (colon === -1 || (slash !== -1 && slash < colon)) return GitRemotePath.make({ path: raw });
	// git dies ("no path specified") when no `:` follows the bracketed host;
	// this parser falls back to the first `:`, which classification found.
	const afterBrackets = raw.indexOf(":", hostEnd(raw));
	const sep = afterBrackets === -1 ? colon : afterBrackets;
	const hostPart = raw.slice(0, sep);
	const at = hostPart.lastIndexOf("@");
	return GitRemoteScp.make({
		host: at === -1 ? hostPart : hostPart.slice(at + 1),
		path: raw.slice(sep + 1),
		...(at !== -1 && { user: hostPart.slice(0, at) }),
	});
};

const formatAddress = (remote: GitRemoteUrl | GitRemoteScp | GitRemotePath): string => {
	switch (remote._tag) {
		case "GitRemoteUrl":
			return `${remote.scheme}://${remote.user !== undefined ? `${remote.user}@` : ""}${remote.host}${
				remote.port !== undefined ? `:${remote.port}` : ""
			}${remote.path}`;
		case "GitRemoteScp":
			return `${remote.user !== undefined ? `${remote.user}@` : ""}${remote.host}:${remote.path}`;
		case "GitRemotePath":
			return remote.path;
	}
};

/** RFC 3986's scheme grammar. A URL form's `scheme` outside it is text git rejects, and may hold anything. */
const isValidScheme = (scheme: string): boolean => {
	if (scheme === "") return false;
	const first = scheme[0] ?? "";
	if (!((first >= "a" && first <= "z") || (first >= "A" && first <= "Z"))) return false;
	for (let index = 1; index < scheme.length; index++) {
		if (!isSchemeChar(scheme[index] ?? "", false)) return false;
	}
	return true;
};

/**
 * Redacts a non-URL address as ONE string, then re-parses it. Whatever could be
 * userinfo before the last `@` is masked wherever the parse put it — an scp
 * path, an scp host (`[:s3cret]:@`), a path form — and the re-parsed scp user,
 * if any, is masked too. `separated` is set for a transport's address, whose
 * `::` consumed the `:` that bounds a mistyped userinfo (`https::tok@h`): the
 * address is masked as if that `:` were still in front of it.
 *
 * The mask inserts no `://`, so the re-parse cannot turn a non-URL into a URL;
 * the URL arm is defensive.
 */
const redactAsString = (text: string, separated: boolean): GitRemoteUrl | GitRemoteScp | GitRemotePath => {
	const masked = separated ? maskUserinfoAnywhere(`:${text}`).slice(1) : maskUserinfoAnywhere(text);
	const form = parseAddress(masked);
	if (form._tag === "GitRemoteUrl") return redactAddress(form, separated);
	if (form._tag === "GitRemoteScp" && form.user !== undefined) {
		return GitRemoteScp.make({ user: REDACTED, host: form.host, path: form.path });
	}
	return form;
};

/**
 * The URL schemes a transport's address keeps when redacted. After `<transport>::`
 * the scheme is free text git hands to a helper, so `https::S3CRET://@` reads as
 * a token between two colons; only a scheme from this list is known not to be one.
 */
const KNOWN_URL_SCHEMES: ReadonlySet<string> = new Set([
	"http",
	"https",
	"ssh",
	"git",
	"file",
	"ftp",
	"ftps",
	"rsync",
	"svn",
	"git+ssh",
	"ssh+git",
	"git+https",
	"git+http",
	"git+file",
	"svn+ssh",
]);

const redactAddress = (
	remote: GitRemoteUrl | GitRemoteScp | GitRemotePath,
	inTransport = false,
): GitRemoteUrl | GitRemoteScp | GitRemotePath => {
	switch (remote._tag) {
		case "GitRemoteUrl": {
			const query = remote.path.indexOf("?");
			const path = query === -1 ? remote.path : `${remote.path.slice(0, query + 1)}${REDACTED}`;
			return GitRemoteUrl.make({
				scheme:
					isValidScheme(remote.scheme) && (!inTransport || KNOWN_URL_SCHEMES.has(remote.scheme.toLowerCase()))
						? remote.scheme
						: REDACTED,
				host: remote.host,
				path,
				...(remote.user !== undefined && { user: REDACTED }),
				...(remote.port !== undefined && { port: remote.port }),
			});
		}
		case "GitRemoteScp":
		case "GitRemotePath":
			return redactAsString(formatAddress(remote), false);
	}
};

/**
 * The canonical key of the repository a remote names: `<host>/<path>`
 * (`github.com/effected/kit`), as {@link GitRemote.identity} derives it.
 *
 * @remarks
 * A branded string, so it works as a `Map` or `HashSet` key and compares with
 * `===`. Get one from {@link GitRemote.identity}. The schema checks the brand
 * only. It does not validate the shape, so a value made or decoded from any
 * other source is not canonical just because it carries the brand.
 *
 * @public
 */
export const GitRemoteIdentity = Schema.String.pipe(Schema.brand("GitRemoteIdentity"));

/**
 * The canonical key of the repository a remote names. See the
 * {@link (GitRemoteIdentity:variable) | GitRemoteIdentity schema}.
 *
 * @public
 */
export type GitRemoteIdentity = typeof GitRemoteIdentity.Type;

/**
 * The URL schemes that name a network repository: git's own transports, plus
 * npm's `git+https` and `git+http` repository specifiers. Compared lowercased.
 */
const IDENTITY_SCHEMES: ReadonlySet<string> = new Set([
	"https",
	"http",
	"ssh",
	"git",
	"git+ssh",
	"ssh+git",
	"git+https",
	"git+http",
]);

/**
 * Forges that route repository paths case-insensitively, so `O/N` and `o/n`
 * name one repository there. Any other host keeps its path's case.
 */
const CASE_INSENSITIVE_HOSTS: ReadonlySet<string> = new Set(["github.com", "gitlab.com", "bitbucket.org"]);

/** Whether `text` holds a character no identity part may carry: whitespace, a control character, `?`, `#` or `@`. */
const hasForbiddenChar = (text: string): boolean => {
	for (const char of text) {
		if (char <= " " || char === DEL || char === "?" || char === "#" || char === "@") return true;
	}
	return false;
};

/**
 * A host is a bracketed literal with no `/` or nested bracket, or a name with
 * no `/`, `:` or bracket and no empty dot-separated label, so `.`, `..`,
 * `a..b`, `.x.com` and `x.com.` are refused.
 */
const isIdentityHost = (host: string): boolean => {
	if (host === "" || hasForbiddenChar(host) || host.includes("/")) return false;
	const bracketed = host.length > 2 && host.startsWith("[") && host.endsWith("]");
	const name = bracketed ? host.slice(1, -1) : host;
	if (name.includes("[") || name.includes("]")) return false;
	if (bracketed) return true;
	if (name.includes(":")) return false;
	for (const label of name.split(".")) {
		if (label === "") return false;
	}
	return true;
};

/** The lowercased host, a known forge's `www.` dropped. */
const canonicalHost = (host: string): string => {
	const lower = host.toLowerCase();
	return lower.startsWith("www.") && CASE_INSENSITIVE_HOSTS.has(lower.slice(4)) ? lower.slice(4) : lower;
};

/**
 * The canonical path, or `undefined` when it cannot make a clean key.
 *
 * Lenient (the default): strips leading `/`s, then trailing `/`s and `.git`
 * suffixes until neither is left, so the result is a fixed point.
 *
 * Strict: strips one leading `/` (the separator after the host), then, when
 * `trailingSlash` allows it, one trailing `/`, then one trailing `.git`, and
 * refuses instead of normalising: any empty segment (a `//`, a trailing `/`
 * left over, every trailing `/` of shorthand text) and a name that is only
 * `.git` or still ends in `.git`.
 *
 * Either way it refuses an empty result, a forbidden character, or an empty,
 * `.` or `..` segment.
 */
const canonicalPath = (raw: string, foldCase: boolean, strict: boolean, trailingSlash: boolean): string | undefined => {
	let path = foldCase ? raw.toLowerCase() : raw;
	if (strict) {
		if (path.startsWith("/")) path = path.slice(1);
		// A browser-copied URL ends in one `/`; git accepts it, and `host/o/n/` is
		// the key's own spelling plus that slash. A second one is an empty
		// segment, refused below. Shorthand gets no such grace: `owner/name/` is
		// not how a shorthand is written.
		if (trailingSlash && path.endsWith("/")) path = path.slice(0, -1);
		if (path.endsWith(".git")) path = path.slice(0, -4);
		if (path.endsWith(".git")) return undefined;
	} else {
		let start = 0;
		while (path[start] === "/") start++;
		path = path.slice(start);
		for (;;) {
			if (path.endsWith("/")) path = path.slice(0, -1);
			else if (path.endsWith(".git")) path = path.slice(0, -4);
			else break;
		}
	}
	if (path === "" || hasForbiddenChar(path)) return undefined;
	for (const segment of path.split("/")) {
		if (segment === "" || segment === "." || segment === "..") return undefined;
	}
	return path;
};

/**
 * Options for {@link GitRemote.identity} and {@link GitRemote.parseIdentity}.
 *
 * @public
 */
export interface GitRemoteIdentityOptions {
	/**
	 * Which hosts have their path lowercased. `"known-hosts"`, the default,
	 * folds only on `github.com`, `gitlab.com` and `bitbucket.org`, which route
	 * paths case-insensitively; use it to compare real remotes. `"always"` folds
	 * on every host, for a key that should not differ by case whatever the
	 * server does (a config key, say). The host is lowercased either way.
	 */
	readonly foldCase?: "known-hosts" | "always";
	/**
	 * The fewest `/`-separated path segments a key may have. An identity whose
	 * canonical path has fewer gives `none`: with `2`, `https://host/a` and
	 * `host/a` have no identity, while `host/a/b` does. Default: no minimum.
	 * It must be a non-negative integer; anything else throws a `RangeError`,
	 * since a bad value is a programming mistake, not input.
	 */
	readonly minSegments?: number;
	/**
	 * Refuse decorated text instead of normalising it. With `true`, `none` for:
	 * an empty path segment anywhere (`host//a/b`, `a/b//`), a trailing `/` on
	 * shorthand text (`owner/name/`), a name that is only `.git` (`a/.git`),
	 * and a name ending in more than one `.git` (`a/b.git.git`). One trailing
	 * `.git` is still stripped, and so is ONE trailing `/` on a URL or scp form
	 * (`https://github.com/a/b/`, `git@github.com:a/b.git/`), which git itself
	 * accepts and a browser copy carries, and on scheme-less `host/path` text
	 * (`example.com/a/b/`, `[::1]/a/b/`), the key's own spelling plus that
	 * slash; a second is an empty segment. The `/` between the host and the
	 * path is not an empty segment either (`https://host/a/b` and `host:/a/b`
	 * are clean). Default `false`, which strips every leading and trailing `/`
	 * and every trailing `.git`.
	 */
	readonly strict?: boolean;
}

/**
 * Options for {@link GitRemote.parseIdentity}.
 *
 * @public
 */
export interface GitRemoteParseIdentityOptions extends GitRemoteIdentityOptions {
	/**
	 * The host a shorthand `owner/name` names, such as `github.com`. Without
	 * it a shorthand gives `none`. It must be a valid identity host (no `/`,
	 * whitespace, `@`, `?`, `#`, or unbracketed `:`); an invalid one makes
	 * every shorthand give `none`. It is lowercased like any host.
	 */
	readonly defaultHost?: string;
}

/** Dies on a `minSegments` that is not a non-negative integer: bad wiring, never input. */
const assertOptions = (options: GitRemoteIdentityOptions | undefined): void => {
	const minSegments = options?.minSegments;
	if (minSegments !== undefined && !(Number.isInteger(minSegments) && minSegments >= 0)) {
		throw new RangeError(`GitRemote: minSegments must be a non-negative integer, got ${minSegments}`);
	}
};

/**
 * The identity of a host and a raw path under `options`. `trailingSlash` says
 * `strict` forgives one trailing `/`: true for a URL or scp form and for
 * scheme-less `host/path` text, false for shorthand. `segments`, when set, is the exact segment
 * count a shorthand path must have.
 */
const identityOf = (
	host: string,
	rawPath: string,
	options: GitRemoteIdentityOptions | undefined,
	trailingSlash: boolean,
	segments?: number,
): Option.Option<GitRemoteIdentity> => {
	if (!isIdentityHost(host)) return Option.none();
	const canonical = canonicalHost(host);
	const path = canonicalPath(
		rawPath,
		options?.foldCase === "always" || CASE_INSENSITIVE_HOSTS.has(canonical),
		options?.strict === true,
		trailingSlash,
	);
	if (path === undefined) return Option.none();
	const count = path.split("/").length;
	if ((segments !== undefined && count !== segments) || count < (options?.minSegments ?? 0)) {
		return Option.none();
	}
	return Option.some(GitRemoteIdentity.make(`${canonical}/${path}`));
};

/**
 * Whether the first segment of a scheme-less `host/path` reads as a host: it
 * holds a `.`, a `:` or a bracket. Anything else is a shorthand owner.
 */
const looksLikeHost = (segment: string): boolean =>
	segment.includes(".") || segment.includes(":") || segment.includes("[") || segment.includes("]");

/** The identity of scheme-less text: `host/path`, or a shorthand path on `defaultHost`. */
const schemelessIdentity = (
	text: string,
	options: GitRemoteParseIdentityOptions | undefined,
): Option.Option<GitRemoteIdentity> => {
	const slash = text.indexOf("/");
	const first = slash === -1 ? text : text.slice(0, slash);
	if (looksLikeHost(first)) {
		// A host with no path (`example.com`) is none, never a shorthand.
		return slash !== -1 && isIdentityHost(first) ? identityOf(first, text.slice(slash), options, true) : Option.none();
	}
	// A shorthand is exactly `owner/name`. A leading `/` is an absolute local path.
	if (first === "" || options?.defaultHost === undefined) return Option.none();
	return identityOf(options.defaultHost, text, options, false, 2);
};

/**
 * Options for {@link GitRemote.sameLocal}.
 *
 * @public
 */
export interface GitRemoteLocalOptions {
	/**
	 * The directory a relative local path is resolved against: for a remote read
	 * from a repository's config, that repository's working directory, which is
	 * where git resolves it. Default: the process working directory, as
	 * `Path.resolve` reads it; a relative `base` is resolved against it, and the
	 * base itself is normalized lexically.
	 */
	readonly base?: string;
	/**
	 * The home directory a `~` or `~/...` path is expanded against, as git
	 * expands it (from `HOME`). Without it a `~` remote names no directory
	 * here, so it is never the same as another remote.
	 */
	readonly home?: string;
}

/**
 * Options for {@link GitRemote.resolveLocalPath}.
 *
 * @public
 */
export interface GitRemoteResolveOptions {
	/**
	 * The directory a relative local path is resolved against: for a remote read
	 * from a repository's config, that repository's work tree root, where git
	 * resolves it. Pass an absolute path; the result is only as absolute as it.
	 */
	readonly base: string;
	/**
	 * The home directory a `~` or `~/...` path is expanded against, as git
	 * expands it (from `HOME`). Without it a `~` path resolves to `none`.
	 */
	readonly home?: string;
}

/** `local` joined under `dir` textually, keeping every `..`: no lexical collapse, so a link resolves as git sees it. */
const joinUnder = (dir: string, local: string): string => `${dir.endsWith("/") ? dir : `${dir}/`}${local}`;

/**
 * A local path made absolute as git opens it: `~` and `~/...` expanded against
 * `home`, a relative path joined under `base`, an absolute one kept. `none` for
 * `~user/...` (git reads the user database) and for `~` with no `home`.
 */
const resolveLocal = (local: string, base: string, home: string | undefined): Option.Option<string> => {
	if (local.startsWith("~")) {
		if (home === undefined || (local !== "~" && !local.startsWith("~/"))) return Option.none();
		return Option.some(local === "~" ? home : joinUnder(home, local.slice(2)));
	}
	return Option.some(local.startsWith("/") ? local : joinUnder(base, local));
};

/**
 * What `GitRemote.credentials` found in a remote address held as text: each
 * position that can carry a credential, read before any of it is dropped.
 *
 * @public
 */
export interface GitRemoteCredentials {
	/**
	 * The user of a URL or scp form, verbatim (before a URL's password `:`).
	 * Absent when the address names none. A token used as the user
	 * (`https://ghp_x@github.com/...`) is here as written.
	 */
	readonly user?: string;
	/**
	 * Whether `user` is present and may be a secret: `true` for every scheme
	 * but the ssh family, where the user is a login name (`git@github.com:o/n`,
	 * `ssh://git@host/...`, `git+ssh://` and `ssh+git://`, the scheme compared
	 * lowercased). On `https`, `http`, `git`, `file` or any other scheme a user
	 * is how a token is written into a URL, so it counts.
	 */
	readonly userIsSecret: boolean;
	/**
	 * Whether a URL form's userinfo holds a `:`, so a password field, however
	 * short (`https://u:@h/r` counts). `GitRemote.parse` never retains the
	 * password itself; this is the only place its presence is reported.
	 */
	readonly hasPassword: boolean;
	/** A URL form's query, between `?` and `#` (or the end), without the `?`; absent when there is no `?` before any `#`. */
	readonly query?: string;
	/** A URL form's fragment, after the first `#`, without it; absent when there is no `#`. */
	readonly fragment?: string;
	/**
	 * Whether the address holds userinfo-shaped text git does not read as
	 * userinfo, which `GitRemote.redact` masks anyway: git's reading of
	 * `u:s3cret@host:repo` as host `u`, a mistyped URL (`https:/u:tok@h/r`,
	 * `//u:tok@h/r`, `https::tok@h`), or text before a late `://` holding an
	 * `@` (`u:pw@h://x`).
	 */
	readonly strayUserinfo: boolean;
	/**
	 * Whether any of the above is set: a secret-capable `user`, a password, a
	 * query, a fragment, or stray userinfo. The question "may this address be
	 * committed to a file" answers `false` exactly when this is `true`.
	 */
	readonly hasCredential: boolean;
}

/** The URL schemes whose user is a login name rather than a credential. Compared lowercased. */
const SSH_SCHEMES: ReadonlySet<string> = new Set(["ssh", "git+ssh", "ssh+git"]);

/** The query and fragment of a URL form's path: a `?` after the first `#` is part of the fragment. */
const queryAndFragment = (path: string): { readonly query?: string; readonly fragment?: string } => {
	const hash = path.indexOf("#");
	const question = path.indexOf("?");
	const hasQuery = question !== -1 && (hash === -1 || question < hash);
	return {
		...(hasQuery && { query: path.slice(question + 1, hash === -1 ? undefined : hash) }),
		...(hash !== -1 && { fragment: path.slice(hash + 1) }),
	};
};

/** The credentials of one address that is not a transport form, from its raw text and its parse. */
const addressCredentials = (
	raw: string,
	address: GitRemoteUrl | GitRemoteScp | GitRemotePath,
	separated: boolean,
): GitRemoteCredentials => {
	let user: string | undefined;
	let userIsSecret = false;
	let hasPassword = false;
	let strayUserinfo: boolean;
	let extra: { readonly query?: string; readonly fragment?: string } = {};
	switch (address._tag) {
		case "GitRemoteUrl": {
			user = address.user;
			userIsSecret = user !== undefined && !SSH_SCHEMES.has(address.scheme.toLowerCase());
			// The parse split userinfo at the LAST `@` after `://`; its first `:` starts the dropped password.
			const rest = raw.slice(raw.indexOf("://") + 3);
			const at = rest.lastIndexOf("@");
			hasPassword = at !== -1 && rest.slice(0, at).includes(":");
			strayUserinfo = address.scheme.includes("@");
			extra = queryAndFragment(address.path);
			break;
		}
		case "GitRemoteScp":
		case "GitRemotePath": {
			user = address._tag === "GitRemoteScp" ? address.user : undefined;
			// The same form-independent backstop `redact` applies, a transport's `::` standing in for the `:`.
			strayUserinfo = separated ? maskUserinfoAnywhere(`:${raw}`) !== `:${raw}` : maskUserinfoAnywhere(raw) !== raw;
			break;
		}
	}
	return {
		...(user !== undefined && { user }),
		userIsSecret,
		hasPassword,
		...extra,
		strayUserinfo,
		hasCredential:
			userIsSecret || hasPassword || extra.query !== undefined || extra.fragment !== undefined || strayUserinfo,
	};
};

/** Whether `char` is one hexadecimal digit. */
const isHexDigit = (char: string | undefined): boolean =>
	char !== undefined && ((char >= "0" && char <= "9") || (char >= "a" && char <= "f") || (char >= "A" && char <= "F"));

/**
 * git's url_decode over a `file://` path: each `%HH` becomes its byte, a `%`
 * not followed by two hex digits stays, and the bytes are read as UTF-8 (an
 * invalid sequence becomes U+FFFD). Linear.
 */
const percentDecode = (text: string): string => {
	if (!text.includes("%")) return text;
	const encoder = new TextEncoder();
	const bytes: Array<number> = [];
	// A loop, not `push(...)`: spreading a long literal run would exceed the argument limit.
	const pushLiteral = (literal: string): void => {
		for (const byte of encoder.encode(literal)) bytes.push(byte);
	};
	let literalStart = 0;
	for (let index = 0; index < text.length; index++) {
		if (text[index] === "%" && isHexDigit(text[index + 1]) && isHexDigit(text[index + 2])) {
			pushLiteral(text.slice(literalStart, index));
			bytes.push(Number.parseInt(text.slice(index + 1, index + 3), 16));
			index += 2;
			literalStart = index + 1;
		}
	}
	pushLiteral(text.slice(literalStart));
	return new TextDecoder().decode(Uint8Array.from(bytes));
};

/**
 * One whitespace- or quote-delimited token of free text, redacted: a URL (bare
 * or behind `<transport>::`) that carries userinfo or a query goes through
 * {@link GitRemote.redact}; anything else through the form-independent
 * userinfo backstop, which leaves a token with no credential shape untouched.
 */
const redactToken = (token: string): string => {
	const parsed = GitRemote.parse(token);
	if (Option.isSome(parsed)) {
		const remote = parsed.value;
		const address = remote._tag === "GitRemoteTransport" ? remote.address : remote;
		if (address._tag === "GitRemoteUrl" && (address.user !== undefined || address.path.includes("?"))) {
			return GitRemote.format(GitRemote.redact(remote));
		}
	}
	return maskUserinfoAnywhere(token);
};

/**
 * The real path of `absolute`, or, when it does not exist, the real path of
 * its nearest existing ancestor with the rest joined lexically. Fails only on a
 * failure that is not `NotFound`.
 */
const realOrLexical = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	absolute: string,
): Effect.Effect<string, PlatformError.PlatformError> =>
	fs.realPath(absolute).pipe(
		Effect.catchIf(
			(error) => error.reason._tag === "NotFound",
			() => {
				const parent = path.dirname(absolute);
				return parent === absolute
					? Effect.succeed(path.normalize(absolute))
					: Effect.map(realOrLexical(fs, path, parent), (real) => path.join(real, path.basename(absolute)));
			},
		),
	);

/**
 * Git remote addresses: parse into verbatim parts, render back, redact for
 * logging.
 *
 * @remarks
 * The credential contract is exact: **a URL's password is never retained**,
 * in any form (a transport form's address included). Credentials in other
 * positions ARE retained, because the parts are verbatim: a token used as the
 * URL user, a token in a query string, and anything git itself reads as an
 * scp path. Pass a parsed remote through {@link GitRemote.redact} before
 * logging or annotating it.
 *
 * For any input whose URL userinfo carries no password,
 * `GitRemote.format(parse(raw))` is `raw` again.
 *
 * @example
 * ```ts
 * import { GitRemote } from "@effected/git";
 * import { Option } from "effect";
 *
 * const remote = GitRemote.parse("git@github.com:effected/kit.git");
 * // Option.some(GitRemoteScp { user: "git", host: "github.com", path: "effected/kit.git" })
 * const path = Option.map(remote, GitRemote.repositoryPath); // Option.some("effected/kit")
 * ```
 *
 * @public
 */
export class GitRemote {
	private constructor() {}

	/**
	 * Parses a remote address into its form and verbatim parts.
	 *
	 * @remarks
	 * Total: `Option.none` only for a blank string.
	 *
	 * **The input is not trimmed, so trim it first** when it did not come from
	 * git. Whitespace is part of the address to git as well: probed against
	 * git 2.56, `git clone " https://h/o/n"` fails with
	 * `protocol ' https' is not supported`, and `"file:///srv/r "` names a
	 * path ending in a space.
	 * Parsing a padded address therefore reports what git would do with it:
	 * `" https://h/o/n.git "` is a URL with scheme `" https"`, and its
	 * `repositoryPath` is `"o/n.git "`. Trimming here would report a remote git
	 * cannot reach, or a different repository, as valid. Values read through
	 * git need nothing: `Git.remoteUrl` trims git's output, and git's config
	 * format (`Git.configGet`, `GitConfig`, `Gitmodules`) drops the whitespace
	 * around an unquoted value. A value from anywhere else (a hand-rolled
	 * reader, user input, a JSON file) is the caller's to trim.
	 *
	 * Classification follows git: `<transport>::` first, then any
	 * `://` (a URL), then a `:` before any `/` (the scp form, so `github:o/n`
	 * is scp with host `github` and `C:/repo` is scp with host `C`), else a
	 * path.
	 */
	static parse(raw: string): Option.Option<GitRemoteForm> {
		if (raw.trim() === "") return Option.none();
		const run = schemeRunLength(raw);
		if (run > 0 && raw.startsWith("::", run)) {
			return Option.some(
				GitRemoteTransport.make({ transport: raw.slice(0, run), address: parseAddress(raw.slice(run + 2)) }),
			);
		}
		return Option.some(parseAddress(raw));
	}

	/**
	 * Renders a parsed remote back to an address. The inverse of
	 * {@link GitRemote.parse}, except that a URL's password is gone.
	 */
	static format(remote: GitRemoteForm): string {
		return remote._tag === "GitRemoteTransport"
			? `${remote.transport}::${formatAddress(remote.address)}`
			: formatAddress(remote);
	}

	/**
	 * The remote with every position that can hold a credential masked, for
	 * logging. Each of these becomes `<redacted>`:
	 *
	 * - a URL's or scp form's `user`;
	 * - a URL's query, from `?` to the end of the path, fragment included;
	 * - a URL `scheme` outside RFC 3986's grammar
	 *   (`[A-Za-z][A-Za-z0-9+.-]*`): text before a late `://`, such as the
	 *   `u:pw@h` of `u:pw@h://x`, which git rejects as a protocol anyway;
	 * - in an scp or path form, whatever could be userinfo before the LAST
	 *   `@` — from the first `//` run, or from the first `:` and the `:`/`/`
	 *   run after it — wherever the parse put it: the scp path of git's
	 *   reading of `u:s3cret@host:repo` (becomes `u:<redacted>@host:repo`), a
	 *   bracketed scp host, or a path. The redacted text is re-parsed, so the
	 *   result's form can differ from the input's. This also masks a mistyped
	 *   credential URL that does not parse as a URL: `https:://u:tok@h/r`,
	 *   `https:/u:tok@h/r`, `//u:tok@h/r`;
	 * - a transport's URL scheme unless it is a well-known one (`https`, `ssh`,
	 *   `git+ssh`, ...), since after `::` it is free text (`https::S3CRET://@`);
	 * - a transport's non-URL address the same way, its `::` standing in for
	 *   the `:` (`https::tok@h` becomes `https::<redacted>@h`).
	 *
	 * @remarks
	 * Conservative by design: the last three rules over-mask a legitimate scheme
	 * or scp path of those shapes. They change only what is logged; `parse`
	 * stays faithful to git. Valid
	 * schemes, hosts and ports are kept, so the redacted form still says where
	 * the remote is.
	 */
	static redact(remote: GitRemoteForm): GitRemoteForm {
		if (remote._tag !== "GitRemoteTransport") return redactAddress(remote);
		const address =
			remote.address._tag === "GitRemoteUrl"
				? redactAddress(remote.address, true)
				: redactAsString(formatAddress(remote.address), true);
		return GitRemoteTransport.make({ transport: remote.transport, address });
	}

	/**
	 * Masks every credential in a remote address held as text, or in free text
	 * that holds remote addresses (a log line, an error message, git's own
	 * stderr), for logging.
	 *
	 * @remarks
	 * The text is split on whitespace and quotes (`'`, `"`, a backtick), and each
	 * token is redacted on its own; the delimiters are kept, so prose stays
	 * readable. A token that parses as a URL (bare or behind `<transport>::`)
	 * and carries userinfo or a query is rendered back through
	 * {@link GitRemote.redact}: the password dropped, the user and the query
	 * masked. Every other token goes through the same form-independent backstop
	 * `redact` applies to the scp and path forms, so a mistyped credential URL
	 * (`https:/u:tok@h/r`, `//u:tok@h/r`) is masked too. A token with no `@` and
	 * no `?`, a credential-free URL and a plain `git@host:path` are untouched.
	 *
	 * The limits come from the tokenizing. A password holding a space or a quote
	 * is split across tokens and only its first part is masked; a URL is written
	 * with such characters percent-encoded, so a well-formed one never is.
	 * Text glued to a URL's front (`(https://u:p@h/r)`) becomes part of its
	 * scheme, which `redact` then masks as invalid: over-masked, never leaked.
	 *
	 * The same tokenizer and backstop scrub the stderr every `GitCommandError`
	 * carries, so text redacted here reads like the package's own errors.
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 *
	 * console.log(GitRemote.redactText("fetch https://u:s3cret@github.com/o/r.git?token=abc failed"));
	 * // => fetch https://<redacted>@github.com/o/r.git?<redacted> failed
	 * console.log(GitRemote.redactText("git@github.com:o/r.git"));
	 * // => git@github.com:o/r.git
	 * ```
	 */
	static redactText(text: string): string {
		return text.includes("@") || text.includes("?") ? mapTextTokens(text, redactToken) : text;
	}

	/**
	 * The filesystem path a local remote names, as git reads it: a path form's
	 * path verbatim, or a `file://` URL's path percent-decoded. `none` for every
	 * other remote, a transport form included.
	 *
	 * @remarks
	 * git 2.56 reads `file://` URLs this way (probed): the scheme must be
	 * lowercase `file` (`FILE://` is a remote helper's name to git), the host is
	 * ignored (`file://anything/srv/r` opens `/srv/r`), and the path is
	 * percent-decoded (`file:///srv/a%20b` opens `/srv/a b`). A `file://` URL
	 * with no path gives `none`. The path is not resolved: a relative path form
	 * stays relative, and nothing here touches the filesystem.
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 * import { Option } from "effect";
	 *
	 * Option.flatMap(GitRemote.parse("file:///srv/a%20b.git"), GitRemote.localPath);
	 * // Option.some("/srv/a b.git")
	 * Option.flatMap(GitRemote.parse("../sibling.git"), GitRemote.localPath);
	 * // Option.some("../sibling.git")
	 * Option.flatMap(GitRemote.parse("git@github.com:o/n.git"), GitRemote.localPath);
	 * // Option.none()
	 * ```
	 */
	static localPath(remote: GitRemoteForm): Option.Option<string> {
		switch (remote._tag) {
			case "GitRemotePath":
				return Option.some(remote.path);
			case "GitRemoteUrl":
				return remote.scheme === "file" && remote.path !== "" ? Option.some(percentDecode(remote.path)) : Option.none();
			default:
				return Option.none();
		}
	}

	/**
	 * The directory a local remote names, made absolute the way git opens it:
	 * {@link GitRemote.localPath}, then `~` or `~/...` expanded against
	 * `options.home`, and a relative path (`./sibling.git`, `../r.git`,
	 * `owner/name`) joined under `options.base`. `none` for a remote that is not
	 * local, for `~user/...`, and for a `~` path with no `home`.
	 *
	 * @remarks
	 * Pure: nothing here touches the filesystem. The join is textual and keeps
	 * every `..`, because git opens the path through the filesystem and a `..`
	 * after a symbolic link climbs from the link's target, not its parent; for
	 * a comparison that follows links, use {@link GitRemote.sameLocal}. git
	 * resolves a relative remote against the directory it runs in, which for a
	 * remote read from a repository's config is its work tree root, so pass
	 * that as `base`. git also expands `~/` in a local path through `HOME`
	 * (probed, git 2.56: `git ls-remote '~/repo'` opens `$HOME/repo`). It
	 * tries a `.git` suffix when it opens the result, and this does not.
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 * import { Option } from "effect";
	 *
	 * const at = (raw: string) =>
	 *   Option.flatMap(GitRemote.parse(raw), (remote) =>
	 *     GitRemote.resolveLocalPath(remote, { base: "/work/site", home: "/home/me" }),
	 *   );
	 * at("../docs.git"); // Option.some("/work/site/../docs.git")
	 * at("~/src/docs.git"); // Option.some("/home/me/src/docs.git")
	 * at("file:///srv/docs.git"); // Option.some("/srv/docs.git")
	 * at("git@github.com:o/docs.git"); // Option.none()
	 * ```
	 */
	static resolveLocalPath(remote: GitRemoteForm, options: GitRemoteResolveOptions): Option.Option<string> {
		return Option.flatMap(GitRemote.localPath(remote), (local) => resolveLocal(local, options.base, options.home));
	}

	/**
	 * Whether two local remotes name one directory on disk: both have a
	 * {@link GitRemote.localPath}, and the two resolve to one real path.
	 *
	 * @remarks
	 * The local counterpart of {@link GitRemote.equals}, which answers `false`
	 * for every local remote because spelling says nothing about which
	 * directory a path names: `../r.git`, `/srv/r.git/` and `file:///srv/r.git`
	 * can all be one repository, and `/link/r.git` can be `/srv/r.git` through
	 * a symbolic link.
	 *
	 * Each path is made absolute as {@link GitRemote.resolveLocalPath} makes it,
	 * against `options.base` (default: the process working directory) and
	 * `options.home` (a `~` path with no `home` names no directory, so the
	 * answer is `false`), and resolved with `FileSystem.realPath`, which follows
	 * every link. A path that does not exist (a remote not created yet, a
	 * dangling link) falls back to the real path of its nearest existing
	 * ancestor with the missing rest joined lexically, so `..` in that rest is
	 * collapsed by spelling, not through the filesystem. With nothing on disk
	 * at all the comparison is purely lexical.
	 *
	 * `false`, without touching the filesystem, when either remote is not
	 * local. It compares directories, not repositories: git also tries a
	 * `.git` suffix when it opens a local path (`/srv/r` can open `/srv/r.git`),
	 * and this does not, so `/srv/r` and `/srv/r.git` differ here. Case is
	 * compared exactly, so on a case-insensitive filesystem two spellings that
	 * differ only in case may differ here, as `realPath` reports them.
	 *
	 * Fails with the `PlatformError` of a resolution that fails for any reason
	 * but `NotFound` (a permission refusal, a component that is a file).
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Effect, Option } from "effect";
	 *
	 * const same = GitRemote.sameLocal(
	 *   Option.getOrThrow(GitRemote.parse("file:///srv/r.git")),
	 *   Option.getOrThrow(GitRemote.parse("../r.git")),
	 *   { base: "/srv/work" },
	 * ).pipe(Effect.provide(NodeServices.layer));
	 * ```
	 */
	static readonly sameLocal: (
		self: GitRemoteForm,
		that: GitRemoteForm,
		options?: GitRemoteLocalOptions,
	) => Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.git.GitRemote.sameLocal",
	)(function* (self: GitRemoteForm, that: GitRemoteForm, options?: GitRemoteLocalOptions) {
		if (Option.isNone(GitRemote.localPath(self)) || Option.isNone(GitRemote.localPath(that))) return false;
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		// A relative base is itself resolved against the process working directory. The join below is
		// `resolveLocalPath`'s textual one, not `path.join`/`resolve`, which collapse `..` lexically: `realPath` must
		// see `link/..` and resolve it physically.
		const resolved = {
			base: path.resolve(options?.base ?? "."),
			...(options?.home === undefined ? {} : { home: options.home }),
		};
		const left = GitRemote.resolveLocalPath(self, resolved);
		const right = GitRemote.resolveLocalPath(that, resolved);
		if (Option.isNone(left) || Option.isNone(right)) return false;
		const real = yield* Effect.all([realOrLexical(fs, path, left.value), realOrLexical(fs, path, right.value)]);
		return real[0] === real[1];
	}, SpanSeal.seal);

	/**
	 * The repository path a remote names: the path with, in order, a URL's
	 * leading `/`, one trailing `/` and one trailing `.git` removed. `o/n` for
	 * both `https://github.com/o/n.git/` and `git@host:o/n.git`; a path-form
	 * remote keeps its leading `/` (`/srv/r.git` gives `/srv/r`). A transport
	 * form answers for its address.
	 *
	 * @remarks
	 * A convenience for display and matching. It is NOT a canonical key — case
	 * is untouched and the host is not included. Use
	 * {@link GitRemote.identity} for a key.
	 */
	static repositoryPath(remote: GitRemoteForm): string {
		const address = remote._tag === "GitRemoteTransport" ? remote.address : remote;
		let path = address.path;
		if (address._tag === "GitRemoteUrl" && path.startsWith("/")) path = path.slice(1);
		if (path.endsWith("/")) path = path.slice(0, -1);
		if (path.endsWith(".git")) path = path.slice(0, -4);
		return path;
	}

	/**
	 * The canonical key of the repository a network remote names,
	 * `<host>/<path>`. The HTTPS, ssh-URL and scp forms of one repository give
	 * one key: `https://github.com/O/N.git/`, `ssh://git@github.com:22/o/n` and
	 * `git@github.com:o/n.git` all give `github.com/o/n`.
	 *
	 * @remarks
	 * Only the host and the path are kept. The rules:
	 *
	 * - **Scheme.** A URL form needs a network scheme, compared lowercased:
	 *   `https`, `http`, `ssh`, `git`, `git+ssh` and `ssh+git`, plus npm's
	 *   `git+https` and `git+http`. Any other scheme (`file`, a helper's own) gives
	 *   `none`. An scp form is always a network remote.
	 * - **Host.** Always lowercased. Dropping `www.` is safe only where it is
	 *   known to name the same server, so it is dropped only before
	 *   `github.com`, `gitlab.com` and `bitbucket.org`. It stays on every other
	 *   host. An IPv6 literal keeps its brackets.
	 * - **Port and userinfo.** Both are dropped. A port says how to reach a
	 *   server, not which repository it holds. A self-hosted forge often serves
	 *   ssh on a non-standard port and HTTPS on 443, and those forms must match.
	 *   Dropping the user (`git@`, a token) also keeps credentials out of the
	 *   key.
	 * - **Path.** Leading `/`s are stripped, then trailing `/`s and `.git`
	 *   suffixes until neither is left. Stripping every `.git`, not just one, is
	 *   deliberate: it keeps a key a fixed point, since a key `h/b.git` fed back
	 *   in would lose its `.git` again. `strict: true` refuses such text
	 *   instead (see `GitRemoteIdentityOptions.strict`). By default the path is lowercased
	 *   only on `github.com`, `gitlab.com` and `bitbucket.org`, which route
	 *   paths case-insensitively, and every other host keeps the path's case
	 *   exactly; `foldCase: "always"` lowercases it on every host.
	 *   Percent-encoding is not decoded.
	 * - **Transport.** A transport form answers for its address.
	 *
	 * Stripping the leading `/` makes `ssh://host/srv/r.git` and
	 * `host:/srv/r.git` one key. The cost, accepted by design: it also gives
	 * that key to `host:srv/r.git`, which ssh resolves relative to the login's
	 * home directory. Forges draw no such distinction.
	 *
	 * The result is `none` for a remote that names no network repository, or
	 * one whose parts cannot make a clean key:
	 *
	 * - a path form, or a URL whose scheme is not on the list;
	 * - an empty host, or a host holding `/`, an unbracketed `:`, or a bracket
	 *   other than an outer `[...]` pair;
	 * - an unbracketed host with an empty dot-separated label (`.`, `a..b`,
	 *   `.x.com`, `x.com.`), so every key a URL gives feeds back into
	 *   {@link GitRemote.parseIdentity} as the same key;
	 * - a host or path holding whitespace, a control character, `?`, `#` or `@`,
	 *   so a query, a fragment or an scp form's password text (git reads
	 *   `u:s3cret@h:r` as host `u`, path `s3cret@h:r`) never reaches the key;
	 * - a path that is empty, or has an empty, `.` or `..` segment once
	 *   stripped;
	 * - a path with fewer segments than `minSegments`;
	 * - under `strict`, a path with an empty segment (`//` anywhere, or more
	 *   than one trailing `/`), a name that is only `.git`, or a name ending in
	 *   more than one `.git`; one trailing `/` is accepted on these forms.
	 *
	 * With neither option set the result is what it has always been.
	 *
	 * The key is idempotent. `https://<key>` and the scp form `<host>:<path>`
	 * both give the key back under the same options.
	 *
	 * A form only: shorthand (`owner/name`) and scheme-less `host/path` text,
	 * which git reads as local paths, take {@link GitRemote.parseIdentity}.
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 * import { Option } from "effect";
	 *
	 * Option.flatMap(GitRemote.parse("git@github.com:Effected/Kit.git"), GitRemote.identity);
	 * // Option.some("github.com/effected/kit")
	 * Option.flatMap(GitRemote.parse("https://git.example.com/Team/Repo"), GitRemote.identity);
	 * // Option.some("git.example.com/Team/Repo")
	 * ```
	 */
	static identity(remote: GitRemoteForm, options?: GitRemoteIdentityOptions): Option.Option<GitRemoteIdentity> {
		assertOptions(options);
		const address = remote._tag === "GitRemoteTransport" ? remote.address : remote;
		switch (address._tag) {
			case "GitRemoteUrl":
				return IDENTITY_SCHEMES.has(address.scheme.toLowerCase())
					? identityOf(address.host, address.path, options, true)
					: Option.none();
			case "GitRemoteScp":
				return identityOf(address.host, address.path, options, true);
			case "GitRemotePath":
				return Option.none();
		}
	}

	/**
	 * The canonical key of the repository a piece of text names: a git remote,
	 * or one of the two forms a repository is written in config files that git
	 * itself does not accept as a network remote.
	 *
	 * @remarks
	 * Three readings, in order:
	 *
	 * 1. **Bracketed scheme-less.** Text starting `[...]/` is a bracketed host
	 *    and a path (`[::1]/a/b`), the form an IPv6 key has. git would read it
	 *    as an scp form with a mangled host.
	 * 2. **A git remote.** Anything {@link GitRemote.parse} reads as a URL, scp
	 *    or transport form gives exactly what {@link GitRemote.identity} gives
	 *    for it, with the same `foldCase`.
	 * 3. **Scheme-less text** — what `parse` reads as a path form. The first
	 *    `/`-separated segment decides: one holding a `.`, a `:` or a bracket is
	 *    a host (`github.com/o/n`, `example.com/g/r`); anything else is shorthand
	 *    on `defaultHost`, and shorthand means exactly `owner/name`: two segments
	 *    once stripped, so `a`, `a/b/c` and `localhost/o/n` give `none`. Without
	 *    a `defaultHost` every shorthand gives `none`. A host-looking segment that
	 *    is not a clean host (`.`, `..`, `a..b`, or one holding a forbidden
	 *    character) gives `none`; it never falls back to shorthand. Text
	 *    starting with `/` is a local path and gives `none`.
	 *
	 * The rule has a known blind spot: a dotless host (`localhost`, an intranet
	 * name) written scheme-less reads as a shorthand owner, so `localhost/o`
	 * with `defaultHost: "github.com"` is `github.com/localhost/o` (and
	 * `localhost/o/n` is `none`). Write such a host as a URL.
	 *
	 * Every rule of {@link GitRemote.identity} applies to the host and path of
	 * every reading: lowercased host, `www.` dropped before a known forge,
	 * stripped `/`s and `.git` suffixes, `minSegments`, `strict`, and `none` for
	 * whitespace, a control character, `?`, `#`, `@`, or an empty, `.` or `..`
	 * segment. The input is not trimmed. Under `strict`, one trailing `/` is
	 * forgiven on a git remote (reading 2, `https://github.com/a/b/`) and on
	 * scheme-less `host/path` text (readings 1 and 3, `example.com/a/b/`,
	 * `[::1]/a/b/`), never on shorthand (`owner/name/`), and never a second one.
	 *
	 * Round trip: for a key whose host holds a `.` or is bracketed,
	 * `parseIdentity(key, options)` gives the key back under the same options.
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 *
	 * GitRemote.parseIdentity("Owner/Name", { defaultHost: "github.com" });
	 * // Option.some("github.com/owner/name")
	 * GitRemote.parseIdentity("a/b/c", { defaultHost: "github.com" });
	 * // Option.none()
	 * GitRemote.parseIdentity("owner/name/", { defaultHost: "github.com", strict: true });
	 * // Option.none()
	 * GitRemote.parseIdentity("https://github.com/Owner/Name/", { strict: true });
	 * // Option.some("github.com/owner/name")
	 * GitRemote.parseIdentity("example.com/Foo/Bar", { foldCase: "always" });
	 * // Option.some("example.com/foo/bar")
	 * GitRemote.parseIdentity("https://Example.com/Foo/Bar.git");
	 * // Option.some("example.com/Foo/Bar")
	 * ```
	 */
	static parseIdentity(text: string, options?: GitRemoteParseIdentityOptions): Option.Option<GitRemoteIdentity> {
		assertOptions(options);
		if (text.startsWith("[")) {
			const close = text.indexOf("]");
			if (close !== -1 && text[close + 1] === "/") {
				return isIdentityHost(text.slice(0, close + 1))
					? identityOf(text.slice(0, close + 1), text.slice(close + 1), options, true)
					: Option.none();
			}
		}
		const form = GitRemote.parse(text);
		if (Option.isNone(form)) return Option.none();
		return form.value._tag === "GitRemotePath"
			? schemelessIdentity(text, options)
			: GitRemote.identity(form.value, options);
	}

	/**
	 * Every position of a remote address, held as text, that can carry a
	 * credential, as a {@link GitRemoteCredentials}: the user and whether it
	 * may be a secret for the scheme, whether a password is present (which
	 * {@link GitRemote.parse} drops), a URL's query and fragment, and
	 * userinfo-shaped text git does not read as userinfo. `hasCredential` sums
	 * them up.
	 *
	 * @remarks
	 * Text, not a parsed form, because the form has already lost the password.
	 * Pure and total: blank text carries nothing. The input is not trimmed, as
	 * for `parse`. A transport form answers for its address.
	 *
	 * The ssh-family rule exists because `git@github.com:o/n` is how every ssh
	 * remote is written: refusing it as a credential would refuse every ssh
	 * address. A password on an ssh URL still counts. An scp or path form has
	 * no query or fragment: git reads `?` and `#` there literally.
	 *
	 * The check a tool needs before committing a remote to a file is
	 * `hasCredential`; comparing `format(parse(text))` with the text catches a
	 * password only.
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 *
	 * console.log(GitRemote.credentials("git@github.com:o/n.git").hasCredential);
	 * // => false
	 * console.log(GitRemote.credentials("https://x-access-token:ghs_1@github.com/o/n").hasPassword);
	 * // => true
	 * console.log(GitRemote.credentials("https://github.com/o/n.git?token=abc").query);
	 * // => token=abc
	 * ```
	 */
	static credentials(text: string): GitRemoteCredentials {
		const form = GitRemote.parse(text);
		if (Option.isNone(form)) {
			return { userIsSecret: false, hasPassword: false, strayUserinfo: false, hasCredential: false };
		}
		const remote = form.value;
		return remote._tag === "GitRemoteTransport"
			? addressCredentials(text.slice(remote.transport.length + 2), remote.address, true)
			: addressCredentials(text, remote, false);
	}

	/**
	 * Whether two remote addresses, held as text, name one repository: both
	 * have a {@link GitRemote.parseIdentity} under `options` and the two keys
	 * are equal. `https://h/o/n`, `https://h/o/n.git`, `git@h:o/n` and
	 * `ssh://git@h:2222/o/n/` are one repository; with
	 * `defaultHost: "github.com"`, so is the shorthand `o/n` of
	 * `git@github.com:o/n`.
	 *
	 * @remarks
	 * The text counterpart of {@link GitRemote.equals}, for a rule such as
	 * "origin must be the configured repository", where the configured value is
	 * text and may be shorthand. Every rule of `parseIdentity` applies to both
	 * sides under the same `options`: the host lowercased, `www.` dropped
	 * before a known forge, the path folded on `github.com`, `gitlab.com` and
	 * `bitbucket.org`, the port and user dropped, and `strict` refusing
	 * decorated text.
	 *
	 * A local remote (a path, a `file://` URL, `../r.git`) has no identity, so
	 * it is the same as nothing, itself included: whether two local paths name
	 * one directory needs the filesystem, and is {@link GitRemote.sameLocal}'s
	 * question. Text that is blank, or shorthand with no `defaultHost`, is the
	 * same as nothing too.
	 *
	 * @example
	 * ```ts
	 * import { GitRemote } from "@effected/git";
	 *
	 * console.log(GitRemote.sameRepository("https://github.com/o/n", "git@github.com:O/N.git"));
	 * // => true
	 * console.log(GitRemote.sameRepository("o/n", "https://github.com/o/n.git", { defaultHost: "github.com" }));
	 * // => true
	 * console.log(GitRemote.sameRepository("/srv/r.git", "/srv/r.git"));
	 * // => false
	 * ```
	 */
	static readonly sameRepository: {
		(that: string, options?: GitRemoteParseIdentityOptions): (self: string) => boolean;
		(self: string, that: string, options?: GitRemoteParseIdentityOptions): boolean;
	} = dual(
		(args) => typeof args[1] === "string",
		(self: string, that: string, options?: GitRemoteParseIdentityOptions): boolean => {
			const left = GitRemote.parseIdentity(self, options);
			const right = GitRemote.parseIdentity(that, options);
			return Option.isSome(left) && Option.isSome(right) && left.value === right.value;
		},
	);

	/**
	 * Whether two remotes name one repository: both have a
	 * {@link GitRemote.identity} and the two keys are equal.
	 *
	 * @remarks
	 * This is not an equivalence relation. A remote with no identity (a local
	 * path, a `file://` URL) equals nothing, not even itself, because nothing
	 * says which repository it names. To compare two local paths by the
	 * directory they name, use {@link GitRemote.sameLocal}; to compare the
	 * repositories themselves, `Git.treeIdentity`.
	 */
	static readonly equals: {
		(that: GitRemoteForm): (self: GitRemoteForm) => boolean;
		(self: GitRemoteForm, that: GitRemoteForm): boolean;
	} = dual(2, (self: GitRemoteForm, that: GitRemoteForm): boolean => {
		const left = GitRemote.identity(self);
		const right = GitRemote.identity(that);
		return Option.isSome(left) && Option.isSome(right) && left.value === right.value;
	});
}
