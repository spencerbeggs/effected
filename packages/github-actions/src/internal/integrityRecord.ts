import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

/**
 * The file in a cached entry that records what its install verified, shared by `ToolInstaller`'s `provision*` calls
 * and `PackageManagerInstaller`, so one entry has one record whichever of them wrote it. A dot name at the entry's
 * root, which no registry package, bun zip or tool archive the installers fetch ships. Every install removes whatever
 * the artifact put at this path before it writes its own record (or none), so the file in an entry an installer wrote
 * only ever says what that installer checked.
 *
 * It is a record, not a re-hash: anything that can write the tool cache can forge it.
 */
export const INTEGRITY_RECORD = ".effected-integrity.json";

/**
 * The integrity record's contents: each digest an install verified, in corepack `<algo>.<hex>` form.
 *
 * - `package` is the entry's own artifact: the manager's tarball, `yarn.js` or bun zip for `PackageManagerInstaller`,
 *   present only when the install was given an integrity for it; the downloaded file or archive for `ToolInstaller`,
 *   as `sha256.<lowercase hex>`, present only when the call gave a `sha256`.
 * - `native` is pnpm's native binary, present on every pnpm install (it is always checked). `ToolInstaller` never
 *   writes it and never reads it.
 *
 * The shape is the one `PackageManagerInstaller` has written since it first recorded anything, so a record on a
 * self-hosted runner's long-lived tool cache reads the same under every release.
 */
export const IntegrityRecord = Schema.Struct({
	package: Schema.optionalKey(Schema.String),
	native: Schema.optionalKey(Schema.String),
});

/** {@link IntegrityRecord}'s type. */
export type IntegrityRecord = typeof IntegrityRecord.Type;

/**
 * The record file's mode: read and write for its owner, read for everyone else. A self-hosted runner's tool cache can
 * outlive the job and the user that wrote an entry, and a record an umask of `077` hid from the next reader would
 * turn every later hit into a reinstall.
 */
const INTEGRITY_RECORD_MODE = 0o644;

/**
 * Write a record file at {@link INTEGRITY_RECORD_MODE} whatever the process umask: a mode given to the write is
 * masked by it, so the file is set to the mode once written.
 */
export const writeIntegrityRecordFile = (
	fs: FileSystem.FileSystem,
	file: string,
	text: string,
): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.andThen(
		fs.writeFileString(file, text, { mode: INTEGRITY_RECORD_MODE }),
		fs.chmod(file, INTEGRITY_RECORD_MODE),
	);

/** Decode a record file's text. */
export const decodeIntegrityRecord = Schema.decodeUnknownEffect(Schema.fromJsonString(IntegrityRecord));

/** Encode a record as the file's text. */
export const encodeIntegrityRecord = Schema.encodeEffect(Schema.fromJsonString(IntegrityRecord));

/**
 * Encode a record as the file's text, synchronously: {@link encodeIntegrityRecord}'s answer for a record built in this
 * package, whose two optional string fields cannot fail to encode.
 */
export const integrityRecordText: (record: IntegrityRecord) => string = Schema.encodeSync(
	Schema.fromJsonString(IntegrityRecord),
);

/** The record's `package` value for a `ToolInstaller` install verified against `sha256` (lowercase hex). */
export const sha256Record = (sha256: string): string => `sha256.${sha256}`;

/**
 * The record a `ToolInstaller` install writes: `package` holding the verified `sha256` (lowercase hex) in
 * {@link sha256Record}'s form, or no field at all for an install that verified no digest but must still mark its entry
 * complete (`provisionBuild`'s).
 */
export const toolInstallerRecord = (sha256: string | undefined): IntegrityRecord =>
	sha256 === undefined ? {} : { package: sha256Record(sha256) };

/**
 * Whether a caller's path relative to an entry names the record at its root: a `binary` or `requires` path that would
 * otherwise be answered by the record rather than the artifact. Compared case-insensitively, since the tool cache may
 * sit on a case-insensitive filesystem (macOS, Windows).
 */
export const namesIntegrityRecord = (segments: ReadonlyArray<string>): boolean =>
	segments.length === 1 && segments[0]?.toLowerCase() === INTEGRITY_RECORD;
