---
"@effected/glob": patch
---

## Bug Fixes

* Brace expansion follows brace-expansion 5.1.2: a numeric sequence's zero-padding comes from its endpoints alone, as in Bash, so `{1..10..02}` expands to `1 3 5 7 9` where it used to pad every value to two digits
