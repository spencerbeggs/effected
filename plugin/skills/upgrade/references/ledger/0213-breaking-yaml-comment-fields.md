---
id: "0213"
title: "yaml: each comment field of a node has one meaning, with commentInside on a collection and comment on a pair"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])commentAfter([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])placement([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])Yaml(Map|Seq|Pair)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The `comment` of a `YamlMap` or a `YamlSeq` in flow style is the comment behind the closing bracket, on one line or several. The lines before that bracket are in the new `commentInside`. They were in `comment`: read `commentInside` where code wants them, and set it where code builds a node with a comment inside the brackets. A `comment` on such a node is written behind the bracket now, also on a node with `sourceMultiline` or with comments among its items.
- A `YamlPair` has a `comment`: the one on the line of the `:` of an entry written with a `?`, with the value on the lines below or absent. For a scalar key, `? a` with `: # c` below, it was the `comment` of the key. For a key that is a list, a mapping or a block scalar it was on the value. In `a: # c` it stays the `comment` of the key.
- Code that rebuilds a pair from its `key` and its `value` loses this comment. Spread the pair: `YamlPair.make({ ...pair, value })`.
- A comment behind a key that is a flow collection and ahead of its `:`, such as `? [a] # k` with `: v` below, is the `comment` of the key and stays behind it when it is written. So is the one on the line that a plain or a quoted key ends on, where the text of the key has a line break. Such a key may be written as a block scalar, `? |- # k`, with the comment in its header. A comment on a line of its own between such a text and the `:` is not the key's. Both were on the value. With no value it was the `comment` of the key already, but was written behind the `:`, and it stays behind the key now. So does the comment in the header of a block scalar that is a key with no value, `? |- # h`. Update a snapshot that holds such a text.
- The `placement` of a `Comment` event of `YamlVisitor` has two more values. `"inside"` is a `commentInside` and comes right before the end event of its collection. It was `"trailing"` ahead of the start event. `"entry"` is the `comment` of a pair and comes between the events of its key and of its value, at the path and the depth of the `Pair` event. It was `"trailing"`. The compiler flags a `switch` or a `Match` that must cover every value.
- `commentAfter` is no field. No release has it, only a build of the repository between two releases. Such a build held three things in it: the comment behind the bracket of a flow collection of several lines, which is `comment`; the one behind the `:` of a key that is a collection, which is the `comment` of the pair; and a second comment below a collection in block style, which joins its `comment`. A decode of a `YamlMap` or a `YamlSeq` with that key fails with an error at it.
- The search finds the names. It does not find code that reads the comment of a node it got from `find`, `findAtOffset` or `YamlDocument` without naming a class, nor stored JSON of encoded nodes: look for `.comment` beside those calls. Nor does it find code that collects the `Comment` events of `YamlVisitor` and never reads `placement`: the comment inside the brackets came before the one behind them and ahead of the start event, and comes after it and ahead of the end event now. Look for `YamlVisitor` where the order of the comments matters.
