// The one computed dynamic import, shared by `ModuleResolution` (Node-only) and
// `ModuleImport` (reachable from `.`). Platform-free: `import()` is the language's.

// Both comments keep a bundler from rewriting a target known only at run time: webpack would compile the computed
// specifier into a context module, and Vite would warn about it.
/** The default dynamic import of a URL or a bare specifier. */
export const dynamicImport = (url: string): Promise<unknown> =>
	import(/* webpackIgnore: true */ /* @vite-ignore */ url);
