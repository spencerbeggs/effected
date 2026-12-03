---
"@effected/github": minor
---

## Features

`GitHubRepository.visibility` reads a repository's visibility as `"public"`, `"private"` or `"internal"` (`RepositoryVisibility`), failing closed: a missing repository is `notFound`, a refused read `unauthorized`, and an unrecognised value a decode failure rather than a guess (#1531).
