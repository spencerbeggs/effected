/** How many characters of each stream a failure message keeps unless told otherwise. */
export const DEFAULT_STREAM_LIMIT = 4000;

/** What a finished command left behind: `Run.collect`'s output, or anything of its shape. */
export interface FinishedCommand {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
}

/** The end of `text`, at most `limit` characters, saying how much was cut: a manager prints its error last. */
const tail = (name: string, text: string, limit: number): string => {
	const trimmed = text.trimEnd();
	if (trimmed === "") return `${name}: (empty)`;
	if (trimmed.length <= limit) return `${name}:\n${trimmed}`;
	return `${name} (last ${limit} of ${trimmed.length} characters):\n${trimmed.slice(-limit)}`;
};

/**
 * The message for an assertion that a command exited zero: the command, its exit code, then the end of its stderr
 * and of its stdout.
 *
 * @remarks
 * A failed install is diagnosed from what the package manager printed, so the message carries it (#1537). Each
 * stream is cut to its last `limit` characters, so an install log of megabytes does not flood the report. stdout is
 * kept beside stderr because pnpm prints its `ERR_PNPM_*` lines there.
 */
export const commandFailure = (label: string, output: FinishedCommand, limit = DEFAULT_STREAM_LIMIT): string => {
	const stderr = tail("stderr", output.stderr, limit);
	const stdout = tail("stdout", output.stdout, limit);
	return `${label} exited ${output.exitCode}\n${stderr}\n${stdout}`;
};
