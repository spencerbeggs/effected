---
id: "0019"
title: "github: run WorkflowArtifact.download for real in a test"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.46.0"
detect: ["WorkflowArtifact\\.(layer|download)"]
exclude: ["*.md"]
closes: ["#1803"]
changesets: ["github-app-replies"]
---

Replace a hand-written `HttpClient` that plays GitHub and its storage host with `TestArtifactServer.make({ artifacts })`, and provide its `layer` under `GitHubClient.layerFromToken`. Use `requests` to assert that no `storage` request has an `authorization` header. Keep `WorkflowArtifact.makeTest` where the test only needs bytes or a chosen error.
