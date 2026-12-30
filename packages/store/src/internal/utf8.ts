import * as Option from "effect/Option";

const encoder = new TextEncoder();
// `fatal` is the whole point: the default decoder substitutes U+FFFD for
// malformed bytes, which turns a corrupt value into a plausible one. A cache
// read has to be able to tell those apart.
const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Encode UTF-8 text to bytes. Total.
 */
export const utf8ToBytes = (text: string): Uint8Array => encoder.encode(text);

/**
 * Decode bytes as UTF-8 text, or `None` when they are not valid UTF-8.
 */
export const bytesToUtf8 = (bytes: Uint8Array): Option.Option<string> => {
	try {
		return Option.some(decoder.decode(bytes));
	} catch {
		return Option.none();
	}
};
