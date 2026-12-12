import { assert, describe, it } from "@effect/vitest";
import {
	Checkout,
	CheckoutRefNotFoundError,
	PackageManagerInstaller,
	PackageManagerInstallerError,
	ToolInstaller,
	ToolInstallerError,
} from "../src/index.js";

/** Every line break the runner or an annotation could draw. */
/** Characters a formatter may rewrite raw, so each is built from its code point. */
const LS = String.fromCodePoint(0x2028);
const PS = String.fromCodePoint(0x2029);
const NEL = String.fromCodePoint(0x85);
const ZWSP = String.fromCodePoint(0x200b);
const RLO = String.fromCodePoint(0x202e);
const LRI = String.fromCodePoint(0x2066);
const BREAKS = new RegExp(`[\\r\\n${LS}${PS}${NEL}]`);

/** A line no runner parser reads as a command: one line, no leading `::`, and no raw `##[` anywhere. */
const assertLogSafe = (line: string): void => {
	assert.notMatch(line, BREAKS, "the line holds a line break");
	assert.isFalse(line.trimStart().startsWith("::"), "the line starts a workflow command");
	assert.notInclude(line, "##[", "the line holds a legacy command");
};

/** A signed download url with a credential in every place one hides. */
const SIGNED =
	"https://user:s3cret-PASS@downloads.example.test/v1/tool.tgz?sig=QUERY-TOKEN&X-Amz-Signature=abc#frag-TOKEN";

describe("ToolInstaller.show", () => {
	it("is the reason and the subject, with a url's userinfo, query and fragment removed", () => {
		const line = ToolInstaller.show(new ToolInstallerError({ reason: "downloadFailed", subject: SIGNED, status: 404 }));
		assert.strictEqual(line, 'downloadFailed: "https://downloads.example.test/v1/tool.tgz" (HTTP 404)');
		for (const hidden of ["user", "s3cret", "PASS", "QUERY-TOKEN", "sig=", "X-Amz", "frag"]) {
			assert.notInclude(line, hidden);
		}
	});

	it("a downloadFailed with no status names none", () => {
		assert.strictEqual(
			ToolInstaller.show(new ToolInstallerError({ reason: "downloadFailed", subject: "https://h.test/a" })),
			'downloadFailed: "https://h.test/a"',
		);
	});

	it("never holds an extraction tool's stderr or the cause", () => {
		const line = ToolInstaller.show(
			new ToolInstallerError({
				reason: "extractFailed",
				subject: "/tmp/archive.tgz",
				stderr: "STDERR-TEXT gzip: stdin: not in gzip format",
				cause: new Error("CAUSE-TEXT"),
			}),
		);
		assert.strictEqual(line, 'extractFailed: "/tmp/archive.tgz"');
		assert.notInclude(line, "STDERR-TEXT");
		assert.notInclude(line, "CAUSE-TEXT");
		// messageWithOutput does carry stderr: the control, so the assertion above is about `show`, not the fixture.
		assert.include(
			new ToolInstallerError({ reason: "extractFailed", subject: "x", stderr: "STDERR-TEXT" }).messageWithOutput(),
			"STDERR-TEXT",
		);
	});

	it("an integrityMismatch names both digests", () => {
		const expected = "a".repeat(64);
		const actual = "b".repeat(64);
		assert.strictEqual(
			ToolInstaller.show(new ToolInstallerError({ reason: "integrityMismatch", subject: SIGNED, expected, actual })),
			`integrityMismatch: "https://downloads.example.test/v1/tool.tgz": expected sha256 ${expected}, got ${actual}`,
		);
	});

	it("an integrityUnverifiable quotes a digest as given that is not a plain token", () => {
		const line = ToolInstaller.show(
			new ToolInstallerError({ reason: "integrityUnverifiable", subject: "https://h.test/a", expected: "nope\n::x" }),
		);
		assert.strictEqual(line, 'integrityUnverifiable: "https://h.test/a": expected sha256 "nope\\n::x"');
		assertLogSafe(line);
	});

	it("a subject that is not a url is kept whole, quoted", () => {
		for (const reason of ["cacheFailed", "layoutUnexpected"] as const) {
			assert.strictEqual(
				ToolInstaller.show(new ToolInstallerError({ reason, subject: "node/22.11.0" })),
				`${reason}: "node/22.11.0"`,
			);
		}
	});

	describe("a layoutUnexpected says what was looked for", () => {
		it("names the binary and the subdirectory, each quoted", () => {
			const error = new ToolInstallerError({
				reason: "layoutUnexpected",
				subject: SIGNED,
				binary: "fake-bin",
				subdirectory: "wrapper/bin",
			});
			assert.strictEqual(
				ToolInstaller.show(error),
				'layoutUnexpected: "https://downloads.example.test/v1/tool.tgz": binary "fake-bin" in subdirectory "wrapper/bin"',
			);
			assert.include(error.message, "(binary fake-bin, subdirectory wrapper/bin)");
		});

		it("a flat archive's names the binary alone, and one carrying neither is the subject alone", () => {
			assert.strictEqual(
				ToolInstaller.show(
					new ToolInstallerError({ reason: "layoutUnexpected", subject: "https://h.test/a", binary: "deno" }),
				),
				'layoutUnexpected: "https://h.test/a": binary "deno"',
			);
			assert.strictEqual(
				ToolInstaller.show(new ToolInstallerError({ reason: "layoutUnexpected", subject: "https://h.test/a" })),
				'layoutUnexpected: "https://h.test/a"',
			);
		});

		it("neutralizes a hostile binary and subdirectory as it does the subject", () => {
			const line = ToolInstaller.show(
				new ToolInstallerError({
					reason: "layoutUnexpected",
					subject: "https://h.test/a",
					binary: `node\n::error::pwned`,
					subdirectory: `w${LS}##[group]x${ZWSP}`,
				}),
			);
			assertLogSafe(line);
			assert.include(line, 'binary "node\\n::error::pwned"');
			assert.notInclude(line, ZWSP, "an invisible character is spelled, not hidden");
		});
	});

	describe("a hostile subject", () => {
		const shown = (subject: string) => ToolInstaller.show(new ToolInstallerError({ reason: "cacheFailed", subject }));

		it("a line break cannot start a workflow command on the next line", () => {
			for (const subject of ["a\n::error::pwned", "a\r\n::add-mask::x", `a${LS}::warning::x`, `a${NEL}b`]) {
				const line = shown(subject);
				assertLogSafe(line);
				if (subject.includes("::")) {
					assert.include(line, "::", "the text is kept, escaped, so a reader still sees it");
				}
			}
		});

		it("a leading :: and a ##[ anywhere are inert", () => {
			const leading = shown("::set-output name=x::y");
			assertLogSafe(leading);
			assert.strictEqual(leading, 'cacheFailed: "::set-output name=x::y"');
			const legacy = shown("x ##[error]boom");
			assertLogSafe(legacy);
			assert.include(legacy, "##\\u005berror]");
		});

		it("an invisible character is spelled, never kept raw", () => {
			const line = shown(`node${ZWSP}${RLO}${LRI}/22`);
			for (const raw of [ZWSP, RLO, LRI]) {
				assert.notInclude(line, raw);
			}
			assert.include(line, "\\u200b\\u202e\\u2066");
		});

		it("a url's hostile characters are escaped, and a scheme that does not parse keeps nothing past it", () => {
			const line = shown(`https://h.test/a${ZWSP}?token=QUERY-TOKEN`);
			assert.notInclude(line, "QUERY-TOKEN");
			assert.notInclude(line, ZWSP);
			assert.strictEqual(shown("https://user:pw@[not-a-host/x?token=t"), 'cacheFailed: "https://…"');
		});
	});
});

describe("PackageManagerInstaller.show", () => {
	it("is the reason and the pin, then the subject with a url's credential removed", () => {
		const line = PackageManagerInstaller.show(
			new PackageManagerInstallerError({
				reason: "downloadFailed",
				name: "pnpm",
				version: "12.10.1",
				subject: "https://u:REGISTRY-PASS@mirror.example.test/pnpm/-/pnpm-12.10.1.tgz?token=QUERY-TOKEN",
				cause: new ToolInstallerError({ reason: "downloadFailed", subject: "x", stderr: "STDERR-TEXT" }),
			}),
		);
		assert.strictEqual(line, 'downloadFailed: pnpm@12.10.1 "https://mirror.example.test/pnpm/-/pnpm-12.10.1.tgz"');
		for (const hidden of ["REGISTRY-PASS", "QUERY-TOKEN", "STDERR-TEXT"]) {
			assert.notInclude(line, hidden);
		}
	});

	it("an integrity failure names its artifact and the digests it carries", () => {
		const expected = `sha512.${"d".repeat(128)}`;
		const actual = `sha512.${"e".repeat(128)}`;
		assert.strictEqual(
			PackageManagerInstaller.show(
				new PackageManagerInstallerError({
					reason: "integrityMismatch",
					artifact: "native",
					name: "pnpm",
					version: "12.10.1",
					subject: "https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-12.10.1.tgz",
					expected,
					actual,
				}),
			),
			`integrityMismatch: pnpm@12.10.1 (native) "https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-12.10.1.tgz": expected ${expected}, got ${actual}`,
		);
		assert.strictEqual(
			PackageManagerInstaller.show(
				new PackageManagerInstallerError({
					reason: "integrityMissing",
					artifact: "package",
					name: "npm",
					version: "10.9.0",
				}),
			),
			"integrityMissing: npm@10.9.0 (package)",
		);
	});

	it("a hostile subject and version are quoted, one line, no command", () => {
		const line = PackageManagerInstaller.show(
			new PackageManagerInstallerError({
				reason: "layoutUnexpected",
				name: "pnpm",
				version: "12.10.1\n::error::v",
				subject: `bin pnpm (../${ZWSP}\n::add-mask::x ##[error]) escapes the package directory`,
				cause: new Error("CAUSE-TEXT"),
			}),
		);
		assertLogSafe(line);
		assert.notInclude(line, ZWSP);
		assert.notInclude(line, "CAUSE-TEXT");
		assert.isTrue(line.startsWith('layoutUnexpected: pnpm@"12.10.1\\n::error::v" "bin pnpm'));
	});
});

describe("Checkout.show still renders through the shared line", () => {
	it("folds and neutralizes a hostile ref", () => {
		const line = Checkout.show(new CheckoutRefNotFoundError({ ref: "refs/heads/x\n::error::y ##[warning]z" }));
		assertLogSafe(line);
	});
});
