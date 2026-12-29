// Answers each `npmrc` of credential-free-npmrc.json again, with the `NpmConfig` of the source file given, and writes
// the fixture. The comment over the fixture's test in NpmConfig.test.ts names the commit it came from and the command.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import type { NpmConfig as Current } from "../../src/NpmConfig.js";

const FIXTURE = new URL("./credential-free-npmrc.json", import.meta.url);
const PROXIED = ["https://npm.corp.example/x", "http://localhost:4873/x"];

const { NpmConfig } = (await import(pathToFileURL(resolve(process.argv[2] ?? "")).href)) as {
	readonly NpmConfig: typeof Current;
};
const rows = (JSON.parse(readFileSync(FIXTURE, "utf8")) as ReadonlyArray<{ readonly npmrc: string }>).map(
	({ npmrc }) => {
		const config = Result.getOrThrow(NpmConfig.fromSourcesResult([{ text: npmrc }], {}));
		return {
			npmrc,
			settings: config.settings,
			lists: config.lists,
			proxies: PROXIED.flatMap((url) =>
				(["npm", "pnpm"] as const).map((packageManager) =>
					Option.getOrNull(Option.map(config.proxyFor(url, {}, { packageManager }), Redacted.value)),
				),
			),
		};
	},
);
writeFileSync(FIXTURE, `${JSON.stringify(rows, undefined, "\t")}\n`);
