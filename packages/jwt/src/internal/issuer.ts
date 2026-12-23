// The one scheme rule for an issuer URL, shared by `JwksResolver` (which
// enforces it) and `TestIssuer` (which refuses to build an issuer the
// resolver would refuse): `https:`, or plain http to the local host only.

// `URL` keeps the brackets of an IPv6 host.
const LOOPBACK: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether `issuer` is `http://localhost`, `http://127.0.0.1` or `http://[::1]`.
 *
 * @internal
 */
export const isLocalIssuer = (issuer: string): boolean => {
	try {
		const url = new URL(issuer);
		return url.protocol === "http:" && LOOPBACK.has(url.hostname);
	} catch {
		return false;
	}
};

/**
 * The protocol of `url`, or `undefined` when it does not parse.
 *
 * @internal
 */
export const protocolOf = (url: string): string | undefined => {
	try {
		return new URL(url).protocol;
	} catch {
		return undefined;
	}
};

/**
 * Whether `issuer` is one `JwksResolver` will discover keys for.
 *
 * @internal
 */
export const isAcceptedIssuer = (issuer: string): boolean => protocolOf(issuer) === "https:" || isLocalIssuer(issuer);

/**
 * The issuer as a span attribute: userinfo, query and fragment removed.
 *
 * @remarks
 * `HttpRedaction.url` masks only the query values it knows to be sensitive and leaves the rest, so it is not enough for
 * a value that may carry a caller's own parameters. A value `URL` cannot parse, or one with no host, is not recorded.
 *
 * @internal
 */
export const issuerAttribute = (issuer: string): string => {
	if (!URL.canParse(issuer)) return "(unparsable)";
	const url = new URL(issuer);
	// An opaque path (`x:u:tok@h/p`) parses with no host and keeps the whole value as its path, credential included.
	if (url.host === "") return "(unparsable)";
	url.username = "";
	url.password = "";
	url.search = "";
	url.hash = "";
	return url.href;
};
