import { S3Client, S3ListPage, S3Object } from "@effected/s3";
import * as Effect from "effect/Effect";

// No return annotations: the emitted declarations have to name the client, the results and the errors themselves.
export const layer = (options: S3Client.Options) => S3Client.layer(options);
export const client = (options: S3Client.Options) => S3Client.make(options);
export const read = (key: string) => Effect.flatMap(S3Client.S3Client, (s3) => s3.get(key));
export const page = () => Effect.flatMap(S3Client.S3Client, (s3) => s3.list());
export const written = (etag: string) => S3Object.S3PutResult.make({ etag });
export const summary = (entry: S3ListPage.S3ObjectSummary) => entry;
