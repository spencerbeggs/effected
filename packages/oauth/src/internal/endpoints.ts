// Which addresses a secret may be sent to.

const LOOPBACK: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

const isLoopbackHttp = (url: URL): boolean => url.protocol === "http:" && LOOPBACK.has(url.hostname);

const parse = (text: string): URL | undefined => (URL.canParse(text) ? new URL(text) : undefined);

/** Whether `issuer` is https, or http on a loopback host. */
export const isSecureIssuer = (issuer: string): boolean => {
	const url = parse(issuer);
	return url !== undefined && (url.protocol === "https:" || isLoopbackHttp(url));
};

/** Whether `endpoint` is https, or http on a loopback host for an issuer that is itself http on one. */
export const isSecureEndpoint = (issuer: string, endpoint: string): boolean => {
	const from = parse(issuer);
	const url = parse(endpoint);
	return (
		url !== undefined &&
		(url.protocol === "https:" || (isLoopbackHttp(url) && from !== undefined && isLoopbackHttp(from)))
	);
};

/** The issuer as an error may show it: its origin and path, with nothing in it that could be a credential. */
export const shownIssuer = (issuer: string): string => {
	const url = parse(issuer);
	return url === undefined || url.host === "" ? "(unparsable)" : `${url.protocol}//${url.host}${url.pathname}`;
};
