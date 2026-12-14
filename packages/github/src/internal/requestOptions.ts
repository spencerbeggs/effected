// The parameter names the client reads as REQUEST OPTIONS rather than as body
// fields, for the open-map write paths: `GitHubRepository`'s settings and
// `DeploymentEnvironment.upsert`'s config.
//
// The client takes a route's path parameters, its body fields and its transport
// options in ONE flat object, an octokit convention its route expansion keeps
// (`internal/endpoint.ts`, a port of @octokit/endpoint 11, pinned against it by
// `__test__/endpoint.test.ts`). The expansion then splits it:
//
// - `parse` removes `method`,
//   `baseUrl`, `url`, `headers`, `request` and `mediaType` from the parameters
//   before anything else, and reads them as the request itself: `url` and
//   `baseUrl` pick the host, `method` the verb, `headers` the headers (the
//   transport sets `authorization` after them), `mediaType` the accept header.
// - It then expands the URL template with the remaining parameters and drops
//   every key the template names, so a body key
//   called `owner` or `repo` is consumed as the path coordinate and never sent.
// - Of what remains, a key called `data` REPLACES the whole body.
// - `request` was octokit's per-request option bag (`request.fetch` swapped
//   the fetch implementation that received the authenticated request). The
//   transport reads nothing from it, but it stays refused: it is an option
//   name, never a body field.
//
// So an untrusted map spread into the parameters can redirect the
// authenticated request to another host (the token travels with it), replace
// its body, or rewrite its path. The write paths send settings as the `data`
// body, where no key is ever read as an option; refusing these names as well
// is defence in depth, and keeps a refused key out of what is reported sent.

/**
 * The options the route expansion's `parse` reads off the flat parameter
 * object, plus `data`, which replaces the body.
 *
 * @internal
 */
export const OCTOKIT_REQUEST_OPTION_KEYS: ReadonlySet<string> = new Set([
	"method",
	"baseUrl",
	"url",
	"headers",
	"request",
	"mediaType",
	"data",
]);

/**
 * The template parameters of `PATCH /repos/{owner}/{repo}`, which the route
 * consumes as the path and never sends.
 *
 * @internal
 */
export const REPOSITORY_PATCH_ROUTE_PARAMS: ReadonlySet<string> = new Set(["owner", "repo"]);

/**
 * The template parameters of
 * `PUT /repos/{owner}/{repo}/environments/{environment_name}`, which the route
 * consumes as the path and never sends.
 *
 * @internal
 */
export const ENVIRONMENT_PUT_ROUTE_PARAMS: ReadonlySet<string> = new Set(["owner", "repo", "environment_name"]);

/**
 * Why a key of an open body map may not be sent on a route whose template
 * names `routeParams`, or `undefined` when it may.
 *
 * @remarks
 * `noun` names what the map holds, with its article ("a repository setting",
 * "an environment setting"), in the reason. `__proto__` is refused for a different reason:
 * assigning it to a body object sets the object's prototype instead of a
 * field, so the key would vanish from the wire while being reported sent.
 *
 * @internal
 */
export const reservedBodyKey = (key: string, routeParams: ReadonlySet<string>, noun: string): string | undefined =>
	OCTOKIT_REQUEST_OPTION_KEYS.has(key)
		? `is an octokit request option, not ${noun}`
		: routeParams.has(key)
			? `is the route's own path parameter, not ${noun}`
			: key === "__proto__"
				? "would set the body's prototype instead of a field"
				: undefined;

/**
 * Why a repository-settings key may not be sent, or `undefined` when it may.
 *
 * @internal
 */
export const reservedSettingKey = (key: string): string | undefined =>
	reservedBodyKey(key, REPOSITORY_PATCH_ROUTE_PARAMS, "a repository setting");

/**
 * The request options the raw surface (`request`, `requestDecoded`,
 * `paginate`, `paginateStream`) lets a caller pass: the two typed
 * `Rest.RequestExtras`, and `data`, which replaces the body but cannot move
 * the request.
 *
 * @internal
 */
export const RAW_PASSTHROUGH_OPTION_KEYS: ReadonlySet<string> = new Set(["headers", "mediaType", "data"]);

/**
 * Why a parameter of a raw-surface call may not be sent, or `undefined` when
 * it may.
 *
 * @remarks
 * The rest of {@link OCTOKIT_REQUEST_OPTION_KEYS}: `baseUrl` and `url` pick
 * the host the token goes to, `request` swaps the fetch that receives it, and
 * `method` overrides the route's verb. None is in the raw surface's type, so
 * one arriving here came through a cast or an untyped object. A route whose
 * own body has a field called `url` (a webhook's configuration) sends it
 * inside `data`, where the transport never reads it as an option.
 *
 * @internal
 */
export const reservedRawParam = (key: string): string | undefined =>
	OCTOKIT_REQUEST_OPTION_KEYS.has(key) && !RAW_PASSTHROUGH_OPTION_KEYS.has(key)
		? key === "url"
			? "is read by octokit as the request URL; send a body field called url inside data"
			: "is an octokit request option the raw surface does not accept"
		: undefined;
