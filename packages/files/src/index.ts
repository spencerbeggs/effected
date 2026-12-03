/**
 * Atomic file and directory writes over core `FileSystem` and `Path`, both required
 * in `R`.
 *
 * {@link AtomicFile.write} replaces a file through a synced temp file and a
 * rename, so a crash leaves the old content or the new content and never a
 * truncated file. A symlinked target is followed by default or replaced on
 * request; when following, a link `realPath` cannot follow is the one
 * exception: it is written through directly. With `confineTo`, a link at the
 * target or at any directory below the root is refused, checked again just
 * before the rename; {@link AtomicFile.checkConfined} answers the same check
 * as data without writing, and {@link AtomicFile.makeParents} creates missing
 * parent directories under the same rule. {@link AtomicFile.readText} reads a
 * file's text exactly as on disk, a leading byte order mark kept and
 * optionally confined like a write, so a read,
 * edit and write round trip preserves it; {@link AtomicFile.checkReadable}
 * answers a confined read's check as data. {@link AtomicDirectory.write}
 * replaces a whole on-disk directory by staging it in a sibling and renaming
 * it into place.
 *
 * @packageDocumentation
 */

export { AtomicDirectory, AtomicDirectoryError, type AtomicDirectoryFiles } from "./AtomicDirectory.js";
export {
	AtomicFile,
	type AtomicFileAbsent,
	AtomicFileChangedError,
	type AtomicFileConfineOptions,
	type AtomicFileConfinement,
	AtomicFileGoneError,
	AtomicFileLockConflictError,
	type AtomicFileLockOptions,
	AtomicFileLockedError,
	type AtomicFileOptions,
	type AtomicFileParentsOptions,
	AtomicFileReadError,
	type AtomicFileReadOptions,
	type AtomicFileReadRefusalReason,
	type AtomicFileReadStep,
	type AtomicFileReadableOptions,
	type AtomicFileRefusalReason,
	AtomicFileStepError,
	type AtomicFileText,
	type AtomicFileUpdateCreateOptions,
	type AtomicFileUpdateError,
	type AtomicFileUpdateExistingOptions,
	type AtomicFileUpdateOptions,
	type AtomicFileUpdateStep,
	AtomicFileWriteError,
	type AtomicFileWriteStep,
} from "./AtomicFile.js";
