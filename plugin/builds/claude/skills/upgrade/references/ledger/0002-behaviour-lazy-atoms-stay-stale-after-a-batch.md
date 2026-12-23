---
id: "0002"
title: "effect/reactivity: a lazy atom nothing observes stays stale after Atom.batch, and its dependents lose early cutoff"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.2"
detect: ["Atom\\.(batch|keepAlive)\\("]
exclude: ["*.md"]
---

Before 4.2.2, `Atom.batch` rebuilt every atom its writes reached. It now rebuilds only the observed ones: those with a listener, a mount, an observed dependent, or `Atom.setLazy(atom, false)`. A lazy atom that nothing observes stays stale until its next read (Effect-TS/effect#12000). `Atom.keepAlive` does not make an atom observed.

Two things follow for a graph of derived values that nothing subscribes to:

- Work inside a derived atom does not run when the batch ends. A counter, a log or a write that relied on it sees nothing until the next read.
- Early cutoff is gone. A dependent is marked stale before the atom it reads is compared, so it recomputes on its next read even when that atom came out equal.

The values read are correct either way. Where the timing or the cutoff matters, wrap each derived atom: `Atom.setLazy(Atom.keepAlive(atom), false)`. That behaves the same on 4.2.1. A graph on `@effected/facts` needs the version its own entry names.
