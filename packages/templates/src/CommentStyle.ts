/**
 * How a managed section's markers are commented out: the `CommentStyle` class
 * and the preset styles.
 *
 * @packageDocumentation
 */

import { CommentStyle } from "./internal/commentStyle.js";

export { CommentStyle } from "./internal/commentStyle.js";

/**
 * Shell, YAML, TOML, Python, Dockerfile, `.env`.
 *
 * @public
 */
export const hash: CommentStyle = CommentStyle.make({ prefix: "#" });

/**
 * JavaScript, TypeScript, C, Go, Rust, JSONC.
 *
 * @public
 */
export const slash: CommentStyle = CommentStyle.make({ prefix: "//" });

/**
 * INI, Lisp, assembly.
 *
 * @public
 */
export const semicolon: CommentStyle = CommentStyle.make({ prefix: ";" });

/**
 * SQL, Lua, Haskell.
 *
 * @public
 */
export const dash: CommentStyle = CommentStyle.make({ prefix: "--" });

/**
 * Markdown, HTML, XML — a wrapped style.
 *
 * @public
 */
export const html: CommentStyle = CommentStyle.make({ prefix: "<!--", suffix: "-->" });

/**
 * CSS, and the block form of every C-family language.
 *
 * @public
 */
export const block: CommentStyle = CommentStyle.make({ prefix: "/*", suffix: "*/" });

/**
 * Every preset, in the order a reader would expect: line styles first,
 * then wrapped.
 *
 * @public
 */
export const presets: ReadonlyArray<CommentStyle> = [hash, slash, semicolon, dash, html, block];
