// What an open file can say about itself beyond core's `FileSystem.File`: its
// descriptor, where the implementation carries one, and the path the operating
// system has on record for that descriptor, which only Linux answers.

import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";

/** The non-negative integer `fd` an open file carries beside the members `FileSystem.File` declares. */
export const descriptorOf = (file: FileSystem.File): Option.Option<number> =>
	Predicate.hasProperty(file, "fd") && Number.isSafeInteger(file.fd) && Number(file.fd) >= 0
		? Option.some(Number(file.fd))
		: Option.none();

/**
 * Linux's own record of where the open file is. Any failure of the `readLink` is no answer, not an error: it is how
 * every other platform, and a Linux process without `/proc`, replies.
 */
export const truePathOf = (fs: FileSystem.FileSystem, file: FileSystem.File): Effect.Effect<Option.Option<string>> =>
	Option.match(descriptorOf(file), {
		onNone: () => Effect.succeed(Option.none()),
		onSome: (fd) => Effect.option(fs.readLink(`/proc/self/fd/${fd}`)),
	});
