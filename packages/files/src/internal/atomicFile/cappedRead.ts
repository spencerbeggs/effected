// Reads of an open file that hold no more than a cap, and the read that opens only
// a regular file. Confinement is the caller's, through `checked` and `settled`.

import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";

/** What a path holds when it is not a regular file. */
type NonFile = Exclude<FileSystem.File.Type, "File">;

/** A bounded read's answer: the bytes with what the open handle reported, or the entry that is not a regular file. */
export type Capped =
	| {
			readonly _tag: "Bytes";
			readonly bytes: Uint8Array;
			readonly truncated: boolean;
			readonly size: number;
			readonly mtime: Option.Option<Date>;
	  }
	| { readonly _tag: "NotRegular"; readonly entry: NonFile };

/** The least a bounded read asks for at a time, so a file that grows past its reported size is still read in few calls. */
const READ_CHUNK = 64 * 1024;

/**
 * Reads an open file from its cursor with `read` until it ends or `total` passes `limit`: `bytes` is at most `limit`
 * long, and one byte past it is asked for, so `total > limit` says there is more. `size` is what the file reported, and
 * only sizes the asks.
 */
export const drain = <E>(
	read: (ask: number) => Effect.Effect<Option.Option<Uint8Array>, E>,
	limit: number,
	size: number,
): Effect.Effect<{ readonly bytes: Uint8Array; readonly total: number }, E> =>
	Effect.gen(function* () {
		const wanted = Math.min(size, limit) + 1;
		const chunks: Array<Uint8Array> = [];
		let total = 0;
		while (total <= limit) {
			const chunk = yield* read(Math.min(limit + 1 - total, Math.max(wanted - total, READ_CHUNK)));
			if (Option.isNone(chunk) || chunk.value.length === 0) break;
			chunks.push(chunk.value);
			total += chunk.value.length;
		}
		const bytes = new Uint8Array(Math.min(total, limit));
		let offset = 0;
		for (const chunk of chunks) {
			const part = chunk.subarray(0, bytes.length - offset);
			bytes.set(part, offset);
			offset += part.length;
		}
		return { bytes, total };
	});

/**
 * Reads exactly `length` bytes of an open file from its cursor into one buffer of that length, `READ_CHUNK` at a time,
 * stopping early only where the file ends: the bytes held are never more than `length`, and nothing past it is asked
 * for. A file that ended early answers the bytes it gave.
 */
const fill = <E>(read: (into: Uint8Array) => Effect.Effect<number, E>, length: number): Effect.Effect<Uint8Array, E> =>
	Effect.gen(function* () {
		const buffer = new Uint8Array(length);
		let filled = 0;
		while (filled < length) {
			const count = yield* read(buffer.subarray(filled, Math.min(length, filled + READ_CHUNK)));
			if (count === 0) break;
			filled += count;
		}
		return filled === length ? buffer : buffer.slice(0, filled);
	});

/**
 * Reads at most `maxBytes` of `file`, and only if it is a regular file: `readBytes`' read, and the read of a lock
 * file. The entry is examined before it is opened (`stat` when `follow`, else `lstat` and an `open` that refuses a
 * link at the last component), so a FIFO or a device found there is not opened, and the open handle is examined again
 * before a byte is read, which refuses one swapped in after the first examination once it is open. One byte past the cap is asked for, which is how `truncated` is known without trusting the reported
 * size. `at` names the step a filesystem failure came from, `checked` may refuse the open handle before it is read, and
 * `settled` may refuse the answer after it: it runs once on every answer, while the file is still open, with what the
 * handle's own `stat` said, or nothing when no handle was asked, and the open handle with the bytes read when there are
 * any. `flag` opens the file for writing too, for a `settled` that writes to it.
 * Under `prefix` (`readPrefix`'s read) nothing past the cap or the reported size is asked for, and `truncated` says
 * only that fewer bytes came back than the size reported.
 */
export const readCapped = <E>(
	fs: FileSystem.FileSystem,
	file: string,
	maxBytes: number,
	follow: boolean,
	at: <A, R>(
		operation: "stat" | "open" | "read",
		effect: Effect.Effect<A, PlatformError.PlatformError, R>,
	) => Effect.Effect<A, E, R>,
	{
		checked = () => Effect.void,
		settled = () => Effect.void,
		prefix = false,
		flag = "r",
	}: {
		readonly checked?: (handle: FileSystem.File) => Effect.Effect<void, E>;
		readonly settled?: (
			opened?: FileSystem.File.Info,
			read?: { readonly handle: FileSystem.File; readonly bytes: Uint8Array },
		) => Effect.Effect<void, E>;
		readonly prefix?: boolean;
		readonly flag?: "r" | "r+";
	} = {},
): Effect.Effect<Capped, E> =>
	Effect.gen(function* () {
		const notRegular = (entry: NonFile, opened?: FileSystem.File.Info) =>
			Effect.as(settled(opened), { _tag: "NotRegular", entry } as const);
		const before = yield* at("stat", follow ? fs.stat(file) : fs.lstat(file));
		if (before.type !== "File") return yield* notRegular(before.type);
		return yield* Effect.scoped(
			Effect.gen(function* () {
				const plain = fs.open(file, { flag });
				// Windows has no such flag, and Effect's Node file system refuses it there before it opens anything: the name is
				// examined again once the file is open instead, which misses only a link put there and taken away in between.
				const [handle, flagged] = yield* at(
					"open",
					follow
						? Effect.map(plain, (opened) => [opened, true] as const)
						: fs.open(file, { flag, noFollow: true }).pipe(
								Effect.map((opened) => [opened, true] as const),
								Effect.catchIf(
									(error) => error.reason._tag === "BadArgument",
									() => Effect.map(plain, (opened) => [opened, false] as const),
								),
							),
				);
				if (!flagged) {
					const now = yield* at("stat", fs.lstat(file));
					if (now.type !== "File") return yield* notRegular(now.type);
				}
				yield* checked(handle);
				const info = yield* at("stat", handle.stat);
				if (info.type !== "File") return yield* notRegular(info.type, info);
				const size = Number(info.size);
				if (prefix) {
					const bytes = yield* fill((into) => at("read", handle.read(into)), Math.min(size, maxBytes));
					yield* settled(info, { handle, bytes });
					return { _tag: "Bytes", bytes, truncated: bytes.length < size, size, mtime: info.mtime } as const;
				}
				const { bytes, total } = yield* drain((ask) => at("read", handle.readAlloc(ask)), maxBytes, size);
				yield* settled(info, { handle, bytes });
				return { _tag: "Bytes", bytes, truncated: total > maxBytes, size, mtime: info.mtime } as const;
			}),
		);
	});
