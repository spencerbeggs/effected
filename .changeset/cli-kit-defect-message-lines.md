---
"@effected/cli-kit": patch
---

## Bug Fixes

* The default failure report indents each line of a defect's message after the first by two spaces and does not wrap it. A line break in a value the message quotes can no longer start a line that looks like the program's own output. A typed failure's message prints as written, as before.
