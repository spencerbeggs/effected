// CatalogAssemblyError.message names the failing source, its path and a
// hooks failure's reason, and never quotes a hooks cause's text (effected#1678,
// superseding #842): under a subprocess catalog resolver that text is what a
// child printed. messageWithOutput() renders it, tailed, for a caller's own
// log. A manifest or catalog cause is a read or parse failure of the named
// file and is still quoted, unless its chain could hold output. A layer's own
// diagnosis rides on `detail`, which the message shows. Each hooks case below
// is a cause shape a resolver can produce: a diagnosis carried as the cause's
// message (as the ladder once wrote its not-installed and ambiguous ones), a pnpmfile's
// ERR_MODULE_NOT_FOUND, a throwing hook, a hook throwing a bare string, and a
// transport failure that is itself an assembly error (recognized by type, not
// by its text containing the summary).

import { assert, describe, it } from "@effect/vitest";
import { CatalogAssemblyError, DependencyResolutionError } from "../src/index.js";

const NAME = "@effected/pnpm-plugin-effect";
const SUMMARY = `Failed to assemble catalogs from hooks ${NAME}`;

/** A command error as `@effected/commands` builds it, recognised by its tag: its streams hold the child's output. */
const commandError = (stderr: string) =>
	Object.assign(new Error('Command "node replay.cjs" failed (exit 1)'), {
		_tag: "CommandFailedError",
		kind: "nonZero",
		command: "node",
		args: ["replay.cjs"],
		exitCode: 1,
		stderr,
		messageWithOutput: () => `Command "node replay.cjs" failed (exit 1):\n${stderr}`,
	});

describe("CatalogAssemblyError.message", () => {
	it("names a hooks failure's source, path and reason, and withholds the ladder's not-installed message", () => {
		const detail =
			`config dependency ${NAME}@0.11.1 is not installed: node_modules/.pnpm-config/${NAME} holds version 0.11.2, ` +
			`and no store copy of ${NAME}@0.11.1 was found (searched /store/v11). ` +
			`Run \`pnpm add --config ${NAME}@0.11.1\` in a throwaway workspace to populate the store, then retry.`;
		const error = new CatalogAssemblyError({
			source: "hooks",
			path: NAME,
			cause: new Error(detail),
			reason: "notInstalled",
		});
		assert.strictEqual(error.message, `${SUMMARY} (notInstalled)`);
		assert.strictEqual(error.messageWithOutput(), `${SUMMARY} (notInstalled):\n${detail}`);
	});

	it("withholds the ladder's ambiguous message", () => {
		const detail = `config dependency ${NAME}@0.11.1 is ambiguous: the pnpm store at /store/v11 holds 2 copies`;
		const error = new CatalogAssemblyError({
			source: "hooks",
			path: NAME,
			cause: new Error(detail),
			reason: "ambiguous",
		});
		assert.strictEqual(error.message, `${SUMMARY} (ambiguous)`);
		assert.include(error.messageWithOutput(), detail);
	});

	it("withholds a pnpmfile's ERR_MODULE_NOT_FOUND, a throwing hook's message and a hook's thrown string", () => {
		const notFound = Object.assign(new Error("Cannot find package 'missing-dep' imported from /x/pnpmfile.mjs"), {
			code: "ERR_MODULE_NOT_FOUND",
		});
		for (const [cause, text] of [
			[notFound, "Cannot find package 'missing-dep' imported from /x/pnpmfile.mjs"],
			[new TypeError("boom"), "boom"],
			["hook said no", "hook said no"],
		] as const) {
			const error = new CatalogAssemblyError({ source: "hooks", path: NAME, cause });
			assert.strictEqual(error.message, SUMMARY);
			assert.strictEqual(error.messageWithOutput(), `${SUMMARY}:\n${text}`);
		}
	});

	it("withholds a replay's command error, and renders its captured stream through its own messageWithOutput", () => {
		const error = new CatalogAssemblyError({
			source: "hooks",
			path: NAME,
			cause: commandError("CHLD-MARK"),
			reason: "fetchFailed",
		});
		assert.strictEqual(error.message, `${SUMMARY} (fetchFailed)`);
		assert.strictEqual(
			error.messageWithOutput(),
			`${SUMMARY} (fetchFailed):\nCommand "node replay.cjs" failed (exit 1):\nCHLD-MARK`,
		);
	});

	it("renders only the last 2000 characters of the withheld text, counting the cut", () => {
		const head = "h".repeat(500);
		const last = "t".repeat(2000);
		const error = new CatalogAssemblyError({ source: "hooks", path: NAME, cause: new Error(`${head}${last}`) });
		assert.strictEqual(error.messageWithOutput(), `${SUMMARY}:\n...[500 chars truncated from head]...\n${last}`);
	});

	it("quotes a cross-realm-like plain { message } manifest cause, which instanceof Error would miss", () => {
		const error = new CatalogAssemblyError({
			source: "manifest",
			path: "pnpm-workspace.yaml",
			cause: { message: "foreign" },
		});
		assert.strictEqual(error.message, "Failed to assemble catalogs from manifest pnpm-workspace.yaml: foreign");
		assert.strictEqual(error.messageWithOutput(), error.message, "a quoted cause withholds nothing");
	});

	it("withholds a manifest or catalog cause whose chain could hold a child's output", () => {
		for (const cause of [
			commandError("CHLD-MARK"),
			new Error("wrapped", { cause: commandError("CHLD-MARK") }),
			new DependencyResolutionError({ specifier: "catalog:", cause: new Error("CHLD-MARK") }),
			new Error("wrapped", { cause: new CatalogAssemblyError({ source: "hooks", path: NAME, cause: "CHLD-MARK" }) }),
		]) {
			const error = new CatalogAssemblyError({ source: "catalog", path: "default", cause });
			assert.strictEqual(error.message, "Failed to assemble catalogs from catalog default");
			assert.include(error.messageWithOutput(), "CHLD-MARK");
		}
	});

	it("renders the summary alone when the cause's message is empty", () => {
		const error = new CatalogAssemblyError({ source: "manifest", path: "pnpm-workspace.yaml", cause: new Error("") });
		assert.strictEqual(error.message, "Failed to assemble catalogs from manifest pnpm-workspace.yaml");
	});

	it("renders the summary alone when the cause carries no message", () => {
		for (const cause of [{ code: "EIO" }, undefined, 42, new Error(""), "  "]) {
			const error = new CatalogAssemblyError({ source: "manifest", path: "pnpm-workspace.yaml", cause });
			assert.strictEqual(error.message, "Failed to assemble catalogs from manifest pnpm-workspace.yaml");
			assert.strictEqual(error.messageWithOutput(), error.message);
		}
	});

	it("does not print the summary twice when the cause already carries it", () => {
		const inner = new CatalogAssemblyError({ source: "hooks", path: NAME, cause: new Error("boom") });
		const outer = new CatalogAssemblyError({ source: "hooks", path: NAME, cause: inner });
		assert.strictEqual(outer.message, SUMMARY);
		assert.strictEqual(outer.messageWithOutput(), `${SUMMARY}:\nboom`);
	});

	it("renders a nested assembly error's own message, whatever its source and path", () => {
		const inner = new CatalogAssemblyError({ source: "manifest", path: "pnpm-workspace.yaml", cause: "unreadable" });
		const outer = new CatalogAssemblyError({ source: "hooks", path: NAME, cause: inner });
		assert.strictEqual(outer.message, "Failed to assemble catalogs from manifest pnpm-workspace.yaml: unreadable");
	});

	it("renders a hooks failure's own detail while it withholds the cause the detail was drawn from", () => {
		const error = new CatalogAssemblyError({
			source: "hooks",
			path: NAME,
			reason: "fetchFailed",
			detail: `Run \`pnpm add --config ${NAME}@1.0.0\`, then retry.`,
			cause: commandError("CHLD-MARK"),
		});
		assert.strictEqual(error.message, `${SUMMARY} (fetchFailed): Run \`pnpm add --config ${NAME}@1.0.0\`, then retry.`);
		// The control: the child's text is on the error, rendered on request alone.
		assert.include(error.messageWithOutput(), "CHLD-MARK");
		assert.isTrue(error.messageWithOutput().startsWith(`${error.message}:\n`));
	});

	it("renders a detail with no cause as the summary and the detail alone", () => {
		const error = new CatalogAssemblyError({ source: "hooks", path: NAME, cause: undefined, detail: "it is not here" });
		assert.strictEqual(error.message, `${SUMMARY}: it is not here`);
		assert.strictEqual(error.messageWithOutput(), error.message);
	});

	it("reason is optional and absent by default", () => {
		const error = new CatalogAssemblyError({ source: "catalog", path: "default", cause: new Error("x") });
		assert.isUndefined(error.reason);
	});
});

describe("CatalogAssemblyError.standIn", () => {
	it("returns a manifest parse failure as it is", () => {
		const error = new CatalogAssemblyError({ source: "manifest", path: "pnpm-workspace.yaml", cause: "bad yaml" });
		assert.strictEqual(CatalogAssemblyError.standIn(error), error);
	});

	it("withholds a manifest cause whose chain holds a command error", () => {
		const error = new CatalogAssemblyError({
			source: "manifest",
			path: "pnpm-workspace.yaml",
			cause: new Error("wrapped", { cause: commandError("CHLD-MARK") }),
		});
		const standIn = CatalogAssemblyError.standIn(error);
		assert.notStrictEqual(standIn, error);
		assert.strictEqual(standIn.source, "manifest");
		assert.notInclude(standIn.messageWithOutput(), "CHLD-MARK");
	});

	it("keeps a hooks failure's detail, so the span shows the remediation the caller sees", () => {
		const error = new CatalogAssemblyError({
			source: "hooks",
			path: NAME,
			reason: "notInstalled",
			detail: "run pnpm add --config",
			cause: commandError("CHLD-MARK"),
		});
		const standIn = CatalogAssemblyError.standIn(error);
		assert.notStrictEqual(standIn, error);
		assert.strictEqual(standIn.detail, "run pnpm add --config");
		assert.strictEqual(standIn.message, error.message);
		assert.notInclude(standIn.messageWithOutput(), "CHLD-MARK");
	});
});
