import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { nerfDartKeys } from "./internal/nerfDartKeys.js";
import type { RegistryTarget } from "./NpmRegistry.js";
import { DEFAULT_REGISTRY } from "./NpmRegistry.js";
import { parseNpmrcLines } from "./Npmrc.js";
import type { RegistryCredential } from "./RegistryCredential.js";
import { basicCredentialFromPairResult } from "./RegistryCredential.js";

/**
 * An npm configuration could not be loaded.
 *
 * @remarks
 * `reason` routes: `"missing-env"` — a credential value (`_authToken`,
 * `_auth`, `_password`) names an environment variable the environment does not
 * set, so the credential it describes does not exist (`variable` names it,
 * `path` names the file); `"read"` — an npmrc file exists but could not be
 * read (`path`, with the platform failure as `cause`). A missing file is not an
 * error: npm skips it, and so does {@link NpmConfig.load}.
 *
 * The error names a key, a variable and a path, never the value the line sets
 * or what a variable expanded to. `key` is as written, before `${VAR}`
 * expansion. `variable` is absent when the name is not all upper case
 * (letters, digits and `_`), because it may then be a token pasted inside
 * `${}`. Both still repeat text from the file: a token pasted there in upper
 * case, or written into the key, is in the message.
 *
 * @public
 */
export class NpmConfigError extends Schema.TaggedError<NpmConfigError>()("NpmConfigError", {
	/** Why the configuration could not be loaded. */
	reason: Schema.Literals(["missing-env", "read"]),
	/** The npmrc file involved, when there is one. */
	path: Schema.optionalKey(Schema.String),
	/** The unset environment variable, for `"missing-env"`, when it is written in upper case. */
	variable: Schema.optionalKey(Schema.String),
	/** The config key that named it, as written in the file, for `"missing-env"`. */
	key: Schema.optionalKey(Schema.String),
	/** The underlying failure, for `"read"`. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		const where = this.path === undefined ? "the environment" : this.path;
		return this.reason === "missing-env"
			? `npm config ${this.key ?? "value"} in ${where} names ${this.variable === undefined ? "an environment variable" : `environment variable ${this.variable}`} that is not set`
			: `Could not read npm config file ${where}`;
	}
}

/**
 * One npmrc layer for {@link NpmConfig.fromSourcesResult}: the file's text and,
 * for error messages, where it came from.
 *
 * @public
 */
export interface NpmConfigSource {
	/** The npmrc text. */
	readonly text: string;
	/** Where it was read from; named in errors and recorded in `NpmConfig.files`. */
	readonly path?: string | undefined;
}

/**
 * Options for {@link NpmConfig.fromSourcesResult}.
 *
 * @public
 */
export interface NpmConfigSourcesOptions {
	/**
	 * Whether the environment's `npm_config_*` variables apply on top of the
	 * sources, as npm reads them. Defaults to `true`. With `false`, `env` still
	 * serves `${VAR}` substitution, and no variable becomes a setting.
	 *
	 * @remarks
	 * For a package manager that does not read those variables: pnpm 12 takes
	 * none of them as settings (only `npm_config_//host/:_authToken`-style
	 * credentials, and `npm_config_userconfig` as a file location), so
	 * `@effected/pnpm`'s `PnpmNpmConfig` builds its configuration this way and
	 * supplies pnpm's own layers as sources.
	 */
	readonly npmEnvironment?: boolean | undefined;
}

/**
 * Options for {@link NpmConfig.load}.
 *
 * @public
 */
export interface NpmConfigLoadOptions {
	/**
	 * Where the project lookup starts — npm's working directory. By default the
	 * project npmrc is `.npmrc` in the nearest directory at or above it holding
	 * a `package.json` or a `node_modules`, else in this directory;
	 * {@link NpmConfigLoadOptions.projectDir} and
	 * {@link NpmConfigLoadOptions.workspaceRoot} change that.
	 */
	readonly cwd: string;
	/**
	 * The project directory, given outright: the project npmrc is
	 * `<projectDir>/.npmrc` and nothing is searched for. A relative path
	 * resolves against `cwd`. Wins over
	 * {@link NpmConfigLoadOptions.workspaceRoot} when both are set.
	 *
	 * @remarks
	 * For a caller that already knows its root (a workspace tool that found it
	 * once), so the npmrc it reads and the root it works in cannot differ.
	 */
	readonly projectDir?: string | undefined;
	/**
	 * Read the project npmrc at the workspace root rather than the nearest
	 * package, as pnpm does: the nearest directory at or above `cwd` holding a
	 * `pnpm-workspace.yaml`, or a `package.json` with a `workspaces` field (any
	 * workspace that declares its members there). With no such directory the default lookup
	 * applies. Defaults to `false`.
	 *
	 * @remarks
	 * Without it, a program run from `packages/a` of a pnpm workspace reads
	 * `packages/a/.npmrc` (or none) and misses the root `.npmrc` that pnpm
	 * itself honours there — a scoped registry or token configured once at the
	 * root silently goes unused. The nearest marker wins, and a `workspaces`
	 * field is taken as a marker without matching its globs against `cwd`
	 * (npm checks that `cwd` is one of the root's workspaces; this does not).
	 * A `package.json` that cannot be read or parsed is not a marker.
	 */
	readonly workspaceRoot?: boolean | undefined;
	/**
	 * The environment, as a plain record (pass `process.env` at the edge). Read
	 * for `npm_config_*` settings, `${VAR}` substitution and `HOME`.
	 */
	readonly env: Readonly<Record<string, string | undefined>>;
	/**
	 * The home directory for the user npmrc (`~/.npmrc`). Defaults to
	 * `env.HOME`, then `env.USERPROFILE`; with neither, and no `userconfig`
	 * setting, no user npmrc is read.
	 */
	readonly home?: string | undefined;
	/**
	 * npm's global prefix, whose `etc/npmrc` is the global npmrc. A `prefix`
	 * setting in the environment or a higher npmrc wins over it. With neither,
	 * and no `globalconfig` setting, no global npmrc is read — this package does
	 * not guess the prefix from the running Node binary.
	 */
	readonly globalPrefix?: string | undefined;
}

/**
 * Whether a `package.json` text declares workspaces: a non-null `workspaces`
 * array or object (the `{ packages: [...] }` form). Malformed JSON, or a
 * document that is not an object, declares none.
 */
const declaresWorkspaces = (text: string): boolean => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return false;
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return false;
	if (!Object.hasOwn(parsed, "workspaces")) return false;
	const workspaces: unknown = (parsed as Record<string, unknown>).workspaces;
	return workspaces !== null && typeof workspaces === "object";
};

/**
 * The setting a key names: what follows its registry (`//host/:`), scope or `[section]` (`section.`), lowercased.
 * A quote before it, and whatever follows a character no setting name has, belong to a quoted key that did not decode.
 */
const settingName = (key: string): string => {
	const last = key.slice(Math.max(key.lastIndexOf(":"), key.lastIndexOf(".")) + 1).replace(/^["'\s]+/, "");
	return (/^[A-Za-z0-9_-]*/.exec(last)?.[0] ?? "").toLowerCase();
};

/**
 * The credentials whose names do not start with `_`: an inline client key or certificate, the ones npm's `config list`
 * protects, and a one-time password. npm also hides `username`, `email`, `certfile` and `keyfile`, which name a person
 * or a path rather than grant anything; they stay plain settings.
 */
const SECRET_NAMES = new Set(["auth", "authtoken", "password", "otp", "key", "cert"]);

/**
 * Whether a key holds a secret: the setting it names starts with `_` (`_authToken`, `_auth`, `_password` and any
 * other, in any case, as npm protects them) or is one of {@link SECRET_NAMES}. A key that itself starts with `__`
 * (`__proto__`) is not one.
 */
const isSecretKey = (key: string): boolean => {
	const name = settingName(key);
	return (name.startsWith("_") && !key.startsWith("__")) || SECRET_NAMES.has(name);
};

/** A credential npm reads, under its exact name: the ones whose unset variable is a failure. */
const isReadCredential = (key: string): boolean => /(?:^|:)(?:_authToken|_auth|_password|key|cert)"?$/.test(key);

/** The proxy settings: their values are URLs that may be written without a scheme. */
const PROXY_NAMES = new Set(["proxy", "https-proxy", "http-proxy"]);

const isProxyKey = (key: string): boolean => PROXY_NAMES.has(settingName(key).replaceAll("_", "-"));

/** What a value may have before its URL: a quote that did not decode, `<` or a space. */
const URL_LEAD = /^["'<\s]*/;

/**
 * A URL up to its authority: {@link URL_LEAD}, then `scheme://` or `//`. `http:` and `https:` need no slashes and may
 * have backslashes, because a URL parser accepts both.
 */
const URL_PREFIX = /^["'<\s]*(?:https?:[\\/]*|[A-Za-z][A-Za-z0-9+.-]*:\/\/|\/\/)/i;

/** The one spelling of a URL's start read in a value that holds a space, which is prose or a list rather than a URL. */
const STRICT_URL_PREFIX = /^["\s]*[A-Za-z][A-Za-z0-9+.-]*:\/\//;

/**
 * An authority that is a host and an optional port, an empty or unset `${VAR}` port included, and nothing else but a
 * closing quote. No two repeats that can match the same character are adjacent, so a hostile value costs linear time.
 */
const HOST_AND_PORT = /^(?:\[[^\]]*\](?::(?:[0-9]*|\$\{[^{}]*\}))?["'>]*|[^:]*(?::(?:[0-9]*|\$\{[^{}]*\})["'>]*)?)$/;

/** A host that no user name is likely to be: a dotted name or address, `localhost` or an IPv6 address. */
const HOST_NAME = /^(?:localhost|[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+|\[[^\]]*\])$/;

/** `localhost` and its port. A dotted name before a port may be a user name (`first.last:12#34@host`); this is not. */
const LOCALHOST_AND_PORT = /^localhost:[0-9]+$/;

/** A path that starts with a scope and holds no other `@`: were it the end of a password, that would be a lone `/`. */
const SCOPE_PATH = /^\/@[^@]*$/;

/** The settings that are a list of hosts or free text. A URL in one is a part of it, not the value. */
const NOT_A_URL = new Set(["noproxy", "no-proxy", "message"]);

/** The text before the first match of `end`, or all of it. */
const upTo = (text: string, end: RegExp): string => {
	const index = text.search(end);
	return index === -1 ? text : text.slice(0, index);
};

/**
 * A setting's value with any URL userinfo removed, or `undefined` when it
 * carries none. Textual, so the rest of the value is kept exactly as written.
 *
 * - The userinfo of a URL ends at the last `@` before its first `/`, `?` or
 *   `#`. An `@` in the path of a well-formed URL (`https://host/@scope/`) is
 *   kept.
 * - An authority with no host and port after that is a password holding a `/`,
 *   `?` or `#` unescaped, so the userinfo ends at the value's last `@`. With no
 *   `@` at all, a registry or a proxy is a credential cut short, and nothing
 *   after the scheme is kept. In a registry, a name with an empty port
 *   before a {@link SCOPE_PATH} is a host (`https://verdaccio:/@scope/`).
 * - `cut` is what a `#` or `;` touching the value removed from it. An `@` after
 *   the `#`, before any `/`, `?` or space, may end a password
 *   (`https://u:12#34@host`) or stand in a comment (`https://reg.corp#me@x`).
 *   A dotted host name with no port is taken as the host and kept, and so is
 *   `localhost` with one in a registry. Anything else keeps nothing after the
 *   scheme, never the text after the `@`, which would name another host.
 *
 * A proxy may be written without a scheme (`alice:pw@proxy:3128`), the form
 * pnpm accepts, and has no path, query or fragment to keep: everything up to
 * its last `@` is userinfo. Another key's value is not read scheme-less,
 * because `email=me@example.com` is not userinfo. A {@link NOT_A_URL} value is
 * shortened to its scheme only when a cut splits the one URL it holds.
 */
const withoutCredentials = (key: string, value: string, cut = ""): string | undefined => {
	const name = settingName(key);
	const proxy = isProxyKey(key);
	const registry = name.endsWith("registry");
	const partial = NOT_A_URL.has(name.replaceAll("_", "-"));
	const oneUrl = proxy || registry || !/\s/.test(value.trim());
	const prefix =
		(oneUrl ? URL_PREFIX : STRICT_URL_PREFIX).exec(value)?.[0] ??
		(proxy ? (URL_LEAD.exec(value)?.[0] ?? "") : undefined);
	if (prefix === undefined) return undefined;
	const rest = value.slice(prefix.length);
	const authority = upTo(rest, /[/?#]/);
	const userEnd = authority.lastIndexOf("@");
	const host = authority.slice(userEnd + 1);
	const named =
		HOST_NAME.test(userEnd === -1 ? host : host.replace(/:[0-9]+$/, "")) || (registry && LOCALHOST_AND_PORT.test(host));
	// With an `@` somewhere, an empty port or a space after the port may belong to a password.
	const doubtful = `${rest}${cut}`.includes("@");
	const scoped = registry && userEnd === -1 && SCOPE_PATH.test(`${rest}${cut}`.slice(authority.length));
	const emptyPort = doubtful && host.endsWith(":") && !scoped && !HOST_NAME.test(host.slice(0, -1));
	const wellFormed =
		HOST_AND_PORT.test(doubtful ? host : host.trimEnd()) && !emptyPort && (userEnd === -1 || host !== "");

	// An `@` past the authority that may still end a password.
	const beyond = proxy ? `${rest}${cut}` : upTo(upTo(`${rest}${cut}`, /[/?]/), /\s/);
	const inCut = beyond.lastIndexOf("@") >= rest.length;
	const onlyScheme = partial
		? inCut && !wellFormed && !rest.includes(",")
		: inCut
			? !(wellFormed && named)
			: !proxy && wellFormed && !named && beyond.includes("@", authority.length);
	if (onlyScheme) return prefix;

	const at = proxy || !wellFormed ? rest.lastIndexOf("@") : userEnd;
	if (at !== -1) return `${prefix}${rest.slice(at + 1)}`;
	return !wellFormed && (proxy || (registry && /https?:/i.test(prefix))) ? prefix : undefined;
};

/** A credential's name with more text after it, parted by a space or a `:` rather than `=`. */
const RUN_ON_CREDENTIAL =
	/(?:^|[:.])["'\s]*(?:_[^\s:"'.]*|auth|authtoken|password|otp|key|cert)["']?(?:\s*:\s+|\s+)\S|(?:^|:)["'\s]*(?:_[^\s:"'.]*|auth|authtoken|password|otp|key|cert)["']?:\S/i;

/**
 * Whether a key holds a secret in its own text, which no plain field can hide:
 * a credential's name run on into its value (`//host/:_authToken abc`, no
 * `=`), or a URL with userinfo. No package manager reads such a key. `secret`
 * is {@link isSecretKey}'s answer for the key, taken once: it scans the whole
 * key, which may have very many parts.
 */
const keyHoldsSecret = (key: string, secret: boolean): boolean => {
	if (RUN_ON_CREDENTIAL.test(key)) return true;
	const parts = key.split(/\s+/);
	const afterProxy = isProxyKey((parts[0] as string).replace(/:$/, ""));
	return parts.some((part, index) => {
		if (index > 0 && afterProxy) return withoutCredentials("proxy", part) !== undefined;
		const prefix = URL_PREFIX.exec(part)?.[0];
		if (prefix === undefined) return false;
		// `//host:_authToken` is a registry's key, so only an `@` marks userinfo there.
		const authority = part.slice(prefix.length).split(/[/?#]/, 1)[0] as string;
		return authority.includes("@") || (!secret && withoutCredentials("", part) !== undefined);
	});
};

/** A line of a PEM block's body or its end, as a key written over several lines leaves it. */
const PEM_BODY = /^(?:[A-Za-z0-9+/]+={0,2}|-----END [^-]*-----|Proc-Type:.*|DEK-Info:.*)["']?$/;

/**
 * The one setting whose value npm's typing changes the meaning of here. npm types an npmrc value as it is
 * written: `true` is one day, `false` none, and `null` leaves the file below it in force. It expands no `${VAR}`
 * in a `[]` line of it. An environment variable is never typed, so its `true` stays text and is not a number.
 */
const RELEASE_AGE = "min-release-age";

/** One setting of a source: its value, and the value to hold in plain when that differs. */
interface Pair {
	readonly key: string;
	readonly value: string;
	readonly array: boolean;
	/** The value without its userinfo, or `undefined` when it carries none. */
	readonly stripped: string | undefined;
}

/** A name written the way an environment variable is. A pasted token rarely is, and the error does not repeat it. */
const VARIABLE_NAME = /^[A-Z_][A-Z0-9_]*$/;

/**
 * One npmrc's text as key/value pairs, with the credential rule on top:
 * a credential key or value naming an unset variable fails `"missing-env"`, since npm
 * would send the literal `${VAR}` text as the token, which is never a credential.
 *
 * A line whose key holds a secret in its own text is left out, and so are the
 * lines after the first of a PEM block, which `ini` reads as a key each.
 */
const parseSource = (
	source: NpmConfigSource,
	env: Readonly<Record<string, string | undefined>>,
	typed = true,
): Result.Result<ReadonlyArray<Pair>, NpmConfigError> => {
	const pairs: Array<Pair> = [];
	const add = (key: string, value: string, array: boolean, cut: string): void => {
		pairs.push({ key, value, array, stripped: withoutCredentials(key, value, cut) });
	};
	let inPem = false;
	let ageIsNull = false;
	for (const { entry, line, written, writtenKey, cut } of parseNpmrcLines(source.text, env)) {
		inPem = inPem && PEM_BODY.test(line);
		const secret = isSecretKey(entry.key);
		if (inPem || keyHoldsSecret(entry.key, secret)) continue;
		inPem = secret && entry.value.includes("-----BEGIN ") && !entry.value.includes("-----END ");
		if (typed && entry.key === RELEASE_AGE) {
			ageIsNull = !entry.array && written === "null";
			const value = entry.array ? written : written === "true" ? "1" : written === "false" ? "0" : entry.value;
			add(entry.key, value, entry.array, cut);
			continue;
		}
		// An array line (`ca[]=`) is a list value: no credential lookup reads it, so its unset variable is no failure.
		if (entry.array) {
			add(entry.key, entry.value, true, cut);
			continue;
		}
		if (isReadCredential(entry.key) && entry.unset.length > 0) {
			const variable = entry.unset[0] as string;
			return Result.fail(
				new NpmConfigError({
					reason: "missing-env",
					...(VARIABLE_NAME.test(variable) ? { variable } : {}),
					// As written: an expanded variable in the key may be a secret.
					key: writtenKey,
					...(source.path === undefined ? {} : { path: source.path }),
				}),
			);
		}
		add(entry.key, entry.value, false, cut);
	}
	// A `null` that is not one line of a list does not shadow the file below.
	const skipAge = ageIsNull && !pairs.some(({ key, array }) => array && key === RELEASE_AGE);
	return Result.succeed(skipAge ? pairs.filter(({ key }) => key !== RELEASE_AGE) : pairs);
};

/**
 * The `npm_config_*` layer: case-insensitive prefix, an empty value skipped,
 * and — except for a nerf-darted `//host/:key` — `_` after the first character
 * read as `-` and the key lowercased, as `@npmcli/config` does.
 */
const envLayer = (env: Readonly<Record<string, string | undefined>>): string => {
	const lines: Array<string> = [];
	for (const [name, value] of Object.entries(env)) {
		if (value === undefined || value === "" || !/^npm_config_/i.test(name)) continue;
		let key = name.slice("npm_config_".length);
		if (!key.startsWith("//")) key = key.replace(/(?!^)_/g, "-").toLowerCase();
		// Re-serialized so the one parser applies the one substitution rule.
		lines.push(`${key}=${JSON.stringify(value)}`);
	}
	return lines.join("\n");
};

/**
 * Which package manager's rules {@link NpmConfig.proxyFor} and
 * {@link NpmConfig.tlsFor} follow.
 *
 * @remarks
 * npm and pnpm read the same npmrc keys but route a request, and match a
 * registry's TLS keys, differently; see each method. Pick the manager whose
 * behaviour the caller is replacing: a tool that used to shell out to
 * `pnpm view` passes `"pnpm"`.
 *
 * @public
 */
export interface ProxyForOptions {
	/** The rules to follow. Defaults to `"npm"`. */
	readonly packageManager?: "npm" | "pnpm" | undefined;
}

/**
 * npm's and pnpm's transport settings, as the configuration holds them:
 * proxies, the proxy bypass lists, TLS trust, a client certificate and the
 * local address.
 *
 * @remarks
 * **The root entry applies none of these.** `NpmRegistry` and
 * `PackageTarball` send every request through the `HttpClient` the caller
 * provides, and that client is where a proxy or a CA bundle takes effect.
 * On Node, `NpmHttpClient.layer` from `@effected/npm/node` builds that client
 * from this configuration; another client reads this record to build its
 * own. See {@link NpmConfig.transport}, {@link NpmConfig.proxyFor} and
 * {@link NpmConfig.tlsFor}.
 *
 * Each field names who reads it. npm 11 and npm 12 read these settings
 * identically; pnpm (11 and 12) reads the same keys plus three of its own
 * (`http-proxy`, `no-proxy`, and `proxy=false` as "no proxy"), so the record
 * is the superset and a pnpm-only field is marked as such.
 *
 * Values are the settings after npmrc precedence and `npm_config_*`
 * substitution, as written. The proxy URLs, the inline `cert` and the inline
 * `key` are `Redacted`, a proxy URL with its userinfo included, because a
 * corporate proxy URL commonly carries a password
 * (`http://user:pass@proxy:3128`, or `user:pass@proxy:3128` written without
 * a scheme, as pnpm accepts). The plain `NpmConfig.settings` record holds a
 * proxy URL with its userinfo removed, in either form and whether or not the
 * value kept its quotes: everything between the scheme, or the start of the
 * value, and its last `@`. Where a `#` or `;` ends the value before that `@`,
 * it holds only the scheme, unless what is left reads as a host and a path: a
 * token with dots in it (`https://a.b.token#x@host`) and the text after an `@`
 * in a password that goes on with a `/` are held. An empty, `false` or `null`
 * proxy URL is absent, as both managers read it. `cafile` is a path as written: its file
 * is not read and the path is not resolved (pnpm resolves a relative one
 * against the npmrc's directory). Not held: the per-registry `//host/:…` TLS
 * settings (see {@link NpmConfig.tlsFor}). The `ca[]` and `noproxy[]` array
 * forms are read as lists: `caList` holds every inline `ca` value, and the
 * `noproxy` bypass list is the `noproxy[]` lines joined, then split on commas.
 *
 * **Top-level `certfile` and `keyfile` are not settings either manager
 * reads.** Both read a client certificate file only per registry
 * (`//host/:certfile`, `//host/:keyfile`); npm 12 refuses to run with a
 * top-level pair until `npm config fix` moves it under the default registry,
 * and npm 11 and pnpm ignore one. Neither is held here.
 *
 * **These values are as trustworthy as the npmrc they came from.** The
 * project npmrc ships with the repository a tool runs in, so a cloned
 * repository can set `https-proxy` and `strict-ssl=false` and route
 * token-bearing reads through a host it controls. npm and pnpm honour that
 * too. A CI tool that should not trust the checked-out repository can load
 * the configuration without the project layer (`NpmConfig.fromSourcesResult`
 * over the user and global files) before applying these settings.
 *
 * @public
 */
export class NpmTransportSettings extends Schema.Class<NpmTransportSettings>("NpmTransportSettings")({
	/** `https-proxy` (npm, pnpm): npm's proxy for every request; pnpm's for `https:` requests. */
	httpsProxy: Schema.optionalKey(Schema.Redacted(Schema.String)),
	/** `http-proxy` (pnpm only): pnpm's proxy for `http:` requests. npm has no such setting. */
	httpProxy: Schema.optionalKey(Schema.Redacted(Schema.String)),
	/** `proxy` (npm, pnpm): the fallback when `https-proxy` (and, for pnpm's `http:` requests, `http-proxy`) is not set. */
	proxy: Schema.optionalKey(Schema.Redacted(Schema.String)),
	/**
	 * `proxy=false` (pnpm only): pnpm then uses no proxy at all, ignoring the
	 * proxy environment variables. npm reads it as unset and still falls back
	 * to the environment.
	 */
	proxyDisabled: Schema.Boolean,
	/** `noproxy` (npm, pnpm), split on commas and trimmed: domain suffixes that bypass the proxy. Empty when unset. */
	noproxy: Schema.Array(Schema.String),
	/** `no-proxy` (pnpm only), split the same way. pnpm reads it before `noproxy`; npm ignores it. */
	noProxy: Schema.Array(Schema.String),
	/**
	 * `strict-ssl` (npm, pnpm): whether TLS certificates are verified. `false`
	 * only for the literal value `false`, which is how both managers read it;
	 * `0`, `FALSE`, `null`, an empty value and anything else verify.
	 */
	strictSsl: Schema.Boolean,
	/** `ca` (npm, pnpm): an inline PEM certificate authority, replacing the default trust store. Both use `cafile`'s certificates instead when both are set. */
	ca: Schema.optionalKey(Schema.String),
	/** Every inline `ca` value: the `ca[]=` lines, or the scalar `ca` as one entry. Empty when neither is set. */
	caList: Schema.Array(Schema.String).pipe(Schema.withConstructorDefault(Effect.succeed([]))),
	/** `cafile` (npm, pnpm): a path to a PEM bundle of trusted certificate authorities, as written. */
	cafile: Schema.optionalKey(Schema.String),
	/**
	 * `cert` (pnpm; npm deprecated): an inline PEM client certificate. pnpm
	 * sends it unless the registry has its own; npm still passes it when no
	 * per-registry `certfile`/`keyfile` pair matches, but marks it deprecated.
	 */
	cert: Schema.optionalKey(Schema.Redacted(Schema.String)),
	/** `key` (pnpm; npm deprecated): the inline PEM client key paired with `cert`. */
	key: Schema.optionalKey(Schema.Redacted(Schema.String)),
	/** `local-address` (npm, pnpm): the local interface address to connect from. */
	localAddress: Schema.optionalKey(Schema.String),
}) {
	/**
	 * `true` when no transport setting is configured: no proxy setting, no
	 * bypass list, `strict-ssl` on, and no CA, client-certificate or
	 * local-address setting.
	 *
	 * @remarks
	 * A caller whose client applies none of these settings can warn when this
	 * is `false` rather than fail later with a transport error. The proxy
	 * environment variables are not settings, so they do not count here; see
	 * {@link NpmConfig.proxyFor}. Nor do per-registry TLS settings; see
	 * {@link NpmConfig.tlsFor}.
	 */
	get isDefault(): boolean {
		return (
			this.httpsProxy === undefined &&
			this.httpProxy === undefined &&
			this.proxy === undefined &&
			!this.proxyDisabled &&
			this.noproxy.length === 0 &&
			this.noProxy.length === 0 &&
			this.strictSsl &&
			this.ca === undefined &&
			this.caList.length === 0 &&
			this.cafile === undefined &&
			this.cert === undefined &&
			this.key === undefined &&
			this.localAddress === undefined
		);
	}
}

/**
 * One registry's own TLS settings: the `//host/:…` keys of an npmrc.
 *
 * @remarks
 * npm (11 and 12) reads only the `certfile` and `keyfile` pair, and only
 * when both are set; a lone one is ignored. pnpm reads all six, and a
 * registry's own `ca`, `cert` or `key` replaces the top-level setting for
 * requests to it. The two also find a registry's keys differently (npm stops
 * at the first key holding any auth, pnpm walks slash-terminated directory
 * keys and then retries without the port); {@link NpmConfig.tlsFor} follows
 * either. Paths are as written and their files are not read; the inline
 * `cert` and `key` are `Redacted`.
 *
 * @public
 */
export class NpmRegistryTls extends Schema.Class<NpmRegistryTls>("NpmRegistryTls")({
	/** `//host/:ca` (pnpm only): an inline PEM certificate authority trusted for this registry. */
	ca: Schema.optionalKey(Schema.String),
	/** `//host/:cafile` (pnpm only): a path to this registry's certificate authority file. */
	cafile: Schema.optionalKey(Schema.String),
	/** `//host/:cert` (pnpm only): an inline PEM client certificate for this registry. */
	cert: Schema.optionalKey(Schema.Redacted(Schema.String)),
	/** `//host/:certfile` (npm, pnpm): a path to this registry's client certificate. npm reads it only with `keyfile`. */
	certfile: Schema.optionalKey(Schema.String),
	/** `//host/:key` (pnpm only): an inline PEM client key for this registry. */
	key: Schema.optionalKey(Schema.Redacted(Schema.String)),
	/** `//host/:keyfile` (npm, pnpm): a path to this registry's client key. npm reads it only with `certfile`. */
	keyfile: Schema.optionalKey(Schema.String),
}) {}

/** The six per-registry TLS fields, in {@link NpmRegistryTls} order. */
const REGISTRY_TLS_FIELDS = ["ca", "cafile", "cert", "certfile", "key", "keyfile"] as const;

/** The proxy environment variables npm reads, matched case-insensitively. */
const PROXY_ENV_KEYS = new Set(["https_proxy", "http_proxy", "proxy", "no_proxy"]);

/**
 * The proxy environment, keyed in lower case, as `@npmcli/agent` builds it:
 * every variable whose lower-cased name is a proxy key, the last one read
 * winning when two spellings are set.
 */
const proxyEnv = (env: Readonly<Record<string, string | undefined>>): Map<string, string> => {
	const found = new Map<string, string>();
	for (const [name, value] of Object.entries(env)) {
		const key = name.toLowerCase();
		if (value !== undefined && PROXY_ENV_KEYS.has(key)) found.set(key, value);
	}
	return found;
};

/**
 * A proxy variable as pnpm 12 reads it (`npmrc_auth.rs` `apply_proxy_cascade`,
 * `env_pair`): the upper-case name, else the lower-case one. A mixed-case
 * spelling is not read. (pnpm 11's `getProcessEnv` read lower case first.)
 */
const pnpmEnv = (env: Readonly<Record<string, string | undefined>>, name: string): string | undefined => {
	const upper = name.toUpperCase();
	if (Object.hasOwn(env, upper) && env[upper] !== undefined) return env[upper];
	return Object.hasOwn(env, name) ? env[name] : undefined;
};

/** A comma-separated bypass list, trimmed, with empty entries dropped. */
const splitNoProxy = (value: string | undefined): ReadonlyArray<string> =>
	value === undefined
		? []
		: value
				.split(",")
				.map((entry) => entry.trim())
				.filter((entry) => entry.length > 0);

/**
 * Whether `hostname` matches a bypass entry: `@npmcli/agent`'s `isNoProxy`,
 * which pnpm's `checkNoProxy` repeats, comparing dot-separated labels from the
 * right, so `example.com` (or `.example.com`) matches `example.com` and
 * `registry.example.com` but not `badexample.com`.
 */
const bypassesProxy = (hostname: string, noProxy: ReadonlyArray<string>, dropEmptyHostLabels = false): boolean => {
	// pnpm's `toReversedLabels` drops empty labels from the host as well, so a
	// trailing-dot FQDN (`example.com.`) still matches `example.com`; npm's
	// `isNoProxy` keeps them, so it does not.
	const labelsOfHost = hostname.split(".");
	const host = (dropEmptyHostLabels ? labelsOfHost.filter((label) => label.length > 0) : labelsOfHost).reverse();
	return noProxy.some((entry) => {
		const labels = entry
			.split(".")
			.filter((label) => label.length > 0)
			.reverse();
		return labels.length > 0 && labels.every((label, index) => host[index] === label);
	});
};

/**
 * `strict-ssl`, as both managers' request paths read the setting: only the
 * literal `false` (after trimming, case-sensitive) turns verification off.
 *
 * @remarks
 * npm 11 and 12: `@npmcli/config`'s `parseField` turns `false` into `false`,
 * `null` and `undefined` into nothing, and leaves every other string a
 * string; then `make-fetch-happen` sets `rejectUnauthorized` to
 * `strictSSL !== false`, or to `NODE_TLS_REJECT_UNAUTHORIZED !== "0"` when
 * nothing was set. pnpm's ini reader JSON-parses only `true`, `false` and
 * `null`, and its dispatcher passes `rejectUnauthorized: strictSsl ?? true`.
 * So `0`, `FALSE`, `no` or an empty value verify under both. `null` defers
 * to that variable in npm and reads as `true` here, the stricter answer: a
 * caller that passes `rejectUnauthorized: true` verifies even where npm,
 * under `NODE_TLS_REJECT_UNAUTHORIZED=0`, would not.
 */
const strictSslOf = (value: string): boolean => value.trim() !== "false";

/** npm's proxy for a request (`npm-registry-fetch` + `@npmcli/agent` `getProxy`); see {@link NpmConfig.proxyFor}. */
const npmProxy = (
	parsed: URL,
	transport: NpmTransportSettings,
	env: Readonly<Record<string, string | undefined>>,
): Option.Option<Redacted.Redacted<string>> => {
	const fromEnv = proxyEnv(env);
	const envProxy = (key: string): string | undefined => {
		const value = fromEnv.get(key);
		return value === undefined || value === "" ? undefined : value;
	};
	const fromVariables =
		parsed.protocol === "https:"
			? envProxy("https_proxy")
			: (envProxy("https_proxy") ?? envProxy("http_proxy") ?? envProxy("proxy"));
	const proxy =
		transport.httpsProxy ?? transport.proxy ?? (fromVariables === undefined ? undefined : Redacted.make(fromVariables));
	const noProxy = transport.noproxy.length > 0 ? transport.noproxy : splitNoProxy(envProxy("no_proxy"));
	return proxy === undefined || bypassesProxy(parsed.hostname, noProxy) ? Option.none() : Option.some(proxy);
};

/**
 * pnpm's proxy for a request (`resolveProxySettings`, `getProxyDispatcher`,
 * `checkNoProxy`, `parseProxyUrl`); see {@link NpmConfig.proxyFor}.
 */
const pnpmProxy = (
	parsed: URL,
	transport: NpmTransportSettings,
	env: Readonly<Record<string, string | undefined>>,
): Option.Option<Redacted.Redacted<string>> => {
	// pnpm chains variables with `or_else`, so a variable that is set but
	// empty is a value: `HTTPS_PROXY=""` means "no proxy" and stops the
	// fallback to `https_proxy` and, for `http:`, to `HTTP_PROXY`. `false`
	// stands for it.
	const variable = (...names: ReadonlyArray<string>): Redacted.Redacted<string> | false | undefined => {
		for (const name of names) {
			const value = pnpmEnv(env, name);
			if (value !== undefined) return value === "" ? false : Redacted.make(value);
		}
		return undefined;
	};
	// `false` is pnpm's "no proxy": `proxy=false` stops the fallback to the
	// environment.
	const httpsProxy: Redacted.Redacted<string> | false | undefined =
		transport.httpsProxy ?? (transport.proxyDisabled ? false : (transport.proxy ?? variable("https_proxy")));
	const proxy =
		parsed.protocol === "https:" ? httpsProxy : (transport.httpProxy ?? httpsProxy ?? variable("http_proxy", "proxy"));
	if (proxy === undefined || proxy === false) return Option.none();
	// A bare `true` bypasses every host only as a setting: pnpm's ini reader
	// makes it a boolean, while a `NO_PROXY=true` variable stays the string
	// `true`, a host name like any other.
	const setting = transport.noProxy.length > 0 ? transport.noProxy : transport.noproxy;
	if (setting.length === 1 && setting[0] === "true") return Option.none();
	const noProxy = setting.length > 0 ? setting : splitNoProxy(pnpmEnv(env, "no_proxy"));
	if (bypassesProxy(parsed.hostname, noProxy, true)) return Option.none();
	// pnpm gives a scheme-less proxy the request's own scheme.
	const written = Redacted.value(proxy);
	return Option.some(written.includes("://") ? proxy : Redacted.make(`${parsed.protocol}//${written}`));
};

/** The most keys a pnpm TLS lookup walks per host spelling: a URL's depth is caller input. */
const MAX_PNPM_TLS_KEYS = 64;

/**
 * The keys pnpm's `pickSettingByUrl` tries for a request URL, in order: the
 * URL's directory as a nerf-dart (`//host[:port]/a/`), each parent directory
 * down to `//host[:port]/`, then the same without the port. Every key ends in
 * `/`, as pnpm only matches that form.
 */
const pnpmTlsKeys = (parsed: URL): ReadonlyArray<string> => {
	const directory = parsed.pathname.slice(0, parsed.pathname.lastIndexOf("/") + 1);
	const keysFor = (host: string): Array<string> => {
		const parts = `//${host}${directory}`.split("/");
		const keys: Array<string> = [];
		for (let count = parts.length - 1; count >= 3 && keys.length < MAX_PNPM_TLS_KEYS; count--) {
			keys.push(`${parts.slice(0, count).join("/")}/`);
		}
		return keys;
	};
	const keys = keysFor(parsed.host);
	return parsed.port === "" ? keys : [...keys, ...keysFor(parsed.hostname)];
};

/**
 * The npm configuration a registry read needs: the default and scoped
 * registries and per-registry credentials, resolved from npmrc files and the
 * environment the way the npm CLI resolves them.
 *
 * @remarks
 * Build one with {@link NpmConfig.load} (reads the project, user and global
 * npmrc through `FileSystem`) or {@link NpmConfig.fromSourcesResult} (from text
 * you already hold), then hand {@link NpmConfig.targetFor}'s answer to
 * `NpmRegistry`, which sends the credential the established way:
 *
 * ```ts
 * registry.distTags(name, config.targetFor(name))
 * ```
 *
 * **A credential only ever goes to the host it was configured for.**
 * `credentialFor(url)` looks a credential up by the URL being requested, as
 * npm does: the nerf-dart key of that URL, walked up through its parent paths
 * to `//host[:port]` and never further. Each level is tried with its trailing
 * slash and then without it, as npm tries them, so an npmrc line written
 * `//host/path/:_authToken`, `//host/path:_authToken`, `//host/:_authToken`
 * or `//host:_authToken` is found; when both spellings of one level are
 * configured, the one with the slash wins. Every key ends on a segment
 * boundary of the request's own host and path, so `//host:_authToken` never
 * matches `//hostevil.com`, and `//host/pa:_authToken` never matches
 * `/path/`. A scoped
 * registry on another host, a lookalike host (`registry.npmjs.org.evil.dev`),
 * another port, or a tarball URL on a CDN therefore gets no credential unless
 * one is configured for that host itself. An unscoped top-level `_authToken`
 * or `_auth` names no host, so it is never used (npm refuses it too).
 * An empty path segment is a level of its own, as in npm: a tarball at
 * `https://host//pkg/-/pkg-1.0.0.tgz` (the shape Artifactory and Nexus emit)
 * walks down through `//host//pkg/`, `//host//pkg`, `//host//`, `//host/` and
 * `//host`, so a credential configured for the host is still found.
 *
 * **A credential only ever goes over `https:`, unless the configuration chose
 * `http:` for that host.** This is a deliberate departure from npm, which
 * matches the nerf-dart key and ignores the scheme, so it sends a registry's
 * token to `http://` (or `ws://`) on the same host in cleartext. Here an
 * `http:` URL gets a credential only when a configured registry (`registry`
 * or an `@scope:registry`) names that same host and port with an `http:`
 * URL, which is an explicit choice in the config (a local Verdaccio on
 * `http://localhost:4873/`, say). Every other scheme gets none.
 *
 * Precedence, highest first: `npm_config_*` environment variables, the
 * project npmrc, the user npmrc, the global npmrc. `${VAR}` and `${VAR?}`
 * substitute from the environment in keys and values. The project is the
 * nearest `package.json` or `node_modules` directory unless
 * {@link NpmConfigLoadOptions.projectDir} names it or
 * {@link NpmConfigLoadOptions.workspaceRoot} asks for the workspace root.
 * **Not supported**: command-line flags, npm's builtin npmrc, `always-auth`,
 * and the deprecated unscoped credentials.
 *
 * **Transport settings are read here and applied by the client.** `proxy`,
 * `https-proxy`, `noproxy`, `strict-ssl`, `ca`, `cafile` and each registry's
 * `certfile` and `keyfile` decide how npm connects, and the connection belongs
 * to the `HttpClient` the caller provides to `NpmRegistry`. On Node, provide
 * `NpmHttpClient.layer(config)` from `@effected/npm/node`, which applies them
 * through {@link NpmConfig.proxyFor} and {@link NpmConfig.tlsFor}. With any
 * other client, a registry behind a proxy or an internal CA fails every read
 * as `RegistryReadError` `"transport"` where `npm view` succeeds.
 *
 * Credentials are held as `Redacted` values, so logging or serializing a
 * config prints `<redacted>` for them. So are an inline client `key` or
 * `cert` (PEM text written into the npmrc), and any userinfo in a URL-valued
 * setting (`registry=https://user:pass@host/`): the setting keeps the URL
 * without it, and the value as npm reads it (up to an unquoted `#` or `;`) is
 * held in `secrets` under the same key. Userinfo is not sent as a credential;
 * configure `_auth` for that host.
 *
 * **Only recognized forms are redacted.** A credential under a key that does
 * not name one (`auth-token`, `//host/_authToken` with no `:`), in a URL's
 * path or query, in a URL that does not start the value, or in a URL with no
 * scheme outside the proxy settings stays in `settings` as plain text. So does
 * a password or a token that reads as a host, a port or a path where an
 * unescaped `/`, `?`, `#`, `;` or `@` follows it. Treat a printed
 * configuration as sensitive.
 *
 * @example
 * ```ts
 * import { NpmConfig, NpmRegistry } from "@effected/npm";
 * import { Effect, Option } from "effect";
 *
 * const latest = (name: string) =>
 *   Effect.gen(function* () {
 *     const config = yield* NpmConfig.load({ cwd: process.cwd(), env: process.env });
 *     const registry = yield* NpmRegistry;
 *     const tags = yield* registry.distTags(name, config.targetFor(name));
 *     return Option.flatMap(tags, (found) => Option.fromUndefinedOr(found.latest));
 *   });
 * ```
 *
 * @public
 */
export class NpmConfig extends Schema.Class<NpmConfig>("NpmConfig")({
	/**
	 * Every non-credential setting, after precedence and substitution, as text.
	 * A URL is held without the userinfo the class notes say is recognized. A
	 * line whose key holds a secret in its own text (`//host/:_authToken abc` with no `=`, a URL with userinfo, or the
	 * body of a multi-line PEM `key`) is in neither this record nor `secrets`.
	 * `min-release-age` is held as npm types it: a `true` in an npmrc is `"1"`,
	 * a `false` is `"0"`, and a `null` leaves the value of the source below.
	 */
	settings: Schema.Record(Schema.String, Schema.String),
	/**
	 * Every secret setting, redacted: any whose name (after `//host/:` or a
	 * section) starts with `_`, such as `_authToken`; `auth`, `authToken`,
	 * `password`, `otp`, and an inline `key` or `cert`, all in any case; and the
	 * value npm reads for any URL setting whose userinfo was removed from
	 * `settings`. The `key[]=v` form of either is held under `key[]`, as the JSON
	 * text of the array of those values; {@link NpmConfig.credentialFor} and {@link NpmConfig.transport}
	 * read only the scalar form.
	 */
	secrets: Schema.Record(Schema.String, Schema.Redacted(Schema.String)),
	/** The npmrc files that were read, lowest precedence first. */
	files: Schema.Array(Schema.String),
	/**
	 * The list settings: every `key[]=v` line of a key, and the scalar lines
	 * folded in with them, in file order (see {@link NpmConfig.list}). Read them with
	 * {@link NpmConfig.list}. A credential key has no list here, and a URL that
	 * starts a value is held without the userinfo the class notes say is
	 * recognized: `secrets` holds both under `key[]`. A URL further into a value
	 * is held whole (`noproxy[]=a.com,http://user:pass@host`).
	 */
	lists: Schema.Record(Schema.String, Schema.Array(Schema.String)).pipe(
		Schema.withConstructorDefault(Effect.succeed({})),
	),
}) {
	/**
	 * The values of a list setting such as `min-release-age-exclude` or `ca`:
	 * the `key[]=v` lines of the highest-precedence source that defines the
	 * key, else the key's scalar value as a one-element list, else an empty
	 * list. Values are as written (a comma-packed value is not split), except
	 * that a URL that starts a value loses its recognized userinfo, as in
	 * {@link NpmConfig.lists}. A credential key such as `_authToken` answers the
	 * empty list.
	 *
	 * @remarks
	 * Matches npm's own layering: each source shadows the key of the sources
	 * below it as a whole (`@npmcli/config`'s `ConfigData` prototype chain), so
	 * a higher source's scalar replaces a lower source's array and the
	 * reverse. Within one source the first `[]` line starts the list with the
	 * scalar in force at that point, if any; every later line, scalar or `[]`,
	 * is appended. Scalar lines before the first `[]` line replace one another.
	 *
	 * @param key - The setting name, without `[]`.
	 */
	list(key: string): ReadonlyArray<string> {
		if (Object.hasOwn(this.lists, key)) return this.lists[key] as ReadonlyArray<string>;
		return Object.hasOwn(this.settings, key) ? [this.settings[key] as string] : [];
	}

	/** The default registry: the `registry` setting, else the public registry. */
	get registry(): string {
		return Object.hasOwn(this.settings, "registry") ? (this.settings.registry as string) : DEFAULT_REGISTRY;
	}

	/**
	 * The registry a package is read from: its scope's `@scope:registry`
	 * setting for a scoped name, else {@link NpmConfig.registry}.
	 */
	registryFor(name: string): string {
		if (name.startsWith("@") && name.includes("/")) {
			const key = `${name.slice(0, name.indexOf("/"))}:registry`;
			if (Object.hasOwn(this.settings, key)) return this.settings[key] as string;
		}
		return this.registry;
	}

	/**
	 * The credential npm would send with a request to `url`, or `None`.
	 *
	 * @remarks
	 * Looked up by the request URL's own host, port and path (see the class
	 * remarks): never another host's credential. Keys are tried deepest first,
	 * each level with its trailing slash before the same level without it, and
	 * the first key holding a usable credential is the match. Within that key,
	 * `_authToken` wins over `_auth`, which wins over `username` + `_password`
	 * (decoded from base64, as npm stores it) — npm's order. An unparseable URL
	 * has no credential, and neither does any scheme but `https:`, or `http:`
	 * to a host a configured registry names with an `http:` URL.
	 */
	credentialFor(url: string): Option.Option<RegistryCredential> {
		if (!this.allowsScheme(url)) return Option.none();
		const keys = nerfDartKeys(url);
		if (keys === undefined) return Option.none();
		for (const key of keys) {
			const token = this.secret(`${key}:_authToken`);
			if (token !== undefined) return Option.some({ kind: "token", token });
			const auth = this.secret(`${key}:_auth`);
			if (auth !== undefined) return Option.some({ kind: "basic", encoded: auth });
			const username = Object.hasOwn(this.settings, `${key}:username`) ? this.settings[`${key}:username`] : undefined;
			const password = this.secret(`${key}:_password`);
			if (username !== undefined && password !== undefined) {
				const decoded = Base64.decodeString(Redacted.value(password));
				if (Result.isFailure(decoded)) continue;
				const pair = basicCredentialFromPairResult(username, Redacted.make(decoded.success));
				if (Result.isSuccess(pair)) return Option.some(pair.success);
			}
		}
		return Option.none();
	}

	/**
	 * The `NpmRegistry` target for a package: {@link NpmConfig.registryFor} and
	 * the credential for that registry's URL for the package, if any.
	 *
	 * @remarks
	 * The credential is looked up for the package's own request URL, which is
	 * what npm does, so a token scoped to a registry path
	 * (`//npm.pkg.github.com/acme/:_authToken`) is found for a registry
	 * configured without a trailing slash.
	 */
	targetFor(name: string): RegistryTarget {
		const registry = this.registryFor(name);
		const base = registry.endsWith("/") ? registry.slice(0, -1) : registry;
		const credential = this.credentialFor(`${base}/${encodeURIComponent(name)}`);
		return Option.isSome(credential) ? { registry, credential: credential.value } : { registry };
	}

	/**
	 * npm's and pnpm's transport settings from this configuration: proxies,
	 * the bypass lists, `strict-ssl`, the CA, client-certificate and
	 * local-address settings.
	 *
	 * @remarks
	 * Read only; see {@link NpmTransportSettings}. Recomputed on each access.
	 * A registry's own TLS settings are {@link NpmConfig.tlsFor}'s.
	 */
	get transport(): NpmTransportSettings {
		const text = (key: string): string | undefined => {
			const value = Object.hasOwn(this.settings, key) ? this.settings[key] : undefined;
			return value === undefined || value === "" ? undefined : value;
		};
		// The proxy as npm reads it, userinfo included: `settings` holds it
		// stripped and `secrets` holds the whole under the same key.
		const proxy = (key: string): Redacted.Redacted<string> | undefined => {
			const held = this.secret(key);
			if (held !== undefined) return held;
			const plain = text(key);
			return plain === undefined || plain === "false" || plain === "null" ? undefined : Redacted.make(plain);
		};
		const optional = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
			(value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
		const listText = (key: string): string | undefined => {
			const values = this.list(key);
			return values.length === 0 ? undefined : values.join(",");
		};
		const strictSsl = text("strict-ssl");
		return NpmTransportSettings.make({
			proxyDisabled: text("proxy")?.trim() === "false",
			noproxy: splitNoProxy(listText("noproxy")),
			noProxy: splitNoProxy(listText("no-proxy")),
			caList: this.list("ca"),
			strictSsl: strictSsl === undefined ? true : strictSslOf(strictSsl),
			...optional("httpsProxy", proxy("https-proxy")),
			...optional("httpProxy", proxy("http-proxy")),
			...optional("proxy", proxy("proxy")),
			...optional("ca", text("ca")),
			...optional("cafile", text("cafile")),
			...optional("cert", this.secret("cert")),
			...optional("key", this.secret("key")),
			...optional("localAddress", text("local-address")),
		});
	}

	/**
	 * The proxy a request to `url` would go through, or `None` for a direct
	 * connection, by npm's rules or pnpm's.
	 *
	 * @remarks
	 * **npm** (the default; npm 11 and 12 alike, `npm-registry-fetch` and
	 * `@npmcli/agent`): the `https-proxy` setting, else `proxy`, for any
	 * scheme; with neither set, the `HTTPS_PROXY` environment variable for an
	 * `https:` URL, and `HTTPS_PROXY`, `HTTP_PROXY` or `PROXY` for any other,
	 * each name matched in any case. The bypass list is the `noproxy` setting,
	 * else `NO_PROXY`. `proxy=false` is unset, so the environment still
	 * applies.
	 *
	 * **pnpm** (`packageManager: "pnpm"`): an `https:` URL uses `https-proxy`,
	 * else `proxy`, else `HTTPS_PROXY`; any other URL uses `http-proxy`, else
	 * that same `https:` answer, else `HTTP_PROXY`, else `PROXY`. `proxy=false`
	 * turns proxying off entirely, the environment included. A variable is read
	 * in upper case, else lower case, never mixed, as pnpm 12 reads it. The bypass list is
	 * `no-proxy`, else `noproxy`, else `NO_PROXY`, and a bare `true` bypasses
	 * every host. A proxy written without a scheme (`proxy.corp:3128`) takes the
	 * request's.
	 *
	 * Under both, a host that matches a bypass entry label by label from the
	 * right (`example.com` covers `registry.example.com`, never
	 * `badexample.com`) connects directly, and an unparseable `url` is `None`.
	 *
	 * The answer is `Redacted` because a proxy URL can carry a password. Pass
	 * the same environment record given to {@link NpmConfig.load}; nothing here
	 * reads `process.env`.
	 *
	 * @param url - The request URL, such as a package's registry URL.
	 * @param env - The environment, for the proxy variables.
	 * @param options - Which package manager's rules to follow; see {@link ProxyForOptions}.
	 */
	proxyFor(
		url: string,
		env: Readonly<Record<string, string | undefined>>,
		options: ProxyForOptions = {},
	): Option.Option<Redacted.Redacted<string>> {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			return Option.none();
		}
		const transport = this.transport;
		return options.packageManager === "pnpm" ? pnpmProxy(parsed, transport, env) : npmProxy(parsed, transport, env);
	}

	/**
	 * The registry's own TLS settings for a request to `url` (the npmrc's
	 * `//host/:…` TLS keys), by npm's rules or pnpm's, or `None` when that
	 * manager would use none for `url`.
	 *
	 * @remarks
	 * Only an `https:` URL has TLS settings, and an unparseable `url` is
	 * `None`. The two managers find a registry's keys differently:
	 *
	 * **npm** (the default; npm 11 and 12 alike, `npm-registry-fetch`'s
	 * `regFromURI`/`hasAuth`): the walk {@link NpmConfig.credentialFor} uses,
	 * deepest key first, each level with its trailing slash and then without
	 * it, **stopping at the first key that holds any auth**: an `_authToken`,
	 * an `_auth`, a `username` with a `_password`, or a `certfile` with a
	 * `keyfile`. The answer is that key's `certfile`/`keyfile` pair, or `None`
	 * when the stopping key holds a credential but no pair. A lone
	 * `certfile`, or a pnpm-only `ca`, does not stop the walk, and npm reads
	 * nothing else here.
	 *
	 * **pnpm** (`packageManager: "pnpm"`; `pickSettingByUrl`): only keys
	 * ending in `/`, from the URL's directory (`https://host/a/b.tgz` tries
	 * `//host/a/`) up to `//host[:port]/`, then the same again with the port
	 * removed, so `//host/:cert` also applies to `https://host:8443/`. The
	 * first key holding any of the six fields is the answer, all of its fields
	 * together; a credential does not stop the walk. Keys written as a whole
	 * URL (`https://host/:cafile`) are not matched.
	 *
	 * Neither rule reaches another host: a lookalike host, another host's path
	 * or a different port (npm) never matches. See {@link NpmRegistryTls} for
	 * which field each manager reads.
	 *
	 * @param url - The request URL, such as a package's registry URL.
	 * @param options - Which package manager's rules to follow; see {@link ProxyForOptions}.
	 */
	tlsFor(url: string, options: ProxyForOptions = {}): Option.Option<NpmRegistryTls> {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			return Option.none();
		}
		if (parsed.protocol !== "https:") return Option.none();
		const present = (name: string): boolean => {
			const value = Object.hasOwn(this.settings, name) ? this.settings[name] : undefined;
			return value !== undefined && value !== "";
		};
		const presentSecret = (name: string): boolean => {
			const value = this.secret(name);
			return value !== undefined && Redacted.value(value) !== "";
		};
		if (options.packageManager === "pnpm") {
			for (const key of pnpmTlsKeys(parsed)) {
				const fields: Record<string, string | Redacted.Redacted<string>> = {};
				for (const field of REGISTRY_TLS_FIELDS) {
					const name = `${key}:${field}`;
					if (field === "cert" || field === "key") {
						const value = this.secret(name);
						if (value !== undefined && presentSecret(name)) fields[field] = value;
					} else if (present(name)) {
						fields[field] = this.settings[name] as string;
					}
				}
				if (Object.keys(fields).length > 0) return Option.some(NpmRegistryTls.make(fields));
			}
			return Option.none();
		}
		const keys = nerfDartKeys(url);
		if (keys === undefined) return Option.none();
		for (const key of keys) {
			const pair = present(`${key}:certfile`) && present(`${key}:keyfile`);
			const credential =
				presentSecret(`${key}:_authToken`) ||
				presentSecret(`${key}:_auth`) ||
				(present(`${key}:username`) && presentSecret(`${key}:_password`));
			if (pair) {
				return Option.some(
					NpmRegistryTls.make({
						certfile: this.settings[`${key}:certfile`] as string,
						keyfile: this.settings[`${key}:keyfile`] as string,
					}),
				);
			}
			if (credential) return Option.none();
		}
		return Option.none();
	}

	/**
	 * Whether a credential may travel to `url` at all: `https:` always,
	 * `http:` only to a host and port a configured registry names with an
	 * `http:` URL, any other scheme never.
	 */
	private allowsScheme(url: string): boolean {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			return false;
		}
		if (parsed.protocol === "https:") return true;
		if (parsed.protocol !== "http:") return false;
		for (const [key, value] of Object.entries(this.settings)) {
			if (key !== "registry" && !key.endsWith(":registry")) continue;
			try {
				const registry = new URL(value);
				if (registry.protocol === "http:" && registry.host === parsed.host) return true;
			} catch {
				// An unparseable registry opens nothing.
			}
		}
		return false;
	}

	private secret(key: string): Redacted.Redacted<string> | undefined {
		return Object.hasOwn(this.secrets, key) ? this.secrets[key] : undefined;
	}

	/**
	 * Resolves a configuration from npmrc texts and the environment, with no IO.
	 *
	 * @remarks
	 * `sources` are lowest precedence first (global, user, project); the
	 * environment's `npm_config_*` settings apply on top of all of them, unless
	 * `options.npmEnvironment` is `false`. Fails `"missing-env"` when a
	 * credential names an unset variable.
	 *
	 * @param sources - npmrc layers, lowest precedence first.
	 * @param env - The environment, for `npm_config_*` and `${VAR}`.
	 * @param options - See {@link NpmConfigSourcesOptions}.
	 */
	static fromSourcesResult(
		sources: ReadonlyArray<NpmConfigSource>,
		env: Readonly<Record<string, string | undefined>>,
		options: NpmConfigSourcesOptions = {},
	): Result.Result<NpmConfig, NpmConfigError> {
		const settings: Record<string, string> = {};
		const secrets: Record<string, Redacted.Redacted<string>> = {};
		const files: Array<string> = [];
		const lists: Record<string, Array<string>> = {};
		const variables: NpmConfigSource | undefined =
			options.npmEnvironment === false ? undefined : { text: envLayer(env) };
		for (const source of variables === undefined ? sources : [...sources, variables]) {
			const parsed = parseSource(source, env, source !== variables);
			if (Result.isFailure(parsed)) return Result.fail(parsed.failure);
			if (source.path !== undefined) files.push(source.path);
			// A source shadows a key of the sources below it as a whole.
			const arrayKeys = new Set(parsed.success.filter(({ array }) => array).map(({ key }) => key));
			const own: Record<string, Array<Pair>> = {};
			// `ini` folds a key into a list at its first `[]` line: a scalar line
			// before that replaces the scalar it follows, a later one is appended.
			const folded = new Set<string>();
			for (const key of new Set(parsed.success.map(({ key }) => key))) {
				delete lists[key];
				delete secrets[`${key}[]`];
			}
			for (const pair of parsed.success) {
				const { key, value, array, stripped } = pair;
				if (arrayKeys.has(key)) {
					if (array) folded.add(key);
					const before = Object.hasOwn(own, key) && folded.has(key) ? (own[key] as Array<Pair>) : [];
					Object.defineProperty(own, key, {
						value: [...before, pair],
						writable: true,
						enumerable: true,
						configurable: true,
					});
				}
				if (array) continue;
				// Own data properties only: a `__proto__` key in an npmrc must not
				// reach the prototype of either map.
				const define = (target: Record<string, unknown>, stored: unknown) =>
					Object.defineProperty(target, key, { value: stored, writable: true, enumerable: true, configurable: true });
				// A later layer replaces the key in both maps, so a lower layer's
				// userinfo cannot outlive the URL that carried it.
				delete secrets[key];
				delete settings[key];
				if (isSecretKey(key)) {
					define(secrets, Redacted.make(value));
					continue;
				}
				// URL userinfo (`https://user:pass@host/`, or `user:pass@host`
				// for a scheme-less proxy) is a password in the clear: the
				// setting keeps the URL without it, and the value npm reads is
				// held redacted under the same key.
				if (stripped !== undefined) define(secrets, Redacted.make(value));
				define(settings, stripped ?? value);
			}
			for (const key of Object.keys(own)) {
				const values = own[key] as ReadonlyArray<Pair>;
				const secret = isSecretKey(key);
				// The rule for a scalar, line by line: a credential's list is not held
				// plain at all, and a URL's userinfo is removed from its line.
				if (secret || values.some(({ stripped }) => stripped !== undefined)) {
					secrets[`${key}[]`] = Redacted.make(JSON.stringify(values.map(({ value }) => value)));
				}
				if (secret) continue;
				Object.defineProperty(lists, key, {
					value: values.map(({ value, stripped }) => stripped ?? value),
					writable: true,
					enumerable: true,
					configurable: true,
				});
			}
		}
		return Result.succeed(NpmConfig.make({ settings, secrets, files, lists }));
	}

	/**
	 * Loads the configuration npm would use from `options.cwd`: the project,
	 * user and global npmrc and the environment.
	 *
	 * @remarks
	 * The project npmrc is `.npmrc` in the project directory, chosen in this
	 * order: `projectDir` when given; with `workspaceRoot: true`, the nearest
	 * directory at or above `cwd` holding a `pnpm-workspace.yaml` or a
	 * `package.json` with a `workspaces` field; otherwise (and when no
	 * workspace root is found) the nearest directory at or above `cwd` holding
	 * a `package.json` or a `node_modules`, else `cwd` itself. Relative
	 * `userconfig`, `globalconfig` and `prefix` settings resolve against that
	 * directory. The user npmrc is the
	 * `userconfig` setting or `~/.npmrc`; the global npmrc is the
	 * `globalconfig` setting or `<prefix>/etc/npmrc` (see
	 * {@link NpmConfigLoadOptions.globalPrefix}). A path setting starting `~/`
	 * resolves against the home directory. A file that does not exist is
	 * skipped; one that cannot be read fails `"read"`. Every file is read once,
	 * even when two layers name the same path.
	 *
	 * @param options - See {@link NpmConfigLoadOptions}.
	 */
	static readonly load = Effect.fn("effected.npm.NpmConfig.load")(function* (options: NpmConfigLoadOptions) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const env = options.env;
		const home = options.home ?? env.HOME ?? env.USERPROFILE;

		const read = (file: string): Effect.Effect<NpmConfigSource | undefined, NpmConfigError> =>
			fs.readFileString(file).pipe(
				Effect.map((text): NpmConfigSource | undefined => ({ text, path: file })),
				Effect.catchTag("PlatformError", (error: PlatformError.PlatformError) =>
					error.reason._tag === "NotFound"
						? Effect.succeed(undefined)
						: Effect.fail(new NpmConfigError({ reason: "read", path: file, cause: error })),
				),
			);
		const resolveSetting = (value: string, base: string): string =>
			value.startsWith("~/") && home !== undefined ? path.join(home, value.slice(2)) : path.resolve(base, value);
		const settingIn = (layers: ReadonlyArray<NpmConfigSource | undefined>, key: string): string | undefined => {
			for (const layer of layers) {
				if (layer === undefined) continue;
				const parsed = parseSource(layer, env);
				if (Result.isFailure(parsed)) continue;
				// The last occurrence wins within a file, as in the merge.
				let found: string | undefined;
				for (const { key: name, value } of parsed.success) if (name === key) found = value;
				if (found !== undefined) return found;
			}
			return undefined;
		};

		// A probe that cannot answer is "not here", as npm's own walk treats it.
		const has = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));
		const isWorkspaceRoot = (dir: string) =>
			Effect.gen(function* () {
				if (yield* has(path.join(dir, "pnpm-workspace.yaml"))) return true;
				const manifest = yield* fs
					.readFileString(path.join(dir, "package.json"))
					.pipe(Effect.orElseSucceed(() => undefined));
				return manifest !== undefined && declaresWorkspaces(manifest);
			});
		const isPackageDir = (dir: string) =>
			Effect.gen(function* () {
				return (yield* has(path.join(dir, "package.json"))) || (yield* has(path.join(dir, "node_modules")));
			});
		/** The nearest directory at or above `start` that `matches`, if any. */
		const ascend = (start: string, matches: (dir: string) => Effect.Effect<boolean>) =>
			Effect.gen(function* () {
				for (let dir = start; ; ) {
					if (yield* matches(dir)) return dir;
					const parent = path.dirname(dir);
					if (parent === dir) return undefined;
					dir = parent;
				}
			});

		// The project directory: an explicit one, else the workspace root when
		// asked for, else npm's `localPrefix`.
		const cwd = path.resolve(options.cwd);
		const projectDir =
			options.projectDir !== undefined
				? path.resolve(cwd, options.projectDir)
				: ((options.workspaceRoot === true ? yield* ascend(cwd, isWorkspaceRoot) : undefined) ??
					(yield* ascend(cwd, isPackageDir)) ??
					cwd);

		const environment: NpmConfigSource = { text: envLayer(env) };
		const projectFile = path.join(projectDir, ".npmrc");
		const project = yield* read(projectFile);

		const userSetting = settingIn([environment, project], "userconfig");
		const userFile =
			userSetting !== undefined
				? resolveSetting(userSetting, projectDir)
				: home !== undefined
					? path.join(home, ".npmrc")
					: undefined;
		const user = userFile === undefined || userFile === projectFile ? undefined : yield* read(userFile);

		const globalSetting = settingIn([environment, project, user], "globalconfig");
		const prefix = settingIn([environment, project, user], "prefix") ?? options.globalPrefix;
		const globalFile =
			globalSetting !== undefined
				? resolveSetting(globalSetting, projectDir)
				: prefix !== undefined
					? path.join(resolveSetting(prefix, projectDir), "etc", "npmrc")
					: undefined;
		const global =
			globalFile === undefined || globalFile === projectFile || globalFile === userFile
				? undefined
				: yield* read(globalFile);

		const sources = [global, user, project].filter((source): source is NpmConfigSource => source !== undefined);
		return yield* Effect.fromResult(NpmConfig.fromSourcesResult(sources, env));
	}, SpanSeal.seal);
}
