// Sizes and times as every report writes them.

const oneDecimal = (value: number): string => value.toFixed(1);

/** `999 B`, `1.0 kB`, `84.2 kB`, `1.5 MB`: decimal units, one decimal from a kilobyte up. */
export const formatBytes = (bytes: number): string => {
	if (bytes < 1000) return `${Math.round(bytes)} B`;
	// A value that rounds up to a thousand kilobytes is written as a megabyte.
	if (bytes < 999_950) return `${oneDecimal(bytes / 1000)} kB`;
	return `${oneDecimal(bytes / 1_000_000)} MB`;
};

/** `412ms`, `1.0s`, `4.7s`: whole milliseconds below a second, seconds to one decimal from there. */
export const formatMs = (ms: number): string => {
	const whole = Math.round(ms);
	return whole < 1000 ? `${whole}ms` : `${oneDecimal(ms / 1000)}s`;
};

/** `+1.3 kB`, `-2.0 kB`. A zero delta is not printed, so this is never called with one. */
export const formatDelta = (bytes: number): string => `${bytes < 0 ? "-" : "+"}${formatBytes(Math.abs(bytes))}`;
