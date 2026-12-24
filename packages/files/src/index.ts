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
 * answers a confined read's check as data. {@link AtomicFile.readBytes} is
 * the bounded read for a path untrusted input names: regular files only, at
 * most `maxBytes`, as bytes. {@link AtomicFile.create} creates a file only if
 * nothing is there, and {@link AtomicFile.withLock} runs an effect under a
 * lock file with stale-lock takeover. {@link AtomicDirectory.write}
 * replaces a whole on-disk directory by staging it in a sibling and renaming
 * it into place.
 *
 * @packageDocumentation
 */

export {
	AtomicDirectory,
	AtomicDirectoryError,
	type AtomicDirectoryFiles,
	type AtomicDirectoryOptions,
} from "./AtomicDirectory.js";
export {
	AtomicFile,
	type AtomicFileAbsent,
	type AtomicFileBytes,
	AtomicFileBytesError,
	type AtomicFileBytesStep,
	AtomicFileChangedError,
	type AtomicFileConfineOptions,
	type AtomicFileConfinement,
	type AtomicFileConfinementReason,
	AtomicFileCreateError,
	type AtomicFileCreateOptions,
	type AtomicFileCreateStep,
	AtomicFileExistsError,
	AtomicFileGoneError,
	type AtomicFileLinkLeads,
	AtomicFileLockBusyError,
	AtomicFileLockConflictError,
	AtomicFileLockError,
	type AtomicFileLockHolder,
	type AtomicFileLockOptions,
	type AtomicFileLockOwner,
	type AtomicFileLockStep,
	AtomicFileLockedError,
	AtomicFileNotRegularError,
	type AtomicFileOptions,
	type AtomicFileParentsOptions,
	type AtomicFilePrefix,
	type AtomicFileReadBytesOptions,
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
	type AtomicFileWithLockError,
	type AtomicFileWithLockOptions,
	AtomicFileWriteError,
	type AtomicFileWriteStep,
} from "./AtomicFile.js";
export { OpenFile } from "./OpenFile.js";
