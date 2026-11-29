---
"@effected/shell": patch
---

## Performance

- The nested scanner reuses its frame and substitution buffers between parses instead of allocating and doubling them on every scan. A long run of `$((`, `((` or `$(` now grows linearly across a megabyte. Before, V8's collections for the buffers' external memory made a 1 MiB to 4 MiB parse cost up to 8.9 times as much on Linux. A buffer that a later scan uses less than a quarter of is released, so one hostile parse does not pin its memory.
