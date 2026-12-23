import { Effect, Option, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { isSecure } from "./internal/endpoints.js";
import { Platform } from "./internal/platform.js";

/** How long a helper that has not ended is watched before it counts as having opened the browser. */
const SETTLED_AFTER = "3 seconds";

/** The program that hands a URL to the default browser, and its arguments before the URL. */
const HELPERS: ReadonlyMap<string, readonly [command: string, ...before: ReadonlyArray<string>]> = new Map([
	["darwin", ["open"]],
	["linux", ["xdg-open"]],
	["win32", ["rundll32", "url.dll,FileProtocolHandler"]],
]);

/**
 * Whether `url` may be opened. The parser drops white space and control characters that a helper would still be given,
 * and takes `https:example.com`, so the text itself must be a plain address too.
 */
const isOpenable = (url: string): boolean => /^https?:\/\/[^\s\p{Cc}]+$/iu.test(url) && isSecure(url);

/**
 * The browser was not opened, so the person needs the URL some other way: print it.
 *
 * @remarks
 * `reason` is the routing key:
 *
 * - `unsupported_url`: the URL is neither https nor http on a loopback host, or
 *   holds white space or a control character. Nothing was started.
 * - `not_opened`: this platform has no known way to open a browser, or its
 *   helper did not start, failed or was killed.
 *
 * It does not hold the URL, nor anything the helper wrote.
 *
 * @public
 */
export class BrowserError extends Schema.TaggedError<BrowserError>()("BrowserError", {
	/** Why there is no browser; the routing key. */
	reason: Schema.Literals(["unsupported_url", "not_opened"]),
	/** What happened, for a person. */
	message: Schema.String,
}) {}

const notOpened = (message: string) => BrowserError.make({ reason: "not_opened", message });

const open = Effect.fn("effected.oauth.Browser.open")(function* (url: string) {
	if (!isOpenable(url)) {
		return yield* BrowserError.make({
			reason: "unsupported_url",
			message: "only an https URL, or an http URL on this machine, is opened in the browser",
		});
	}
	const helper = HELPERS.get(yield* Platform);
	if (helper === undefined) return yield* notOpened("there is no known way to open a browser on this platform");
	const [command, ...before] = helper;

	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const child = ChildProcess.make(command, [...before, url], {
		// The helper may write, and an MCP server speaks on stdout.
		stdin: "ignore",
		stdout: "ignore",
		stderr: "ignore",
		// Outside our process group, so that Ctrl-C here does not end a browser that the helper started. On Windows it
		// also keeps the window from being hidden.
		detached: true,
	});
	const status = yield* spawner.spawn(child).pipe(
		// At once, and not only for a helper that stays: the Node spawner ends what is left of a referenced child's process
		// group when the scope closes, even after a clean exit, and that can be the browser itself.
		Effect.tap((handle) => handle.unref),
		Effect.uninterruptible,
		Effect.flatMap((handle) => handle.exitStatus),
		Effect.timeoutOption(SETTLED_AFTER),
		Effect.scoped,
		// The spawner's own error names the arguments, and with them the URL.
		Effect.mapError(() => notOpened(`${command} could not be run`)),
	);
	if (Option.isSome(status) && (status.value._tag !== "Exited" || status.value.code !== 0)) {
		return yield* notOpened(`${command} did not open the browser`);
	}
});

/**
 * Opens the person's browser.
 *
 * @public
 */
export class Browser {
	private constructor() {}

	/**
	 * Opens `url` in the default browser.
	 *
	 * @remarks
	 * It runs `open` on macOS, `xdg-open` on Linux and `rundll32` on Windows,
	 * with no shell and the URL as one unchanged argument. Only https is opened,
	 * and http on a loopback host.
	 *
	 * The helper's exit says whether it worked. `xdg-open` may run for as long
	 * as the browser does, so one that is still running after 3 seconds counts
	 * as opened. It is left running: neither the end of this effect nor that of
	 * the program ends it. The helper has none of the program's input and
	 * output, so nothing it writes reaches an MCP server's stdout.
	 *
	 * That a helper worked does not prove that a person sees the page. Show the
	 * URL as well where that is possible. This prints nothing itself.
	 *
	 * Like every argument, the URL is visible to other programs on the machine
	 * while the helper runs. An authorize URL holds no secret of the exchange:
	 * its challenge is a digest of the verifier.
	 *
	 * The application provides `ChildProcessSpawner`, for example with
	 * `NodeServices.layer` from `@effect/platform-node`.
	 *
	 * @example
	 * ```ts
	 * import { Browser } from "@effected/oauth/node";
	 * import { Console, Effect } from "effect";
	 *
	 * const show = (url: string) =>
	 *   Browser.open(url).pipe(
	 *     Effect.catchTag("BrowserError", () => Console.error(`Open this address to sign in: ${url}`)),
	 *   );
	 * ```
	 */
	static readonly open: (url: string) => Effect.Effect<void, BrowserError, ChildProcessSpawner.ChildProcessSpawner> =
		open;
}
