# Check runs and PR comments (`@effected/github`)

Both services follow the package's usual shape: a module holding a `Context.Service` of the same name,
with a `layer` requiring `GitHubClient.GitHubClient`, `Repo.Repo` resolved **per call** (not at layer
construction, so `Repo.provide(other)` works for a multi-repository caller),
and `makeTest`/`layerTest` doubles whose unstubbed members die when run,
naming themselves: calling one only builds the effect, so the defect is in
the `Exit` (`Cause.hasDies`), never thrown at the call site.

## `CheckRun`

```ts
import { CheckRun } from "@effected/github";

// the service: yield* CheckRun.CheckRun
// its rendered body: CheckRun.Output
```

### The bracket: `withCheckRun`

```ts
readonly withCheckRun: <A, E, R>(
  name: string,
  headSha: string,
  use: (id: number, conclude: Conclude) => Effect.Effect<A, E, R>,
) => Effect.Effect<A, E | GitHubError.GitHubError, R | Repo.Repo>;
```

`use` keeps its own `R` **and** its own `A` — the callback is never forced
into a self-contained layer just to participate in the bracket.

The bracket, in shape:

```ts
Effect.uninterruptibleMask((restore) =>
  Effect.gen(function* () {
    const recorded = yield* Ref.make<RecordedConclusion | undefined>(undefined);
    const creating = yield* Effect.forkChild(create(name, headSha), { startImmediately: true });
    // An interrupt here waits up to 10 seconds for the id, then concludes the run or stops the create.
    const run = yield* restore(Fiber.join(creating)).pipe(Effect.onInterrupt(() => concludeIfCreated(creating)));
    return yield* restore(use(run.id, conclude)).pipe(
      Effect.onExit((exit) =>
        Effect.flatMap(Ref.get(recorded), (chosen) => concludeFor(name, run.id, exit, chosen, complete)),
      ),
    );
  }),
)
```

**The bracket concludes on every exit, and it takes an exit-aware
finalizer to do it.** Left to itself, `concludeFor` reads the `Exit`:

| `use` exits | Default conclusion | Error channel |
| --- | --- | --- |
| success | `"success"` | **not** ignored — failing to record a success is a real failure |
| typed failure, or a defect | `"failure"` | ignored |
| interrupt only | `"cancelled"` | ignored |

An interrupt while the run is being created waits **at most ten seconds** for
GitHub's answer. A run answered in that time is concluded `"cancelled"` without
starting `use`; after it the create is stopped and the interrupt goes through.
The finalizer runs **uninterruptibly**, so the concluding `PATCH` survives the
very interrupt that triggered it, for **at most 30 seconds**, retries included.
Past them it is stopped, and the run may stay `in_progress`. With no interrupt
the `PATCH` has no limit of its own. The runner kills a cancelled job about ten
seconds after its first signal, so keep a sweep for runs left open when that
matters. Left as a plain `tap`/`tapError` pair instead, an interrupted `use` — a cancelled
workflow, a job timeout, a losing branch of a race — or a defect would leave
the check run `in_progress` forever; GitHub never reaps such a run, so it
blocks branch protection until someone deletes it by hand.

### `conclude`: the other four conclusions

The defaults answer "how did the *program* end". `conclude` answers "how did
the *check* go", which is a different question and the only one `use` can
answer:

```ts
// CheckRun.Conclude
type Conclude = (
  conclusion: (typeof Conclusion.literals)[number],
  output?: Output,
  options?: CompleteOptions, // { detailsUrl?, actions? }
) => Effect.Effect<void>;
```

That is how `"neutral"`, `"timed_out"`, `"action_required"` and `"skipped"`
become reachable without dropping to a raw `create`/`complete` pair. The
motivating case is a **findings-derived** verdict, where `"neutral"` means
*ran, advisory output, does not block branch protection* and a
`strict-warnings` input escalates it to `"failure"`:

```ts
check.withCheckRun("lint", sha, (id, conclude) =>
  Effect.gen(function* () {
    const findings = yield* lint();
    yield* conclude(deriveConclusion(findings, strictWarnings), report(findings));
    return findings;
  }),
);
```

Four properties, each pinned by a test:

1. **It records; it does not send.** The verdict goes in a `Ref` and the
   finalizer writes it — so the completion stays **one** request however many
   times you call `conclude`, and the **last** verdict wins.
2. **A recorded verdict wins on every exit path**, failure and interruption
   included. A findings-derived `"neutral"` is not overwritten by
   `"cancelled"` because the job was torn down afterwards.
3. **`use`'s own `A` is untouched.** `conclude` is a second parameter, not a
   return-value contract — which is also why a callback ignoring the second
   parameter still compiles.
4. **Its error channel is `never`.** The finalizer owns reporting; a caller
   that could observe a failed `complete` there would have to decide what to
   do about it while already on the way out.

Omit `output` to conclude without touching the rendered output — whatever
the last `update` wrote stays. Two discriminating mutants matter here: a
bracket reverted to a plain `tap` form fails the interruption and defect
scenarios while leaving success and typed-failure scenarios green, proving
the finalizer is genuinely exit-aware; and restricting the recorded verdict
to the success path only fails the two precedence scenarios, proving the
precedence is real rather than incidental.

### The explicit calls

Still the right tool when you need the run's `id` or `htmlUrl` **outside**
the bracket's scope, or when the run outlives the effect that created it.

| Member | Signature | Note |
| --- | --- | --- |
| `create(name, headSha, options?)` | `Effect<CheckRunRef, GitHubError.GitHubError, Repo.Repo>` | Starts `in_progress`; `options` can queue it and set `externalId` / `detailsUrl` |
| `get(id)` | `Effect<CheckRunRef, GitHubError.GitHubError, Repo.Repo>` | |
| `update(id, output?, options?)` | `Effect<CheckRunRef, GitHubError.GitHubError, Repo.Repo>` | Output truncated on the way out; omit it (`undefined`) to send no `output` key and change only `status` / `detailsUrl` |
| `complete(id, conclusion, output?, options?)` | `Effect<CheckRunRef, GitHubError.GitHubError, Repo.Repo>` | `output` optional, truncated when present; `options.detailsUrl` links the finished run |

`CheckRun.CheckRunRef` carries `id`, `name`, `url` and `status` among its fields; `url` falls back to `""` when
GitHub's `html_url` is absent.

### `CheckRun.Output`: automatic truncation, not a caller's job

```ts
// in the CheckRun module
const LIMIT_BYTES = 65_535;
const MAX_ANNOTATIONS = 50;

class Output extends Schema.Class<Output>("CheckRunOutput")({
  title: Schema.String,
  summary: Schema.String,
  text: Schema.optionalKey(Schema.String),
  annotations: Schema.optionalKey(Schema.Array(Annotation)),
}) {
  truncated(): Output { … }
}
```

`LIMIT_BYTES` and `MAX_ANNOTATIONS` are GitHub's real limits. The limit is a
**byte** limit: multi-byte characters like emoji or box-drawing glyphs cost
several bytes each, so counting characters passes while GitHub's API
answers 422. Truncation cuts on a whole UTF-8 code point boundary — slicing
mid-character decodes to the Unicode replacement character, and a
four-byte code point split at the wrong offset can produce **more than
one** replacement character, so the trim loops until none remain, then
appends a notice.

**You never call `truncated()` yourself in the ordinary path.** `update`
and `complete` call it on every request, so truncation is automatic. Call
it directly only when you need the cut value before sending it — logging
what will actually reach GitHub, for instance.

```ts
import { CheckRun } from "@effected/github";

const output = CheckRun.Output.make({
  title: "lint",
  summary: "3 findings.",
  // text and annotations are optionalKey — omit the key entirely to leave
  // them unset. Do NOT pass an explicit `undefined` for either (see below).
});
```

**Two ways to get burned here.**

**Trap (a) — the bare object literal, and a compile error that lies to
you.** Passing a plain `{ title, summary }` literal where a `CheckRun.Output`
is expected (e.g. straight into `conclude(...)`) fails at compile time
naming `truncated` as missing. The compiler is demanding the instance
*method* — a class instance is not a plain object — but its error text
names `truncated` as if it were a data field, which is exactly how a reader
ends up hunting for a field that doesn't exist. There is no `truncated`
field on the schema; construct through `CheckRun.Output.make({...})` and the
literal becomes a real instance, method included.

**Trap (b) — explicit `undefined` on an `optionalKey`, a runtime throw.**
This is the package's general v4 constructor rule, not something special
to check runs: `text` and `annotations` being `optionalKey` means the
**key** may be omitted, not that the value may be `undefined` —
`CheckRun.Output.make({ title, summary, text: maybeUndefinedString })`
throws at construction the moment `maybeUndefinedString` actually is
`undefined`, and the thrown error names a schema issue, not "you passed
`text: undefined`." Build the object with a conditional spread instead:

```ts
CheckRun.Output.make({
  title,
  summary,
  ...(renderedText === undefined ? {} : { text: renderedText }),
});
```

This is the same conditional-spread discipline `truncated()`
follows internally, and that [idioms](../../../effect/references/idioms.md) states generally — check
runs are simply where a caller is most likely to have an optional
`text`/`annotations` value already in hand.

### `Annotation`

```ts
class Annotation extends Schema.Class<Annotation>("Annotation")({
  path: Schema.String,
  startLine: Schema.Int,
  endLine: Schema.Int,
  level: AnnotationLevel, // "notice" | "warning" | "failure"
  message: Schema.String,
  title: Schema.optionalKey(Schema.String),
}) {}
```

On the wire, `startLine`/`endLine` become `start_line`/`end_line` and
`level` becomes `annotation_level` — the same readable-vocabulary /
wire-abbreviation split `ActionLogger.annotated` follows for workflow-command
annotations, kept consistent across both packages.

## `PullRequestComment`

```ts
import { PullRequestComment } from "@effected/github";
```

### `PullRequestComment.CommentMarker`: the hidden marker that makes a comment findable again

```ts
class CommentMarker extends Schema.Class<CommentMarker>("CommentMarker")({
  namespace: Schema.NonEmptyString,
  key: Schema.NonEmptyString,
}) {
  get html(): string; // `<!-- ${namespace}:${key} -->`
  matches(body: string): boolean;
}
```

A pure class, not a hardcoded string — the namespace is the caller's; a
general-purpose package has no opinion about whose comments these are.

### Members

| Member | Signature | Note |
| --- | --- | --- |
| `create(issueNumber, body)` | `Effect<CommentRecord, GitHubError.GitHubError, Repo.Repo>` | |
| `find(issueNumber, marker, options?)` | `Effect<Option.Option<CommentRecord>, GitHubError.GitHubError, Repo.Repo>` | **Paginates** — see below |
| `upsert(issueNumber, marker, body)` | `Effect<CommentRecord, GitHubError.GitHubError, Repo.Repo>` | Appends the marker, `find`s, then creates or updates |
| `delete(commentId)` | `Effect<void, GitHubError.GitHubError, Repo.Repo>` | |

`CommentRecord` is `{ id, body, url }`, with `body` defaulting to `""` when
GitHub's payload omits it.

**`find` paginates**, walking every page of issue comments through the
client's pagination before testing each one against `marker.matches`. A
single-page lookup that stops at the first hundred comments would let a
marker silently vanish on a busy pull request, and every `upsert` after
that would post a duplicate instead of updating the existing comment. There
is no size limit to reason about here beyond what pagination already
handles — unlike `CheckRun.Output`, comment bodies carry no enforced
truncation in this package.

### `upsert`'s exact flow

```ts
upsert: Effect.fn("effected.github.PullRequestComment.upsert")(function* (issueNumber, marker, body) {
  const { owner, repo } = yield* Repo;
  const marked = `${body}\n\n${marker.html}`;
  const existing = yield* find(issueNumber, marker);
  if (Option.isNone(existing)) {
    return yield* create(issueNumber, marked);
  }
  const updated = yield* client.request("PATCH /repos/{owner}/{repo}/issues/comments/{comment_id}", {
    owner,
    repo,
    comment_id: existing.value.id,
    body: marked,
  });
  return recordOf(updated);
}),
```

One call either way — no find-then-create dance at the call site, and the
marker is always appended fresh so a comment `upsert` writes is always
findable by the same marker on the next call.

```ts
import { PullRequestComment } from "@effected/github";
import { Effect } from "effect";

const marker = PullRequestComment.CommentMarker.make({ namespace: "release-action", key: "release-summary" });

const program = Effect.gen(function* () {
  const comments = yield* PullRequestComment.PullRequestComment;
  yield* comments.upsert(issueNumber, marker, "## Release summary\n\n…");
});
```
