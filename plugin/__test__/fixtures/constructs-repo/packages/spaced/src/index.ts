// The model in this package's dist/ is a real build of these sources, never hand-written. After a change here, copy the
// package to a directory outside the repository, link `effect` into its node_modules, run `effected package build`
// there and copy dist/prod/npm/meta/spaced.api.json back. The tsconfig leaves the DOM's globals in on purpose: API
// Extractor renames an export that shares a name with one, as `File` and `Lock` do.
export * as File from "./File.js";
export * as Git from "./Git.js";
export * as Lock from "./Lock.js";
export * as Npm from "./Npm.js";
export * as Shapes from "./Shapes.js";
export type { Codec } from "./Codec.js";
export { layer } from "./layer.js";
