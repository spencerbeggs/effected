/**
 * A UTF-8 decoder that throws on malformed input instead of substituting
 * U+FFFD. Stateless between `decode` calls without `stream`, so one is shared.
 *
 * @internal
 */
export const fatalUtf8 = new TextDecoder("utf-8", { fatal: true });
