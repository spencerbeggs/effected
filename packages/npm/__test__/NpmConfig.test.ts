import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option, PlatformError, Redacted, Result } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { NpmConfigSource } from "../src/NpmConfig.js";
import { NpmConfig, NpmConfigError } from "../src/NpmConfig.js";
import { DEFAULT_REGISTRY, NpmRegistry } from "../src/NpmRegistry.js";
import type { RegistryCredential } from "../src/RegistryCredential.js";

const NPM_TOKEN = "npm_SECRET_public_registry_token";
/** An npmrc env expression, `${name}`, spelled so no plain string literal carries a placeholder. */
const ref = (name: string): string => `$\{${name}}`;
const ACME_TOKEN = "acme_SECRET_private_token";

const config = (sources: ReadonlyArray<string | NpmConfigSource>, env: Record<string, string> = {}): NpmConfig => {
	const result = NpmConfig.fromSourcesResult(
		sources.map((source) => (typeof source === "string" ? { text: source } : source)),
		env,
	);
	if (Result.isFailure(result)) throw new Error(`unexpected failure: ${result.failure.message}`);
	return result.success;
};

/** The credential's secret, for assertions, or undefined. */
const secretOf = (
	credential: Option.Option<RegistryCredential> | RegistryCredential | undefined,
): string | undefined => {
	const value =
		credential === undefined ? undefined : Option.isOption(credential) ? Option.getOrUndefined(credential) : credential;
	if (value === undefined) return undefined;
	return value.kind === "token" ? Redacted.value(value.token) : Redacted.value(value.encoded);
};

describe("NpmConfig registries", () => {
	it("defaults to the public registry, and honours registry and @scope:registry", () => {
		assert.strictEqual(config([]).registry, DEFAULT_REGISTRY);
		const c = config(["registry=https://mirror.example/", "@acme:registry=https://npm.acme.dev/"]);
		assert.strictEqual(c.registryFor("left-pad"), "https://mirror.example/");
		assert.strictEqual(c.registryFor("@acme/widget"), "https://npm.acme.dev/");
		assert.strictEqual(c.registryFor("@other/widget"), "https://mirror.example/");
	});

	it("applies precedence: later sources over earlier, npm_config_* over all", () => {
		const c = config(["registry=https://global/", "registry=https://user/"]);
		assert.strictEqual(c.registry, "https://user/");
		const withEnv = config(["registry=https://user/"], { npm_config_registry: "https://env/" });
		assert.strictEqual(withEnv.registry, "https://env/");
		const upper = config([], { NPM_CONFIG_REGISTRY: "https://upper/" });
		assert.strictEqual(upper.registry, "https://upper/");
	});

	it("reads ini comments and quoting the way npm's ini parser does", () => {
		const c = config([
			[
				"; comment",
				"# comment",
				'registry = "https://quoted/" ',
				"@a:registry=https://a/ ; trailing",
				"[section]",
				"registry=https://ignored/",
			].join("\n"),
		]);
		assert.strictEqual(c.registry, "https://quoted/");
		assert.strictEqual(c.registryFor("@a/x"), "https://a/");
	});
});

describe("NpmConfig env substitution", () => {
	it("substitutes a variable, empties an optional one, and keeps an escaped expression", () => {
		const c = config(
			[`registry=https://${ref("HOST")}/`, `@a:registry=https://a${ref("SUFFIX?")}/`, `@b:registry=\\${ref("HOST")}`],
			{
				HOST: "env.example",
			},
		);
		assert.strictEqual(c.registry, "https://env.example/");
		assert.strictEqual(c.registryFor("@a/x"), "https://a/");
		assert.strictEqual(c.registryFor("@b/x"), ref("HOST"));
	});

	it("leaves an unset variable as written in an ordinary setting, as npm does", () => {
		assert.strictEqual(config([`registry=https://${ref("UNSET")}/`]).registry, `https://${ref("UNSET")}/`);
	});

	it("fails missing-env for a credential naming an unset variable, naming the variable and file but no value", () => {
		const result = NpmConfig.fromSourcesResult(
			[{ text: `//registry.npmjs.org/:_authToken=${ref("NPM_TOKEN")}`, path: "/home/u/.npmrc" }],
			{},
		);
		assert.isTrue(Result.isFailure(result));
		const error = (result as Result.Failure<NpmConfig, NpmConfigError>).failure;
		assert.instanceOf(error, NpmConfigError);
		assert.strictEqual(error.reason, "missing-env");
		assert.strictEqual(error.variable, "NPM_TOKEN");
		assert.strictEqual(error.path, "/home/u/.npmrc");
		assert.include(error.message, "NPM_TOKEN");
	});

	it("substitutes a credential from the environment", () => {
		const c = config([`//registry.npmjs.org/:_authToken=${ref("NPM_TOKEN")}`], { NPM_TOKEN });
		assert.strictEqual(secretOf(c.credentialFor("https://registry.npmjs.org/left-pad")), NPM_TOKEN);
	});
});

describe("NpmConfig without the npm_config_* layer", () => {
	const env = { npm_config_registry: "https://env.example/", HOST: "file.example" };

	it("reads npm_config_* by default, and skips it with npmEnvironment: false", () => {
		const sources = [{ text: `registry=https://${ref("HOST")}/` }];
		const npm = NpmConfig.fromSourcesResult(sources, env);
		const pnpm = NpmConfig.fromSourcesResult(sources, env, { npmEnvironment: false });
		assert.isTrue(Result.isSuccess(npm) && Result.isSuccess(pnpm));
		assert.strictEqual((npm as Result.Success<NpmConfig, NpmConfigError>).success.registry, "https://env.example/");
		// The variable layer is gone, while `env` still serves `${VAR}` substitution.
		assert.strictEqual((pnpm as Result.Success<NpmConfig, NpmConfigError>).success.registry, "https://file.example/");
	});
});

// The answers are npm 11.21.3's: `@npmcli/config` loaded over the same npmrc texts.
describe("NpmConfig.list folds one source and shadows the ones below it, as npm does", () => {
	it.each<readonly [label: string, sources: ReadonlyArray<string>, expected: ReadonlyArray<string>]>([
		["scalar then scalar", ["k=*\nk=a"], ["a"]],
		["scalar then array", ["k=a\nk[]=c"], ["a", "c"]],
		["two scalars then array", ["k=*\nk=a\nk[]=c"], ["a", "c"]],
		["array then scalar", ["k[]=a\nk=b"], ["a", "b"]],
		["array then two scalars", ["k[]=a\nk=b\nk=c"], ["a", "b", "c"]],
		["scalars around an array", ["k=*\nk=a\nk[]=b\nk=c"], ["a", "b", "c"]],
		["project scalar over user array", ["k[]=*", "k=p"], ["p"]],
		["project array over user scalar", ["k=*", "k[]=p"], ["p"]],
		["project scalars and array over user", ["k=*\nk[]=u", "k=*\nk=p\nk[]=q"], ["p", "q"]],
		["user only", ["k=*\nk=u\nk[]=v", "other=1"], ["u", "v"]],
	])("%s", (_label, sources, expected) => {
		const named = sources.map((text) => text.replaceAll(/^k/gm, "min-release-age-exclude"));
		assert.deepStrictEqual(config(named).list("min-release-age-exclude"), expected);
	});

	it("keeps a password out of settings when an undecodable quoted URL keeps its quotes", () => {
		const c = config(['registry="https://user:hunter2@host/\\#x"']);
		assert.strictEqual(c.settings.registry, '"https://host/\\#x"');
		assert.isFalse(JSON.stringify(c.settings).includes("hunter2"));
		const key = config(['"//host/\\#x/:_authToken"=hunter2']);
		assert.isFalse(JSON.stringify(key.settings).includes("hunter2"));
	});
});

describe("NpmConfig keeps a secret out of every plain field, whatever form it is written in", () => {
	const SECRET = "hunter2_SECRET";
	const plain = (c: NpmConfig): string => JSON.stringify([c.settings, c.lists, c.files]);

	it.each<
		readonly [label: string, text: string, secretKey: string, left: Partial<Record<"settings" | "lists", unknown>>]
	>([
		[
			"an undecodable quoted proxy without a scheme",
			`https-proxy="//CORP\\alice:${SECRET}@proxy:3128"`,
			"https-proxy",
			{ settings: { "https-proxy": '"//proxy:3128"' } },
		],
		[
			"a quoted proxy followed by a comment",
			`https-proxy="//alice:${SECRET}@p:3128" # note`,
			"https-proxy",
			{ settings: { "https-proxy": '"//p:3128"' } },
		],
		[
			"an undecodable quoted proxy without slashes",
			`proxy="CORP\\alice:${SECRET}@proxy:3128"`,
			"proxy",
			{ settings: { proxy: '"proxy:3128"' } },
		],
		["a bare proxy", `proxy=alice:${SECRET}@proxy:3128`, "proxy", { settings: { proxy: "proxy:3128" } }],
		["a bare proxy after //", `proxy=//alice:${SECRET}@proxy:3128`, "proxy", { settings: { proxy: "//proxy:3128" } }],
		["a proxy URL", `proxy=http://alice:${SECRET}@proxy:3128`, "proxy", { settings: { proxy: "http://proxy:3128" } }],
		["a # in the password", `proxy="http://u:${SECRET}#x@p"`, "proxy", { settings: { proxy: "http://p" } }],
		[
			"a # after digits in the password",
			`proxy="http://u:1#${SECRET}@p"`,
			"proxy",
			{ settings: { proxy: "http://p" } },
		],
		["a / in the password", `proxy=http://u:${SECRET}/x@p`, "proxy", { settings: { proxy: "http://p" } }],
		["a ? and an @ in the password", `proxy=http://u:a@b?${SECRET}@p`, "proxy", { settings: { proxy: "http://p" } }],
		["a # in a bare proxy's password", `proxy="u:${SECRET}#x@p"`, "proxy", { settings: { proxy: "p" } }],
		[
			"a # in a registry's password",
			`registry="https://u:${SECRET}#x@r/"`,
			"registry",
			{ settings: { registry: "https://r/" } },
		],
		[
			"leading space in the quotes",
			`registry=" https://u:${SECRET}@r/"`,
			"registry",
			{ settings: { registry: " https://r/" } },
		],
		["a token on an array line", `//h/:_authToken[]=${SECRET}`, "//h/:_authToken[]", { settings: {}, lists: {} }],
		["an inline key on an array line", `key[]=${SECRET}`, "key[]", { settings: {}, lists: {} }],
		[
			"a proxy on an array line",
			`proxy[]=http://u:${SECRET}@p`,
			"proxy[]",
			{ settings: {}, lists: { proxy: ["http://p"] } },
		],
		[
			"a proxy scalar folded into a list",
			`proxy=http://u:${SECRET}@p\nproxy[]=http://q`,
			"proxy[]",
			{ settings: { proxy: "http://p" }, lists: { proxy: ["http://p", "http://q"] } },
		],
		[
			"a token scalar folded into a list",
			`//h/:_authToken=${SECRET}\n//h/:_authToken[]=x`,
			"//h/:_authToken[]",
			{ settings: {}, lists: {} },
		],
	])("%s", (_label, text, secretKey, left) => {
		const c = config([text]);
		for (const rendered of [
			plain(c),
			String(c),
			JSON.stringify(c),
			inspect(c, { depth: 10 }),
			inspect(c.transport, { depth: 10 }),
		]) {
			assert.notInclude(rendered, SECRET);
		}
		if (left.settings !== undefined) assert.deepStrictEqual(c.settings, left.settings as typeof c.settings);
		assert.deepStrictEqual(c.lists, (left.lists ?? {}) as typeof c.lists);
		// The original is still there for a caller that unwraps it.
		assert.include(Redacted.value(c.secrets[secretKey] ?? Redacted.make("")), SECRET);

		const failed = NpmConfig.fromSourcesResult([{ text: `${text}\n//other/:_authToken=${ref("UNSET")}` }], {});
		if (Result.isSuccess(failed)) return assert.fail("an unset credential variable must fail");
		assert.notInclude(inspect(failed.failure, { depth: 10 }) + failed.failure.message, SECRET);
	});

	it("holds a list's original values as a JSON array, which a higher source replaces", () => {
		const user = `proxy[]=http://u:${SECRET}@p\nproxy[]=http://q`;
		const held = config([user]).secrets["proxy[]"] ?? Redacted.make("");
		assert.deepStrictEqual(JSON.parse(Redacted.value(held)), [`http://u:${SECRET}@p`, "http://q"]);
		for (const project of ["proxy=http://r", "proxy[]=http://r"]) {
			const layered = config([user, project]);
			assert.isFalse(Object.hasOwn(layered.secrets, "proxy[]"), project);
			assert.deepStrictEqual(layered.list("proxy"), ["http://r"]);
		}
	});

	it("leaves an @ that is not userinfo alone (control)", () => {
		const c = config([
			"registry=https://r.example:8443/@acme/npm/\nother=https://[::1]:4873/a@b\nemail=me@example.com\nca[]=a@b\nmin-release-age-exclude[]=@o/*",
		]);
		assert.strictEqual(c.registry, "https://r.example:8443/@acme/npm/");
		assert.strictEqual(c.settings.other, "https://[::1]:4873/a@b");
		assert.strictEqual(c.settings.email, "me@example.com");
		assert.deepStrictEqual(c.lists, { ca: ["a@b"], "min-release-age-exclude": ["@o/*"] });
		assert.deepStrictEqual(c.secrets, {});
	});
});

describe("NpmConfig holds no part of a credential plain, however the line is malformed", () => {
	const SECRET = "hunter2_SECRET";
	const renderings = (value: unknown): string =>
		[JSON.stringify(value), String(value), inspect(value, { depth: 10 })].join("\n");
	const everything = (c: NpmConfig): string =>
		[c.settings, c.lists, c, c.transport, c.targetFor("@s/a")].map(renderings).join("\n");

	const URL_KEYS = ["registry", "@s:registry", "proxy", "https-proxy", "http-proxy", "other"];
	const URLS: ReadonlyArray<readonly [value: string, left: string]> = [
		// The comment cut splits the password: npm reads `https://u:hunter2_SECRET`.
		[`https://u:${SECRET}#x@h/`, "https://"],
		[`https://u:${SECRET};x@h/`, "https://"],
		[`https://u:12#${SECRET}@h/`, "https://"],
		[`https://u:a@${SECRET}#x@h/`, "https://"],
		[`https://${SECRET}#x@h/`, "https://"],
		[`'https://u:${SECRET}@h/' # n`, "'https://h/'"],
		[`'https://u:${SECRET}@h/`, "'https://h/"],
		[`"https://u:${SECRET}@h/" # n`, '"https://h/"'],
		[`<https://u:${SECRET}@h/>`, "<https://h/>"],
		[`https:/u:${SECRET}@h/`, "https:/h/"],
		[`https:\\\\u:${SECRET}@h/`, "https:\\h/"],
		[`https:u:${SECRET}@h`, "https:h"],
	];
	for (const key of URL_KEYS) {
		it.each(URLS)(`${key}=%s`, (value, left) => {
			const c = config([`${key}=${value}`]);
			assert.notInclude(everything(c), SECRET);
			assert.strictEqual(c.settings[key], left);
			const listed = config([`${key}[]=${value}`]);
			assert.notInclude(everything(listed), SECRET);
			assert.deepStrictEqual(listed.list(key), [left]);
		});
	}

	it.each([
		// Not `localhost`, so the port may be the start of a password and the `#` inside it.
		`https://u:12#${SECRET}@h/`,
		`https://first.last:12#${SECRET}@h/`,
		`https://localhost.${SECRET}:12#x@h/`,
		// Not a lone `@` right after the `/`, so the password may hold the `/`.
		`https://u:/${SECRET}@h/`,
		`https://u:/@${SECRET}@h/`,
		`https://u:/@${SECRET}/x@h/`,
		`https://u:${SECRET}@b:/@h/`,
	])("a password that starts like a port or a scope: %s", (value) => {
		assert.notInclude(everything(config([`registry="${value}"\nother="${value}"`])), SECRET);
	});

	it("an @ after a # names no other host, except in a proxy, where everything before it is userinfo", () => {
		const c = config([`registry="https://${SECRET}#x@h/"\nproxy="https://${SECRET}#x@h/"`]);
		assert.notInclude(everything(c), SECRET);
		assert.deepStrictEqual(c.settings, { registry: "https://", proxy: "https://h/" });
	});

	it.each(["registry", "@s:registry", "proxy", "https-proxy"])("a URL in %s that ends inside its userinfo", (key) => {
		const c = config([`${key}=https://u:${SECRET}`]);
		assert.notInclude(everything(c), SECRET);
		assert.strictEqual(c.settings[key], "https://");
	});

	it.each<readonly [string, string]>([
		["proxy", `u:${SECRET}#x@p`],
		["proxy", `u:12#${SECRET}@p`],
		["proxy", `u:${SECRET}`],
		["https-proxy", `//u:${SECRET};x@p`],
	])("a proxy without a scheme cut short: %s=%s", (key, value) => {
		const c = config([`${key}=${value}`]);
		assert.notInclude(everything(c), SECRET);
		// What npm reads is still there, redacted, for the request.
		const held = Redacted.value(c.secrets[key] ?? Redacted.make(""));
		assert.strictEqual(held, value.replace(/[#;].*/, ""));
		const proxied = c.proxyFor("https://r/x", {});
		assert.strictEqual(Redacted.value(Option.getOrThrow(proxied)), held);
	});

	it.each([
		"//h/:_authtoken",
		"//h/:_AuthToken",
		"//h/:_token",
		"//h/:authToken",
		"//h/:auth",
		"//h/:password",
		"_token",
		"_authtoken",
		"_password2",
		"password",
		"otp",
		"KEY",
		'"//h/:_authToken\\x"',
		'"_auth\\x"',
	])("the key %s is a secret", (key) => {
		const c = config([`${key}=${SECRET}\n${key}[]=x`]);
		assert.notInclude(everything(c), SECRET);
		assert.deepStrictEqual(c.lists, {});
		const single = config([`${key}=${SECRET}`]);
		assert.deepStrictEqual(Object.values(single.secrets).map(Redacted.value), [SECRET]);
	});

	it.each(["NPM_CONFIG__AUTHTOKEN", "npm_config__authToken", "npm_config_password", "npm_config_//h/:_authtoken"])(
		"the variable %s is a secret",
		(name) => {
			const c = config([], { [name]: SECRET });
			assert.notInclude(everything(c), SECRET);
			assert.deepStrictEqual(Object.values(c.secrets).map(Redacted.value), [SECRET]);
		},
	);

	it.each([`[x]\n_auth=${SECRET}`, `[//h/]\n_authToken=${SECRET}`, `[x]\nproxy=u:${SECRET}@p`, `[x]\nkey=${SECRET}`])(
		"a sectioned credential: %s",
		(text) => {
			assert.notInclude(everything(config([text])), SECRET);
		},
	);

	it.each([
		`//h/:_authToken ${SECRET}`,
		`//h/:_authToken: ${SECRET}`,
		`//h/:_authToken:${SECRET}`,
		`//h/:_authToken a.${SECRET}`,
		`_auth ${SECRET}==`,
		`key: ${SECRET}`,
		`registry https://u:${SECRET}@h/`,
		`proxy u:${SECRET}@p`,
		`https-proxy: u:${SECRET}@p`,
		`https://u:${SECRET}@h/`,
		`//u:${SECRET}@h/:username=bob`,
		`//u:${SECRET}@h/:_authToken=t`,
		`key="-----BEGIN PRIVATE KEY-----\n${SECRET.replace("_", "")}\nAA+/==\n-----END PRIVATE KEY-----"`,
	])("a secret does not become a key: %s", (text) => {
		const c = config([`registry=https://r/\n${text}\nafter=1`]);
		assert.notInclude(everything(c), SECRET);
		assert.deepStrictEqual(c.settings, { registry: "https://r/", after: "1" });
	});

	it("the missing-env error names neither a pasted token nor what a variable expanded to", () => {
		const fail = (text: string, env: Record<string, string>): NpmConfigError => {
			const result = NpmConfig.fromSourcesResult([{ text, path: "/p/.npmrc" }], env);
			if (Result.isSuccess(result)) return assert.fail("an unset credential variable must fail");
			return result.failure;
		};
		const pasted = fail(`//h/:_authToken=${ref(SECRET)}`, {});
		assert.notInclude(renderings(pasted) + pasted.message, SECRET);
		assert.isUndefined(pasted.variable);
		assert.include(pasted.message, "//h/:_authToken");

		const expanded = fail(`//${ref("T")}/:_authToken=${ref("UNSET")}`, { T: SECRET });
		assert.notInclude(renderings(expanded) + expanded.message, SECRET);
		assert.strictEqual(expanded.key, `//${ref("T")}/:_authToken`);
		assert.strictEqual(expanded.variable, "UNSET");
	});

	it("leaves every legitimate value as written (controls)", () => {
		const settings = {
			registry: "https://r/@scope/",
			"@scope:registry": "https://r/",
			"@port:registry": "https://r.example:8443/@acme/npm/",
			"@six:registry": "https://[::1]:4873/a@b",
			"@quoted:registry": "'https://r.example:8443/'",
			"@note:registry": "https://r.example:8443",
			email: "me@example.com",
			noproxy: "localhost,.corp.example",
			"//h:4873/:username": "bob",
			"//my.key:4873/:certfile": "/etc/c.pem",
			"https-proxy": "http://p.example:3128",
			"http-proxy": "p.example:3128",
			"@unset:registry": `https://r:${ref("PORT")}/`,
			"init-author-name": "A: b",
		};
		const text = Object.entries(settings).map(([key, value]) => {
			const note = key === "@quoted:registry" || key === "@note:registry" ? " # ask me@example.com" : "";
			return `${key}=${value}${key === "https-proxy" ? " ; ask me@example.com" : note}`;
		});
		const c = config([text.join("\n")]);
		assert.deepStrictEqual(c.settings, settings);
		assert.deepStrictEqual(c.secrets, {});
	});

	it("still answers the original proxy and registry credentials (controls)", () => {
		const c = config([
			"registry=https://r/\n//r/:_authToken=t\n//my.key:4873/:_authToken=k\n//bare:_authToken=b\nproxy=http://u:pw@p:3128",
		]);
		assert.strictEqual(secretOf(c.credentialFor("https://r/x")), "t");
		assert.strictEqual(secretOf(c.credentialFor("https://my.key:4873/x")), "k");
		assert.strictEqual(secretOf(c.credentialFor("https://bare/x")), "b");
		assert.strictEqual(c.transport.proxy === undefined ? "" : Redacted.value(c.transport.proxy), "http://u:pw@p:3128");
		assert.strictEqual(Redacted.value(Option.getOrThrow(c.proxyFor("https://r/x", {}))), "http://u:pw@p:3128");
	});
});

// Each row is what `NpmConfig` answered before it looked for a credential in a malformed value: the source at commit
// 27fffb0e2 wrote it. None holds one, so looking changes none of them. `proxies` is what npm's and pnpm's rules send
// each of two URLs through. To write the rows again, or to answer a row added with its `npmrc` alone, run this from the
// repository root:
//
//   mkdir packages/npm/old && git archive 27fffb0e2:packages/npm src | tar -x -C packages/npm/old
//   node --import tsx packages/npm/__test__/fixtures/credential-free-npmrc.mts packages/npm/old/src/NpmConfig.ts
//   rm -r packages/npm/old
describe("NpmConfig leaves a value that holds no credential as it is", () => {
	const PROXIED = ["https://npm.corp.example/x", "http://localhost:4873/x"];
	const proxiesOf = (c: NpmConfig): ReadonlyArray<string | null> =>
		PROXIED.flatMap((url) =>
			(["npm", "pnpm"] as const).map((packageManager) =>
				Option.getOrNull(Option.map(c.proxyFor(url, {}, { packageManager }), Redacted.value)),
			),
		);
	const rows: ReadonlyArray<{
		readonly npmrc: string;
		readonly settings: Record<string, string>;
		readonly lists: Record<string, ReadonlyArray<string>>;
		readonly proxies: ReadonlyArray<string | null>;
	}> = JSON.parse(readFileSync(new URL("./fixtures/credential-free-npmrc.json", import.meta.url), "utf8"));

	it("has rows", () => {
		assert.isAbove(rows.length, 200);
	});

	it.each(rows)("$npmrc", ({ npmrc, settings, lists, proxies }) => {
		const c = config([npmrc]);
		assert.deepStrictEqual({ ...c.settings }, settings);
		assert.deepStrictEqual({ ...c.lists }, lists);
		assert.deepStrictEqual(proxiesOf(c), proxies);
	});

	it.each([
		"noproxy=http://localhost:4873,.corp.example",
		"noproxy[]=http://localhost:4873,.corp.example",
		"noproxy[]=http://localhost:4873\nnoproxy[]=.corp.example",
		"noproxy=.corp.example,http://localhost:4873",
		"noproxy=http://localhost:*,.corp.example",
		"noproxy=http://localhost:4873,.corp.example#ask me@x",
		'noproxy="http://localhost:4873, .corp.example"',
	])("%s sends a bypassed host direct", (noproxy) => {
		const c = config([`proxy=http://p:1\n${noproxy}`]);
		for (const packageManager of ["npm", "pnpm"] as const) {
			assert.isTrue(Option.isNone(c.proxyFor("https://npm.corp.example/x", {}, { packageManager })), packageManager);
			assert.isTrue(Option.isSome(c.proxyFor("https://other.example/x", {}, { packageManager })), "control");
		}
	});

	it.each([
		["registry=https://reg.corp#me@x", "https://reg.corp"],
		['registry="https://reg.corp#me@x"', "https://reg.corp#me@x"],
		[`registry=https://reg.corp:${ref("PORT?")}/`, "https://reg.corp:/"],
		["registry=https://reg.corp:/", "https://reg.corp:/"],
		["registry=http://localhost:4873#me@x", "http://localhost:4873"],
		['registry="http://localhost:4873#me@x"', "http://localhost:4873#me@x"],
		["registry=https://verdaccio:/@s/", "https://verdaccio:/@s/"],
		[`registry=https://verdaccio:${ref("PORT?")}/@s/`, "https://verdaccio:/@s/"],
	])("%s keeps its host", (npmrc, registry) => {
		assert.strictEqual(config([npmrc]).registry, registry);
	});
});

describe("NpmConfig array settings and key-side env holes", () => {
	it("ignores key[]= array settings, as before", () => {
		assert.strictEqual(config(["ca[]=x\nregistry=https://mirror.example/"]).registry, "https://mirror.example/");
	});

	it("fails missing-env for a credential key naming an unset variable", () => {
		const result = NpmConfig.fromSourcesResult([{ text: `//${ref("HOST")}/:_authToken=t` }], {});
		assert.isTrue(Result.isFailure(result));
		if (Result.isFailure(result)) assert.strictEqual(result.failure.variable, "HOST");
	});
});

describe("NpmConfig credentials", () => {
	const auth = config([
		`//registry.npmjs.org/:_authToken=${NPM_TOKEN}`,
		`//npm.acme.dev/:_authToken=${ACME_TOKEN}`,
		"//basic.example/:_auth=dXNlcjpwYXNz",
		`//pair.example/:username=user\n//pair.example/:_password=${btoa("pass")}`,
		"//npm.pkg.github.com/acme/:_authToken=gh_scoped",
		"//localhost:4873/:_authToken=verdaccio",
		"//127.0.0.1/:_authToken=portless",
	]);

	it("finds a token by the request URL's host, walking up its path", () => {
		const found = auth.credentialFor("https://registry.npmjs.org/@scope%2fname/1.0.0");
		assert.isTrue(Option.isSome(found));
		assert.strictEqual(Option.getOrThrow(found).kind, "token");
		assert.strictEqual(secretOf(found), NPM_TOKEN);
	});

	it("reads _auth as basic, and username + base64 _password as basic", () => {
		const basic = Option.getOrThrow(auth.credentialFor("https://basic.example/pkg"));
		assert.strictEqual(basic.kind, "basic");
		assert.strictEqual(secretOf(basic), "dXNlcjpwYXNz");
		assert.strictEqual(secretOf(auth.credentialFor("https://pair.example/pkg")), btoa("user:pass"));
	});

	it("prefers _authToken over _auth over username/_password within one key, as npm does", () => {
		const c = config([`//h/:username=u\n//h/:_password=${btoa("p")}\n//h/:_auth=QUFB\n//h/:_authToken=tok`]);
		assert.strictEqual(Option.getOrThrow(c.credentialFor("https://h/x")).kind, "token");
		const noToken = config([`//h/:username=u\n//h/:_password=${btoa("p")}\n//h/:_auth=QUFB`]);
		assert.strictEqual(secretOf(noToken.credentialFor("https://h/x")), "QUFB");
	});

	describe("never sends one host's credential to another (the negative cases)", () => {
		it("a lookalike host and a host in the path get nothing", () => {
			assert.isTrue(Option.isNone(auth.credentialFor("https://registry.npmjs.org.evil.dev/left-pad")));
			assert.isTrue(Option.isNone(auth.credentialFor("https://evil.dev/registry.npmjs.org/left-pad")));
			assert.isTrue(Option.isNone(auth.credentialFor("https://sub.registry.npmjs.org/left-pad")));
		});

		it("a different port is a different host", () => {
			assert.strictEqual(secretOf(auth.credentialFor("https://localhost:4873/pkg")), "verdaccio");
			assert.isTrue(Option.isNone(auth.credentialFor("https://localhost/pkg")));
			assert.isTrue(Option.isNone(auth.credentialFor("https://localhost:4874/pkg")));
			// A portless key is the default port only, never every port on the host.
			assert.strictEqual(secretOf(auth.credentialFor("https://127.0.0.1/pkg")), "portless");
			assert.isTrue(Option.isNone(auth.credentialFor("https://127.0.0.1:8080/pkg")));
		});

		it("userinfo, case, a trailing dot and a backslash fail closed or match the right host", () => {
			assert.strictEqual(secretOf(auth.credentialFor("https://evil@registry.npmjs.org/a")), NPM_TOKEN);
			assert.isTrue(Option.isNone(auth.credentialFor("https://registry.npmjs.org@evil.com/a")));
			assert.strictEqual(secretOf(auth.credentialFor("https://REGISTRY.NPMJS.ORG/a")), NPM_TOKEN);
			assert.isTrue(Option.isNone(auth.credentialFor("https://registry.npmjs.org./a")));
			assert.strictEqual(secretOf(auth.credentialFor("https://registry.npmjs.org:443/a")), NPM_TOKEN);
			assert.isTrue(Option.isNone(auth.credentialFor("https://registry.npmjs.org:444/a")));
			assert.isTrue(Option.isNone(auth.credentialFor("https://registry.npmjs.org%2f@evil/")));
			// WHATWG reads a backslash as a slash in an https URL, so the request
			// itself goes to registry.npmjs.org: its own token is the right answer.
			assert.strictEqual(secretOf(auth.credentialFor("https://registry.npmjs.org\\@evil.com/a")), NPM_TOKEN);
		});

		it("a tarball URL on a CDN host gets no registry credential", () => {
			assert.isTrue(Option.isNone(auth.credentialFor("https://cdn.example/left-pad/-/left-pad-1.0.0.tgz")));
		});

		it("a path-scoped token stays inside its path on the same host", () => {
			assert.strictEqual(secretOf(auth.credentialFor("https://npm.pkg.github.com/acme/@acme%2fwidget")), "gh_scoped");
			assert.isTrue(Option.isNone(auth.credentialFor("https://npm.pkg.github.com/other/@other%2fwidget")));
		});

		it("a scoped registry on another host gets its own token, never the default registry's", () => {
			const scoped = config([`//registry.npmjs.org/:_authToken=${NPM_TOKEN}`, "@acme:registry=https://npm.acme.dev/"]);
			const target = scoped.targetFor("@acme/widget");
			assert.strictEqual(target.registry, "https://npm.acme.dev/");
			assert.isUndefined(target.credential, "the public registry's token must not follow the scope redirect");
			assert.strictEqual(secretOf(scoped.targetFor("left-pad").credential), NPM_TOKEN);
		});

		it("an unscoped top-level token names no host and is never used", () => {
			const legacy = config([`_authToken=${NPM_TOKEN}`, "_auth=dXNlcjpwYXNz"]);
			assert.isTrue(Option.isNone(legacy.credentialFor("https://registry.npmjs.org/x")));
			assert.isUndefined(legacy.targetFor("x").credential);
		});

		it("an unparseable URL gets nothing", () => {
			assert.isTrue(Option.isNone(auth.credentialFor("not a url")));
		});
	});

	describe("a URL path holding `//` (Artifactory and Nexus tarballs) returns, with npm's answer", () => {
		// These once looped forever; nerfDartKeys.test.ts proves termination under a hard timeout.
		const doubled = config([
			"//art.example/:_authToken=host_token",
			"//deep.example//repo/:_authToken=repo_token",
			"@art:registry=https://art.example//",
		]);

		it("a host credential is still found below an empty segment", () => {
			assert.strictEqual(secretOf(doubled.credentialFor("https://art.example//pkg/-/pkg-1.0.0.tgz")), "host_token");
			assert.strictEqual(secretOf(doubled.credentialFor("https://art.example//")), "host_token");
			assert.strictEqual(secretOf(doubled.targetFor("@art/widget").credential), "host_token");
		});

		it("a credential under the empty segment is its own path, not the single-slash one", () => {
			assert.strictEqual(secretOf(doubled.credentialFor("https://deep.example//repo/pkg/-/pkg.tgz")), "repo_token");
			assert.isTrue(Option.isNone(doubled.credentialFor("https://deep.example/repo/pkg/-/pkg.tgz")));
			assert.isTrue(Option.isNone(doubled.credentialFor("https://deep.example//other/pkg.tgz")));
		});

		it("another host gets nothing, `//` or not", () => {
			assert.isTrue(Option.isNone(doubled.credentialFor("https://elsewhere.example//pkg/-/pkg-1.0.0.tgz")));
		});
	});

	describe("a slash-less key (`//host:_authToken`, `//host/path:_authToken`) matches where npm matches it", () => {
		const bare = config([
			"//bare.example:_authToken=host_bare",
			"//path.example/acme:_authToken=path_bare",
			"//port.example:8443:_authToken=port_bare",
			"//dbl.example//repo:_authToken=dbl_bare",
		]);

		it("a host key without its slash is found for any path on the host", () => {
			assert.strictEqual(secretOf(bare.credentialFor("https://bare.example/pkg")), "host_bare");
			assert.strictEqual(secretOf(bare.credentialFor("https://bare.example/@s%2fpkg/-/pkg-1.0.0.tgz")), "host_bare");
			assert.strictEqual(secretOf(bare.credentialFor("https://BARE.example:443/")), "host_bare");
		});

		it("a path key without its slash is found at and below that path", () => {
			assert.strictEqual(secretOf(bare.credentialFor("https://path.example/acme/widget")), "path_bare");
			assert.strictEqual(secretOf(bare.credentialFor("https://path.example/acme/")), "path_bare");
			assert.strictEqual(secretOf(bare.credentialFor("https://path.example/acme")), "path_bare");
		});

		it("a port key without its slash is found on that port only", () => {
			assert.strictEqual(secretOf(bare.credentialFor("https://port.example:8443/x")), "port_bare");
			assert.isTrue(Option.isNone(bare.credentialFor("https://port.example/x")));
			assert.isTrue(Option.isNone(bare.credentialFor("https://port.example:8444/x")));
		});

		it("an empty segment keeps its slash-less level too", () => {
			assert.strictEqual(secretOf(bare.credentialFor("https://dbl.example//repo/pkg/-/pkg.tgz")), "dbl_bare");
			assert.isTrue(Option.isNone(bare.credentialFor("https://dbl.example/repo/pkg/-/pkg.tgz")));
		});

		it("never widens the host: a host key does not match a host it is a prefix of", () => {
			assert.isTrue(Option.isNone(bare.credentialFor("https://bare.exampleevil.com/pkg")));
			assert.isTrue(Option.isNone(bare.credentialFor("https://bare.example.evil.com/pkg")));
			assert.isTrue(Option.isNone(bare.credentialFor("https://evil.com/bare.example/pkg")));
			assert.isTrue(Option.isNone(bare.credentialFor("https://port.example:844/x")));
		});

		it("never widens the path: a path key matches on a segment boundary only", () => {
			const pa = config(["//seg.example/pa:_authToken=pa_bare"]);
			assert.isTrue(Option.isNone(pa.credentialFor("https://seg.example/path/x")));
			assert.isTrue(Option.isNone(pa.credentialFor("https://seg.example/path")));
			assert.isTrue(Option.isNone(pa.credentialFor("https://seg.example/pa.tgz")));
			assert.isTrue(Option.isNone(pa.credentialFor("https://seg.example/")));
			assert.strictEqual(secretOf(pa.credentialFor("https://seg.example/pa/x")), "pa_bare");
		});

		describe("ranking when both spellings are configured", () => {
			it("at one level, the key with the slash wins", () => {
				const both = config([
					"//rank.example/acme:_authToken=bare",
					"//rank.example/acme/:_authToken=slash",
					"//rank.example:_authToken=host_bare",
					"//rank.example/:_authToken=host_slash",
				]);
				assert.strictEqual(secretOf(both.credentialFor("https://rank.example/acme/x")), "slash");
				assert.strictEqual(secretOf(both.credentialFor("https://rank.example/other/x")), "host_slash");
			});

			it("a deeper slash-less key beats a shallower slash key", () => {
				const deep = config(["//rank.example/:_authToken=host_slash", "//rank.example/acme:_authToken=deep_bare"]);
				assert.strictEqual(secretOf(deep.credentialFor("https://rank.example/acme/x")), "deep_bare");
			});

			it("the level is chosen before the field: the slash key's _auth beats the bare key's _authToken", () => {
				const mixed = config(["//rank.example/acme/:_auth=QUFB", "//rank.example/acme:_authToken=bare_token"]);
				const found = Option.getOrThrow(mixed.credentialFor("https://rank.example/acme/x"));
				assert.strictEqual(found.kind, "basic");
				assert.strictEqual(secretOf(found), "QUFB");
			});
		});
	});

	describe("sends a credential over https only, unless config chose http for that host (a departure from npm)", () => {
		it("never sends one to http, ws or any other scheme on the same host by default", () => {
			// npm matches the nerf-dart key and ignores the scheme, so it would
			// send this token in cleartext. The kit does not.
			assert.isTrue(Option.isSome(auth.credentialFor("https://registry.npmjs.org/a")));
			for (const scheme of ["http", "ws", "wss", "ftp", "git+https", "file"]) {
				assert.isTrue(
					Option.isNone(auth.credentialFor(`${scheme}://registry.npmjs.org/a`)),
					`${scheme}: must get no credential`,
				);
			}
		});

		it("allows http when the configured registry for that host is itself http", () => {
			const local = config(["registry=http://localhost:4873/", "//localhost:4873/:_authToken=verdaccio"]);
			assert.strictEqual(secretOf(local.credentialFor("http://localhost:4873/pkg")), "verdaccio");
			assert.strictEqual(secretOf(local.targetFor("pkg").credential), "verdaccio");
			// The choice is per host and port: another port on the host stays https-only.
			const other = config([
				"@acme:registry=http://npm.acme.dev/",
				`//npm.acme.dev/:_authToken=${ACME_TOKEN}`,
				`//registry.npmjs.org/:_authToken=${NPM_TOKEN}`,
			]);
			assert.strictEqual(secretOf(other.credentialFor("http://npm.acme.dev/@acme%2fwidget")), ACME_TOKEN);
			assert.isTrue(Option.isNone(other.credentialFor("http://npm.acme.dev:8080/x")));
			assert.isTrue(Option.isNone(other.credentialFor("http://registry.npmjs.org/x")));
			// An http registry never opens a non-http scheme.
			assert.isTrue(Option.isNone(local.credentialFor("ws://localhost:4873/pkg")));
		});

		it("an https registry for a host does not open http for it", () => {
			const c = config(["registry=https://npm.acme.dev/", `//npm.acme.dev/:_authToken=${ACME_TOKEN}`]);
			assert.isTrue(Option.isNone(c.credentialFor("http://npm.acme.dev/x")));
		});
	});

	it("targetFor finds a path-scoped token for a registry written without a trailing slash", () => {
		const c = config(["@acme:registry=https://npm.pkg.github.com/acme", "//npm.pkg.github.com/acme/:_authToken=gh"]);
		assert.strictEqual(secretOf(c.targetFor("@acme/widget").credential), "gh");
	});

	it("never prints a credential", () => {
		const text = `${String(auth)} ${JSON.stringify(auth)}`;
		assert.notInclude(text, NPM_TOKEN);
		assert.notInclude(text, ACME_TOKEN);
		assert.include(text, "<redacted>");
	});

	describe("redacts every secret-bearing setting", () => {
		const PEM = "-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC";
		const CERT = "-----BEGIN CERTIFICATE-----\\nMIIDdzCCAl+gAwIBAgIEAgAAuTANBgkq";
		const USERINFO_PASSWORD = "hunter2_SECRET_userinfo";
		const c = config([
			`key="${PEM}"`,
			`cert="${CERT}"`,
			`//npm.acme.dev/:key="${PEM}"`,
			`registry=https://ci:${USERINFO_PASSWORD}@registry.npmjs.org/`,
			`@acme:registry=https://bot:${USERINFO_PASSWORD}@npm.acme.dev/`,
			`https-proxy=http://proxyuser:${USERINFO_PASSWORD}@proxy.example:8080`,
		]);

		const renderings = (value: unknown): ReadonlyArray<string> => [
			String(value),
			JSON.stringify(value),
			inspect(value, { depth: 8 }),
		];

		it("never prints an inline key, a cert or URL userinfo", () => {
			for (const rendered of renderings(c)) {
				assert.notInclude(rendered, "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC");
				assert.notInclude(rendered, "MIIDdzCCAl+gAwIBAgIEAgAAuTANBgkq");
				assert.notInclude(rendered, USERINFO_PASSWORD);
				assert.notInclude(rendered, "proxyuser");
			}
			assert.include(JSON.stringify(c), "<redacted>");
		});

		it("holds them Redacted, so the value is still there for a caller that asks", () => {
			assert.isTrue(Object.hasOwn(c.secrets, "key"));
			assert.isFalse(Object.hasOwn(c.settings, "key"));
			assert.isFalse(Object.hasOwn(c.settings, "cert"));
			assert.isFalse(Object.hasOwn(c.settings, "//npm.acme.dev/:key"));
			assert.include(Redacted.value(c.secrets.key as Redacted.Redacted<string>), "BEGIN PRIVATE KEY");
			assert.include(Redacted.value(c.secrets.registry as Redacted.Redacted<string>), USERINFO_PASSWORD);
		});

		it("a URL setting keeps its URL, without the userinfo", () => {
			assert.strictEqual(c.registry, "https://registry.npmjs.org/");
			assert.strictEqual(c.registryFor("@acme/widget"), "https://npm.acme.dev/");
			assert.strictEqual(c.settings["https-proxy"], "http://proxy.example:8080");
			for (const rendered of renderings(c.targetFor("@acme/widget"))) assert.notInclude(rendered, USERINFO_PASSWORD);
		});

		it("a higher layer's plain URL replaces a lower layer's userinfo in both maps", () => {
			const layered = config([
				`registry=https://ci:${USERINFO_PASSWORD}@registry.npmjs.org/`,
				"registry=https://npm.acme.dev/",
			]);
			assert.strictEqual(layered.registry, "https://npm.acme.dev/");
			assert.isFalse(Object.hasOwn(layered.secrets, "registry"), "the stale userinfo must not outlive its URL");
		});

		it("names no secret value in an error message", () => {
			const failed = NpmConfig.fromSourcesResult([{ text: `key=${ref("PEM_KEY")}`, path: "/p/.npmrc" }], {});
			if (Result.isSuccess(failed)) return assert.fail("an unset variable in key must fail");
			assert.strictEqual(failed.failure.reason, "missing-env");
			for (const rendered of [...renderings(failed.failure), failed.failure.message]) {
				assert.notInclude(rendered, USERINFO_PASSWORD);
			}
			assert.include(failed.failure.message, "PEM_KEY");
		});
	});

	it("keeps a __proto__ key an own property, off the prototype", () => {
		const c = config(["__proto__=polluted"]);
		assert.isTrue(Object.hasOwn(c.settings, "__proto__"));
		assert.strictEqual(Object.getPrototypeOf(c.settings), Object.prototype);
		assert.isUndefined(({} as Record<string, unknown>).polluted);
	});
});

describe("NpmConfig through NpmRegistry: what goes on the wire", () => {
	/** A client recording every request's URL and Authorization header. */
	const recording = (respond: (url: string) => { status: number; headers?: Record<string, string> }) => {
		const requests: Array<{ url: string; authorization: string | undefined }> = [];
		const client = HttpClient.make((request, url) =>
			Effect.sync(() => {
				requests.push({ url: url.toString(), authorization: request.headers.authorization });
				const { status, headers } = respond(url.toString());
				return HttpClientResponse.fromWeb(
					request,
					new Response(status === 200 ? JSON.stringify({ "dist-tags": { latest: "1.0.0" } }) : null, {
						status,
						...(headers === undefined ? {} : { headers }),
					}),
				);
			}),
		);
		return { requests, client };
	};

	const both = config([`//registry.npmjs.org/:_authToken=${NPM_TOKEN}`, "@acme:registry=https://npm.acme.dev/"]);

	it.effect("a scoped package's read to another host carries no Authorization header", () =>
		Effect.gen(function* () {
			const { requests, client } = recording(() => ({ status: 200 }));
			const tags = yield* Effect.flatMap(NpmRegistry, (r) =>
				r.distTags("@acme/widget", both.targetFor("@acme/widget")),
			).pipe(Effect.provide(NpmRegistry.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client)))));
			assert.deepStrictEqual(
				Option.map(tags, (found) => found.latest),
				Option.some("1.0.0"),
			);
			assert.strictEqual(requests[0]?.url, "https://npm.acme.dev/%40acme%2Fwidget");
			assert.isUndefined(requests[0]?.authorization);
		}),
	);

	it.effect("the default registry's read carries its own token", () =>
		Effect.gen(function* () {
			const { requests, client } = recording(() => ({ status: 200 }));
			yield* Effect.flatMap(NpmRegistry, (r) => r.distTags("left-pad", both.targetFor("left-pad"))).pipe(
				Effect.provide(NpmRegistry.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client)))),
			);
			assert.strictEqual(requests[0]?.authorization, `Bearer ${NPM_TOKEN}`);
		}),
	);

	it.effect("a cross-host redirect drops the token under HttpClient.followRedirects", () =>
		Effect.gen(function* () {
			// The registry answers 302 to a CDN on another host. A client that
			// follows redirects must not carry the registry's token there.
			const { requests, client } = recording((url) =>
				url.startsWith("https://registry.npmjs.org/")
					? { status: 302, headers: { location: "https://cdn.example/left-pad" } }
					: { status: 200 },
			);
			yield* Effect.flatMap(NpmRegistry, (r) => r.distTags("left-pad", both.targetFor("left-pad"))).pipe(
				Effect.provide(
					NpmRegistry.layer.pipe(
						Layer.provide(Layer.succeed(HttpClient.HttpClient, HttpClient.followRedirects(client))),
					),
				),
			);
			assert.lengthOf(requests, 2);
			assert.strictEqual(requests[0]?.authorization, `Bearer ${NPM_TOKEN}`);
			assert.strictEqual(requests[1]?.url, "https://cdn.example/left-pad");
			assert.isUndefined(requests[1]?.authorization);
		}),
	);
});

describe("NpmConfig.load", () => {
	const load = (seed: Record<string, string>, options: Partial<Parameters<typeof NpmConfig.load>[0]> = {}) =>
		NpmConfig.load({ cwd: "/work/repo/packages/a", env: { HOME: "/home/u" }, ...options }).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath(seed)),
		);

	it.effect("finds the project npmrc at the nearest package.json, then the user and global npmrc", () =>
		Effect.gen(function* () {
			const c = yield* load(
				{
					"/work/repo/packages/a/package.json": "{}",
					"/work/repo/packages/a/.npmrc": "@acme:registry=https://project/",
					"/home/u/.npmrc": "registry=https://user/\n@acme:registry=https://user-acme/",
					"/opt/node/etc/npmrc": "registry=https://global/\n@g:registry=https://global-g/",
				},
				{ globalPrefix: "/opt/node" },
			);
			assert.strictEqual(c.registryFor("@acme/x"), "https://project/");
			assert.strictEqual(c.registry, "https://user/");
			assert.strictEqual(c.registryFor("@g/x"), "https://global-g/");
			assert.deepStrictEqual([...c.files], ["/opt/node/etc/npmrc", "/home/u/.npmrc", "/work/repo/packages/a/.npmrc"]);
		}),
	);

	it.effect("walks up to a node_modules directory, and skips files that do not exist", () =>
		Effect.gen(function* () {
			const c = yield* load({
				"/work/repo/node_modules/.keep": "",
				"/work/repo/.npmrc": "registry=https://project/",
			});
			assert.strictEqual(c.registry, "https://project/");
			assert.deepStrictEqual([...c.files], ["/work/repo/.npmrc"]);
		}),
	);

	it.effect("honours userconfig, globalconfig and prefix settings, including ~/", () =>
		Effect.gen(function* () {
			const c = yield* load(
				{
					"/work/repo/package.json": "{}",
					"/work/repo/.npmrc": "userconfig=~/custom.npmrc",
					"/home/u/custom.npmrc": "globalconfig=/etc/shared-npmrc",
					"/etc/shared-npmrc": "registry=https://shared/",
				},
				{ cwd: "/work/repo" },
			);
			assert.strictEqual(c.registry, "https://shared/");
			const viaPrefix = yield* load(
				{ "/work/repo/package.json": "{}", "/p/etc/npmrc": "registry=https://prefixed/" },
				{ cwd: "/work/repo", env: { HOME: "/home/u", npm_config_prefix: "/p" } },
			);
			assert.strictEqual(viaPrefix.registry, "https://prefixed/");
		}),
	);

	it.effect("fails read for an npmrc that exists but cannot be read", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				NpmConfig.load({ cwd: "/work/repo", env: { HOME: "/home/u" } }).pipe(
					Effect.provide(
						MemoryFileSystem.layerWithPath(
							{ "/work/repo/package.json": "{}", "/home/u/.npmrc": "registry=x" },
							{
								faults: {
									readFile: (file) =>
										file === "/home/u/.npmrc"
											? Effect.fail(
													PlatformError.systemError({
														_tag: "PermissionDenied",
														module: "FileSystem",
														method: "readFile",
														pathOrDescriptor: file,
													}),
												)
											: undefined,
								},
							},
						),
					),
				),
			);
			assert.strictEqual(error.reason, "read");
			assert.strictEqual(error.path, "/home/u/.npmrc");
		}),
	);
	describe("workspaceRoot", () => {
		/** A pnpm workspace whose root and member both carry an npmrc; the run starts in the member. */
		const pnpmWorkspace = {
			"/work/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
			"/work/repo/package.json": "{}",
			"/work/repo/.npmrc": "@acme:registry=https://root/",
			"/work/repo/packages/a/package.json": "{}",
			"/work/repo/packages/a/.npmrc": "@acme:registry=https://member/",
		};

		it.effect("reads the project npmrc at the pnpm-workspace.yaml root, not the nearest package", () =>
			Effect.gen(function* () {
				const c = yield* load(pnpmWorkspace, { workspaceRoot: true });
				assert.strictEqual(c.registryFor("@acme/x"), "https://root/");
				assert.deepStrictEqual([...c.files], ["/work/repo/.npmrc"]);
				// Control: the default is unchanged — the nearest package.json.
				const nearest = yield* load(pnpmWorkspace);
				assert.strictEqual(nearest.registryFor("@acme/x"), "https://member/");
				assert.deepStrictEqual([...nearest.files], ["/work/repo/packages/a/.npmrc"]);
			}),
		);

		it.effect("takes a package.json `workspaces` field as the root, in array and object form", () =>
			Effect.gen(function* () {
				for (const workspaces of [["packages/*"], { packages: ["packages/*"] }]) {
					const c = yield* load(
						{
							"/work/repo/package.json": JSON.stringify({ name: "root", workspaces }),
							"/work/repo/.npmrc": "registry=https://root/",
							"/work/repo/packages/a/package.json": JSON.stringify({ name: "a" }),
							"/work/repo/packages/a/.npmrc": "registry=https://member/",
						},
						{ workspaceRoot: true },
					);
					assert.strictEqual(c.registry, "https://root/");
				}
			}),
		);

		it.effect("a package.json that is malformed, not an object, or has a null `workspaces` is not a root", () =>
			Effect.gen(function* () {
				for (const text of ["{ not json", "null", "[]", '{ "workspaces": null }', '{ "workspaces": "packages/*" }']) {
					const c = yield* load(
						{
							"/work/repo/package.json": text,
							"/work/repo/.npmrc": "registry=https://root/",
							"/work/repo/packages/a/package.json": "{}",
							"/work/repo/packages/a/.npmrc": "registry=https://member/",
						},
						{ workspaceRoot: true },
					);
					assert.strictEqual(c.registry, "https://member/", `root package.json ${text}`);
				}
			}),
		);

		it.effect("the nearest marker wins over one further up", () =>
			Effect.gen(function* () {
				const c = yield* load(
					{
						"/work/pnpm-workspace.yaml": "packages: []\n",
						"/work/.npmrc": "registry=https://outer/",
						"/work/repo/package.json": JSON.stringify({ workspaces: ["packages/*"] }),
						"/work/repo/.npmrc": "registry=https://inner/",
						"/work/repo/packages/a/package.json": "{}",
					},
					{ workspaceRoot: true },
				);
				assert.strictEqual(c.registry, "https://inner/");
			}),
		);

		it.effect("with no workspace marker anywhere, falls back to the nearest package", () =>
			Effect.gen(function* () {
				const c = yield* load(
					{
						"/work/repo/package.json": "{}",
						"/work/repo/.npmrc": "registry=https://root/",
						"/work/repo/packages/a/package.json": "{}",
						"/work/repo/packages/a/.npmrc": "registry=https://member/",
					},
					{ workspaceRoot: true },
				);
				assert.strictEqual(c.registry, "https://member/");
			}),
		);

		it.effect("resolves a relative userconfig against the workspace root", () =>
			Effect.gen(function* () {
				const c = yield* load(
					{
						...pnpmWorkspace,
						"/work/repo/.npmrc": "userconfig=config/user.npmrc",
						"/work/repo/config/user.npmrc": "registry=https://from-root-relative/",
					},
					{ workspaceRoot: true },
				);
				assert.strictEqual(c.registry, "https://from-root-relative/");
			}),
		);
	});

	describe("projectDir", () => {
		const seed = {
			"/work/pnpm-workspace.yaml": "packages: []\n",
			"/work/.npmrc": "registry=https://workspace/",
			"/work/repo/.npmrc": "registry=https://explicit/",
			"/work/repo/packages/a/package.json": "{}",
			"/work/repo/packages/a/.npmrc": "registry=https://member/",
		};

		it.effect("reads <projectDir>/.npmrc with no search, even past a nearer package.json", () =>
			Effect.gen(function* () {
				const c = yield* load(seed, { projectDir: "/work/repo" });
				assert.strictEqual(c.registry, "https://explicit/");
				assert.deepStrictEqual([...c.files], ["/work/repo/.npmrc"]);
			}),
		);

		it.effect("resolves a relative projectDir against cwd", () =>
			Effect.gen(function* () {
				const c = yield* load(seed, { projectDir: "../.." });
				assert.strictEqual(c.registry, "https://explicit/");
			}),
		);

		it.effect("wins over workspaceRoot when both are set", () =>
			Effect.gen(function* () {
				const c = yield* load(seed, { projectDir: "/work/repo", workspaceRoot: true });
				assert.strictEqual(c.registry, "https://explicit/");
				// Control: workspaceRoot alone finds the outer marker.
				const root = yield* load(seed, { workspaceRoot: true });
				assert.strictEqual(root.registry, "https://workspace/");
			}),
		);
	});
});
