import * as HttpRedaction from "@effected/crypto/HttpRedaction";

/**
 * A URL as an error message shows it: no userinfo, query or fragment. The error's own field keeps the whole URL.
 *
 * @internal
 */
export const shownUrl = (url: string): string => HttpRedaction.url(url).replace(/[?#].*$/s, "");
