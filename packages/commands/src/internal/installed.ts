// Whether a package is installed, asked of a `require.resolve`-shaped
// function. Shared by `PrebuiltBinary` and `ModuleResolution`, which both must
// tell an absent package from an installed one that does not resolve.
// Platform-free.

import { errorCode } from "./errorCode.js";

/**
 * Whether `packageName` is installed at all, judged by resolving its manifest
 * and then its root: any answer other than `MODULE_NOT_FOUND` — success, or
 * `ERR_PACKAGE_PATH_NOT_EXPORTED` from an `exports` map — means the package
 * directory was found.
 */
export const isInstalled = (resolve: (specifier: string) => string, packageName: string): boolean => {
	for (const specifier of [`${packageName}/package.json`, packageName]) {
		try {
			resolve(specifier);
			return true;
		} catch (error) {
			if (errorCode(error) !== "MODULE_NOT_FOUND") return true;
		}
	}
	return false;
};
