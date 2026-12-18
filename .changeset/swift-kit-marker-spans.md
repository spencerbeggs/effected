---
"@effected/kit": patch
---

## Performance

* `UntrustedText.block` and `UntrustedText.revealed` with `invisible: "keep"` take less time and memory on text holding many revealed controls or space look-alikes. Repeats of one character share a single marker span
