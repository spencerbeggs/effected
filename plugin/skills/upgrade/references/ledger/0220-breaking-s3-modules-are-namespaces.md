---
id: "0220"
title: "s3: one namespace per module, the client, its options and its errors are members of S3Client and the service is S3Client.S3Client, and the head, put result and listed object are S3Object.Head, S3Object.PutResult and S3ListPage.ObjectSummary"
kind: breaking
shows: typed
applies:
  "@effected/s3": ">=0.6.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(S3ClientShape|S3ClientOptions|S3Credentials|S3PutOptions|S3GetOptions|S3ListOptions|S3ListAllOptions|S3Error|S3PutError|S3GetError|S3HeadError|S3DeleteError|S3ListError|S3Operation|S3InvalidRequestReason|S3NotFound|S3NotModified|S3PreconditionFailed|S3ConditionalConflict|S3RequestFailed|S3MalformedResponse|S3TransportError|S3InvalidRequest|S3ObjectSummary|S3ObjectHead|S3PutResult)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/s3[\"']", "^[[:space:]]*(type[[:space:]]+)?(S3ClientShape|S3ClientOptions|S3Credentials|S3PutOptions|S3GetOptions|S3ListOptions|S3ListAllOptions|S3PutError|S3GetError|S3HeadError|S3DeleteError|S3ListError|S3Operation|S3InvalidRequestReason),?[[:space:]]*$", "(yield\\*|provide\\(|service\\()[[:space:]]*S3Client([^A-Za-z0-9_.]|$)", "(<|[|])[[:space:]]*S3Client[[:space:]]*[>|,]|,[[:space:]]*S3Client[[:space:]]*[>|]", "(^|[^A-Za-z0-9_.])S3(Object|ListPage)\\.(make|makeOption|makeEffect|fields)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_\"'])(S3ObjectSummary|S3ObjectHead|S3PutResult)([^A-Za-z0-9_\"']|$)"]
exclude: ["*.md"]
---

- `@effected/s3` exports three namespaces, `S3Client`, `S3ListPage` and `S3Object`, from the root and from the subpaths of the same names. Check the names against the installed `.d.ts`.
- Operations, arguments, request signing and response reading are unchanged. The service key is still `@effected/s3/S3Client`.
- The name `S3Client` is now the module. The service tag is `S3Client.S3Client`: write `yield* S3Client.S3Client` and `Layer.Layer<S3Client.S3Client>`. `S3Client.layer(options)` and `S3Client.make(options)` keep their spelling.
- `S3ObjectSummary`, `S3ObjectHead` and `S3PutResult` drop the prefix: write `S3ListPage.ObjectSummary`, `S3Object.Head` and `S3Object.PutResult`. Their fields and schema identifiers are unchanged, so encoded values and error messages read the same. The last pattern finds the old names, and leaves a quoted one, which is a schema identifier.
- The names of the error classes change too: entry 0221 covers their `_tag`s.
- Old name to new name:

| Old | New |
| --- | --- |
| `S3Client` (the service class) | `S3Client.S3Client` |
| `S3Client.make`, `S3Client.layer` | unchanged, as exports of `S3Client` |
| `S3ClientShape` | `S3Client.Shape` |
| `S3ClientOptions` | `S3Client.Options` |
| `S3Credentials` | `S3Client.Credentials` |
| `S3PutOptions` | `S3Client.PutOptions` |
| `S3GetOptions` | `S3Client.GetOptions` |
| `S3ListOptions` | `S3Client.ListOptions` |
| `S3ListAllOptions` | `S3Client.ListAllOptions` |
| `S3Operation` | `S3Client.Operation` |
| `S3InvalidRequestReason` | `S3Client.InvalidRequestReason` |
| `S3Error` | `S3Client.S3Error` |
| `S3PutError` | `S3Client.PutError` |
| `S3GetError` | `S3Client.GetError` |
| `S3HeadError` | `S3Client.HeadError` |
| `S3DeleteError` | `S3Client.DeleteError` |
| `S3ListError` | `S3Client.ListError` |
| `S3NotFound` | `S3Client.S3NotFoundError` |
| `S3NotModified` | `S3Client.S3NotModifiedError` |
| `S3PreconditionFailed` | `S3Client.S3PreconditionFailedError` |
| `S3ConditionalConflict` | `S3Client.S3ConditionalConflictError` |
| `S3RequestFailed` | `S3Client.S3RequestFailedError` |
| `S3MalformedResponse` | `S3Client.S3MalformedResponseError` |
| `S3TransportError` | `S3Client.S3TransportError` |
| `S3InvalidRequest` | `S3Client.S3InvalidRequestError` |
| `S3ListPage` (the class) | `S3ListPage.S3ListPage` |
| `S3ObjectSummary` | `S3ListPage.ObjectSummary` |
| `S3Object` (the class) | `S3Object.S3Object` |
| `S3ObjectHead` | `S3Object.Head` |
| `S3PutResult` | `S3Object.PutResult` |

- No pattern finds `S3Object` or `S3ListPage` used as a type, a schema or with `instanceof`; `new S3Object(...)`, `new S3ListPage(...)` or a `new` of an error class such as `new S3TransportError(...)`, now `new S3Client.S3TransportError(...)`; `S3Client` used as a value elsewhere, such as `Effect.provideService(S3Client, client)` or `Layer.succeed(S3Client, client)`; `S3Client` as a type argument with a comma on each side, such as `Handler<Input, S3Client, Output>` with a generic of your own, or alone on a line of a type written over several lines; `S3Client` as a type outside a generic list, such as `(client: S3Client)` or `type Needs = S3Client`; `S3TransportError`, whose name is unchanged, alone on a line of an import of several lines from the package root; `S3Error` or an old error name alone on a line of an import of several lines (entry 0221 finds the error names); several names on one line of an import of several lines; a dynamic `import()` of the package; or a name read through a namespace import of the root (`S3.S3ClientOptions`, now `S3.S3Client.Options`). The typecheck reports each one.
- The third and fourth patterns also match correct code that imports the class by name from its subpath, `import { S3Client } from "@effected/s3/S3Client"`, where a bare `S3Client` is the service. Leave such a hit.
- A test that replaces a member of `S3Client` with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/s3/S3Client", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use.
