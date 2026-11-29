---
id: "0031"
title: "@effected/files: AtomicFile.checkConfined answers the confined-write rule as data, makeParents creates parents inside a root, and readText keeps a BOM"
kind: adopt
shows: none
applies:
  "@effected/files": ">=0.5.0"
detect: ["confineReal", "readFileString", "[Ff][Ee][Ff][Ff]"]
closes: ["#1456"]
changesets: ["files-confined-check-and-read"]
---

- **Check before you write.** `AtomicFile.checkConfined(target, { confineTo })` runs the exact rule `AtomicFile.write({ confineTo })` enforces and answers `Confined` (with the real path the write would replace) or `Refused` (a stable `reason` code, the write's own refusal `description`, and the entry that refused). Find code that plans, previews or reports a confined write by resolving paths itself, often with `@effected/walker`'s `confineReal`, which resolves links where the write refuses them, and replace it. A `Refused` answer for a linked entry carries `target`, the entry's real path when it resolves, so code that called `realPath` to word "a link to X" against "links out of the root" compares `target` with the root's real path instead. The answer is a snapshot: the write still re-checks.
- **Create parents inside a root.** `AtomicFile.makeParents(target, { confineTo })` creates each missing directory one level at a time and re-checks after each, refusing a link anywhere below the root. Use it in place of a recursive `makeDirectory` before a confined write: a recursive mkdir follows a linked parent and creates directories outside the root before the write is refused. The root must exist.
- **Read text keeping a BOM.** `AtomicFile.readText(target, { confineTo? })` returns `{ text, bom }` with a leading U+FEFF kept in `text`, so read, edit, `AtomicFile.write` round-trips the file byte for byte. `FileSystem.readFileString` strips the mark and substitutes U+FFFD for invalid bytes. Find code that sniffs the raw bytes for EF BB BF and re-prepends the mark on write, and replace it. `readText` decodes strictly: invalid UTF-8, a UTF-16 file included, fails `InvalidData` instead of reading replacement characters. Code that reads through links inside a root on purpose, by resolving real paths itself (`confineReal`), passes `{ confineTo, links: "resolve" }` instead: the real target must stay strictly inside the real root and must resolve the same after the read. Pair it with a parser's `bom: "skip"` option (see 0037) so offsets stay relative to the text as read.
- Check every shape against the installed `.d.ts` before relying on it; the TSDoc names the windows a path-based filesystem cannot close.
