import { BundleManifest, ManifestSource } from "@effected/manifest";

export const read = (input: unknown) => BundleManifest.decode(input);
export const readSource = (input: unknown) => ManifestSource.decodeResult(input);
