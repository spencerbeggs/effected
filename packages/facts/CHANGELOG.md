# @effected/facts

## 0.1.0

### Features

- First release of `@effected/facts`: a memoized derivation graph. Declare named sources and the facts computed from them, and a commit recomputes only the facts it reaches.

```ts
import { FactGraph } from "@effected/facts";

const graph = FactGraph.make();
const text = graph.source("text", "# Title");
const title = graph.fact("title", (read) => read(text).split("\n")[0]);

graph.get(title);
graph.commit([FactGraph.set(text, "# Title\nA body.")]).recomputed;
// [{ name: "title", key: undefined }]: facts that read "title" are not computed again
```

- A fact whose new result is `Equal.equals` to its old one stops the change there, and a node can supply its own `equals`

- `family` and `sourceFamily` hold one fact or source per key: `get` creates on first use, `peek` answers an `Option` without creating, `remove` releases

- `get` returns a `Result`. A compute function that throws, a failed dependency and a cycle are all a `FactFailure`, and a commit never throws because of one

- Cycles are found however they form, and recover when a commit breaks them

- `revision`, `takeLog` and `snapshot` say when a node changed, what ran, and what the graph looks like, and `FactGraph.label` writes a node as `name` or `name[key]`

- `removeSource` releases a source with every family member that reads only it

- Compute functions are synchronous and nothing is persisted. The package rests on `effect/reactivity`, which Effect marks unstable. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750
