---
id: "0069"
title: "source: ByteOrderMark.restore takes { bom }, and a call that still passes a boolean loses the mark"
kind: breaking
shows: behavioural
applies:
  "@effected/source": ">=0.7.0"
detect: ["ByteOrderMark\\.restore\\(.*,[[:space:]]*(true|false|[A-Za-z0-9_.]*[Bb]om|ByteOrderMark\\.detect\\([^)]*\\))\\)", "ByteOrderMark\\.restore\\([[:space:]]*$"]
exclude: ["*.md"]
---

- `ByteOrderMark.restore(text, bom)` is `ByteOrderMark.restore(text, { bom })`. Check it against the installed `.d.ts`.
- The value `ByteOrderMark.split` answers can be passed as the second argument whole.
- Typed code that passes a boolean does not compile. A JavaScript caller, or one whose argument is `any`, that still passes `true` gets the text back without its mark, and nothing reports it. Read each such call.
- The search finds a call on one line, and the first line of one that spans several, moved or not. It does not find a boolean under another name, such as `restore(text, hadMark)`: search for `ByteOrderMark.restore(` and read the rest.
