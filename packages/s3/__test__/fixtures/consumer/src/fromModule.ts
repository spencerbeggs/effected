import { make } from "@effected/s3/S3Client";
import type { Options } from "@effected/s3/S3Client";

// No namespace is in scope here, so the emitted declaration has to reach the client and its services by itself.
export const client = (options: Options) => make(options);
