---
"@effected/cli": minor
---

## Features

* An unchanged schema has its own mark in reports, no longer the one for a skipped step
* Times, file counts and sizes are right-aligned, and a repeat count reads `9 ×` where the output supports Unicode, `9 x` elsewhere
* Row names line up when the marks differ in width, as they do without Unicode
* Rows in the live frame are links on a terminal that supports hyperlinks
