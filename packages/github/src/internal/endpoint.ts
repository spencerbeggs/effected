// Route and URL-template expansion: the request a route and its flat
// parameters describe.
//
// A port of `@octokit/endpoint` 11 (`merge`, `parse`, `util/url-template`,
// `util/add-query-parameters`, `util/extract-url-variable-names`), which this
// package sent every request through until it dropped octokit's runtime. The
// semantics are kept exactly, because the rest of the package is written
// against them:
//
// - `method`, `baseUrl`, `url`, `headers`, `request` and `mediaType` in the
//   flat parameters are read as the request itself, and the route's own
//   method and URL give way to a `method` or `url` parameter;
// - every parameter the URL template names is consumed as the path and never
//   sent again;
// - what remains goes to the query string for GET and HEAD, and to the JSON
//   body for every other method (DELETE included), where a `data` parameter
//   replaces the whole body;
// - path parameters are percent-encoded with `encodeURIComponent` plus
//   `!'()*`, and the `+` and `#` operators use the reserved encoding.
//
// `__test__/endpoint.test.ts` compares this module with
// `@octokit/endpoint` (a devDependency, the oracle) over every route string
// the package sends, so the encoding cannot drift.

/** A request as it goes on the wire, before its body is serialized. @internal */
export interface EndpointRequest {
	readonly method: string;
	readonly url: string;
	readonly headers: Record<string, unknown>;
	readonly body?: unknown;
}

/** What every request starts from: the base URL and the default headers. @internal */
export interface EndpointDefaults {
	readonly baseUrl: string;
	readonly headers: Readonly<Record<string, string>>;
}

/** The `accept` header GitHub's REST API answers JSON for. @internal */
export const DEFAULT_ACCEPT = "application/vnd.github.v3+json";

type Options = Record<string, unknown>;

/** `value` as a string-keyed record when it is any non-null object. @internal */
export const asRecord = (value: unknown): Options | undefined =>
	typeof value === "object" && value !== null ? (value as Options) : undefined;

const lowercaseKeys = (object: unknown): Options => {
	const out: Options = {};
	const record = asRecord(object);
	if (record === undefined) return out;
	for (const key of Object.keys(record)) out[key.toLowerCase()] = record[key];
	return out;
};

/** A plain object or a null-prototype one, as `@octokit/endpoint` and `@octokit/request` test it. @internal */
export const isPlainObject = (value: unknown): value is Options => {
	if (typeof value !== "object" || value === null) return false;
	if (Object.prototype.toString.call(value) !== "[object Object]") return false;
	const proto: object | null = Object.getPrototypeOf(value);
	if (proto === null) return true;
	const Ctor = Object.hasOwn(proto, "constructor") && (proto as { constructor: unknown }).constructor;
	return (
		typeof Ctor === "function" &&
		Ctor instanceof Ctor &&
		Function.prototype.call(Ctor) === Function.prototype.call(value as never)
	);
};

const mergeDeep = (defaults: Options, options: Options): Options => {
	const result: Options = Object.assign({}, defaults);
	for (const key of Object.keys(options)) {
		const value = options[key];
		if (isPlainObject(value)) {
			const base = asRecord(defaults[key]);
			if (!(key in defaults) || base === undefined) Object.assign(result, { [key]: value });
			else result[key] = mergeDeep(base, value);
		} else {
			Object.assign(result, { [key]: value });
		}
	}
	return result;
};

const removeUndefined = (object: Options): void => {
	for (const key in object) {
		if (object[key] === undefined) delete object[key];
	}
};

const omit = (object: Options, keys: ReadonlyArray<string>): Options => {
	const result: Options = Object.create(null) as Options;
	for (const key of Object.keys(object)) {
		if (!keys.includes(key)) result[key] = object[key];
	}
	return result;
};

const merge = (defaults: Options, route: string, params: Options): Options => {
	const [method, url] = route.split(" ");
	const options: Options = Object.assign(url !== undefined ? { method, url } : { url: method }, params);
	const headers = lowercaseKeys(options.headers);
	options.headers = headers;
	removeUndefined(options);
	removeUndefined(headers);
	const merged = mergeDeep(defaults, options);
	if (options.url === "/graphql") {
		const mediaType = asRecord(merged.mediaType) ?? {};
		const previews = Array.isArray(mediaType.previews) ? (mediaType.previews as ReadonlyArray<unknown>) : [];
		merged.mediaType = { ...mediaType, previews: previews.map((preview) => String(preview).replace(/-preview/, "")) };
	}
	return merged;
};

// RFC 6570 expansion, as `@octokit/endpoint`'s `url-template` does it.

const encodeReserved = (text: string): string =>
	text
		.split(/(%[0-9A-Fa-f]{2})/g)
		.map((part) => (/%[0-9A-Fa-f]/.test(part) ? part : encodeURI(part).replace(/%5B/g, "[").replace(/%5D/g, "]")))
		.join("");

const encodeUnreserved = (text: string): string =>
	encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const encodeValue = (operator: string, value: string, key?: string): string => {
	const encoded = operator === "+" || operator === "#" ? encodeReserved(value) : encodeUnreserved(value);
	return key ? `${encodeUnreserved(key)}=${encoded}` : encoded;
};

const isDefined = (value: unknown): boolean => value !== undefined && value !== null;

const isKeyOperator = (operator: string): boolean => operator === ";" || operator === "&" || operator === "?";

const getValues = (context: Options, operator: string, key: string, modifier: string | undefined): Array<string> => {
	const value = context[key];
	const result: Array<string> = [];
	if (isDefined(value) && value !== "") {
		if (
			typeof value === "string" ||
			typeof value === "number" ||
			typeof value === "bigint" ||
			typeof value === "boolean"
		) {
			let text = value.toString();
			if (modifier && modifier !== "*") text = text.substring(0, Number.parseInt(modifier, 10));
			result.push(encodeValue(operator, text, isKeyOperator(operator) ? key : ""));
		} else if (modifier === "*") {
			if (Array.isArray(value)) {
				for (const item of value.filter(isDefined)) {
					result.push(encodeValue(operator, item as string, isKeyOperator(operator) ? key : ""));
				}
			} else {
				const record = value as Options;
				for (const k of Object.keys(record)) {
					if (isDefined(record[k])) result.push(encodeValue(operator, record[k] as string, k));
				}
			}
		} else {
			const parts: Array<string> = [];
			if (Array.isArray(value)) {
				for (const item of value.filter(isDefined)) parts.push(encodeValue(operator, item as string));
			} else {
				const record = value as Options;
				for (const k of Object.keys(record)) {
					if (isDefined(record[k])) {
						parts.push(encodeUnreserved(k));
						parts.push(encodeValue(operator, String(record[k])));
					}
				}
			}
			if (isKeyOperator(operator)) result.push(`${encodeUnreserved(key)}=${parts.join(",")}`);
			else if (parts.length !== 0) result.push(parts.join(","));
		}
	} else if (operator === ";") {
		if (isDefined(value)) result.push(encodeUnreserved(key));
	} else if (value === "" && (operator === "&" || operator === "?")) {
		result.push(`${encodeUnreserved(key)}=`);
	} else if (value === "") {
		result.push("");
	}
	return result;
};

const OPERATORS = ["+", "#", ".", "/", ";", "?", "&"];

/** Expand a URL template against `context`. @internal */
export const expandTemplate = (template: string, context: Options): string => {
	const expanded = template.replace(/\{([^{}]+)\}|([^{}]+)/g, (_, expression: string | undefined, literal: string) => {
		if (!expression) return encodeReserved(literal);
		let operator = "";
		let body = expression;
		if (OPERATORS.includes(body.charAt(0))) {
			operator = body.charAt(0);
			body = body.slice(1);
		}
		const values: Array<string> = [];
		for (const variable of body.split(/,/g)) {
			const match = /([^:*]*)(?::(\d+)|(\*))?/.exec(variable);
			values.push(...getValues(context, operator, match?.[1] ?? "", match?.[2] ?? match?.[3]));
		}
		if (operator && operator !== "+") {
			const separator = operator === "?" ? "&" : operator === "#" ? "," : operator;
			return (values.length !== 0 ? operator : "") + values.join(separator);
		}
		return values.join(",");
	});
	return expanded === "/" ? expanded : expanded.replace(/\/$/, "");
};

/** The names a URL template's expressions mention, operators and modifiers stripped. */
const urlVariableNames = (url: string): ReadonlyArray<string> =>
	(url.match(/\{[^{}]+\}/g) ?? []).flatMap((name) => name.replace(/(?:^\W+)|(?:(?<!\W)\W+$)/g, "").split(/,/));

const addQueryParameters = (url: string, parameters: Options): string => {
	const names = Object.keys(parameters);
	if (names.length === 0) return url;
	const separator = /\?/.test(url) ? "&" : "?";
	return (
		url +
		separator +
		names
			.map((name) =>
				name === "q"
					? `q=${String(parameters.q).split("+").map(encodeURIComponent).join("+")}`
					: `${name}=${encodeURIComponent(String(parameters[name]))}`,
			)
			.join("&")
	);
};

const REQUEST_OPTION_KEYS = ["method", "baseUrl", "url", "headers", "request", "mediaType"];

const parse = (options: Options): EndpointRequest => {
	const method = String(options.method).toUpperCase();
	let url = String(options.url || "/").replace(/:([a-z]\w+)/g, "{$1}");
	const headers: Options = Object.assign({}, options.headers);
	const mediaType = asRecord(options.mediaType) ?? {};
	const parameters = omit(options, REQUEST_OPTION_KEYS);
	const names = urlVariableNames(url);
	url = expandTemplate(url, parameters);
	if (!/^http/.test(url)) url = String(options.baseUrl) + url;
	const omitted = [...Object.keys(options).filter((option) => names.includes(option)), "baseUrl"];
	const remaining = omit(parameters, omitted);
	const accept = typeof headers.accept === "string" ? headers.accept : String(headers.accept);
	if (!/application\/octet-stream/i.test(accept)) {
		const format = typeof mediaType.format === "string" ? mediaType.format : "";
		if (format) {
			headers.accept = accept
				.split(/,/)
				.map((entry) =>
					entry.replace(/application\/vnd(\.\w+)(\.v3)?(\.\w+)?(\+json)?$/, `application/vnd$1$2.${format}`),
				)
				.join(",");
		}
		const previews = Array.isArray(mediaType.previews) ? (mediaType.previews as ReadonlyArray<string>) : [];
		if (url.endsWith("/graphql") && previews.length > 0) {
			const fromAccept = String(headers.accept).match(/(?<![\w-])[\w-]+(?=-preview)/g) ?? [];
			headers.accept = [...fromAccept, ...previews]
				.map((preview) => `application/vnd.github.${preview}-preview${format ? `.${format}` : "+json"}`)
				.join(",");
		}
	}
	let body: unknown;
	if (method === "GET" || method === "HEAD") {
		url = addQueryParameters(url, remaining);
	} else if ("data" in remaining) {
		body = remaining.data;
	} else if (Object.keys(remaining).length > 0) {
		body = remaining;
	}
	if (!headers["content-type"] && body !== undefined) headers["content-type"] = "application/json; charset=utf-8";
	if ((method === "PATCH" || method === "PUT") && body === undefined) body = "";
	return body === undefined ? { method, url, headers } : { method, url, headers, body };
};

/**
 * The request `route` and `params` describe, over `defaults`.
 *
 * @remarks
 * Throws on a parameter it cannot expand (a value whose `toString` throws, a
 * non-string value under a `+` or `#` operator), as `@octokit/endpoint` does;
 * the confinement check catches it and refuses the call. One deliberate
 * difference: a `q` that is not a string is stringified, where octokit throws.
 *
 * @internal
 */
export const endpoint = (defaults: EndpointDefaults, route: string, params: Readonly<Options>): EndpointRequest =>
	parse(
		merge(
			{
				method: "GET",
				baseUrl: defaults.baseUrl,
				headers: { ...defaults.headers },
				mediaType: { previews: [], format: "" },
			},
			route,
			{ ...params },
		),
	);
