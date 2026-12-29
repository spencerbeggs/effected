import { HttpMetrics, HttpTracing, ResponseBody } from "@effected/http";
import type { HttpClient, HttpClientResponse } from "effect/http";

// No return annotations: the emitted declarations have to name the errors and the tag type themselves.
export const read = (response: HttpClientResponse.HttpClientResponse) =>
	ResponseBody.readLimitedText(response, { maxBytes: "1 MiB" });
export const method = (name: string) => HttpMetrics.methodTag(name);
export const record = HttpMetrics.instrument;
export const quiet = (client: HttpClient.HttpClient) => HttpTracing.withoutPropagation(client);
