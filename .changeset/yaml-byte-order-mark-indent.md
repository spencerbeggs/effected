---
"@effected/yaml": patch
---

## Bug Fixes

* The `indentation` rule and style inference no longer read a leading byte order mark as one column of indentation
* Formatting or editing a document keeps the blank lines in and under a comment that stands between a key and its nested value. They were removed before
