---
"@effected/facts": patch
---

## Bug Fixes

- `commit` recomputes every computed fact its changes reach on Effect 4.2.2 too. That release leaves an atom that nothing observes stale at the end of a batch, so a commit answered an empty `recomputed`, a fact's revision did not move and a watch was told nothing until the fact was next read. Values read with `get` were not affected
