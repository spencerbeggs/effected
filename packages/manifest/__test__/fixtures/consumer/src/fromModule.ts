import { decode } from "@effected/manifest/BundleManifest";

export const read = (input: unknown) => decode(input);
