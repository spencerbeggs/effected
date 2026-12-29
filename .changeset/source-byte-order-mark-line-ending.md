---
"@effected/source": minor
---

## Features

### `ByteOrderMark`

The UTF-8 byte order mark, over decoded text and over bytes: `detect`, `strip`, `split` and `restore` for strings, `detectBytes`, `stripBytes`, `splitBytes` and `BYTE_LENGTH` for bytes. Only the first leading U+FEFF is a mark, so a second one, or one anywhere else, is content. UTF-16 and UTF-32 marks are not recognized.

### `LineEnding`

The line ending of a whole document. `detect` returns the most common break: a tie goes to LF, then CRLF, and a text with no break is LF. `normalize` rewrites every break as LF, and `apply` as the ending given.

```ts
import { ByteOrderMark, LineEnding } from "@effected/source";

const rewrite = (source: string, edit: (text: string) => string): string => {
	const { bom, text } = ByteOrderMark.split(source);
	return ByteOrderMark.restore(LineEnding.apply(edit(text), LineEnding.detect(text)), { bom });
};
```
