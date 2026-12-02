---
"@effected/ai-plugins": patch
---

## Bug Fixes

* The session briefing now warns when the session inherited a `NODE_OPTIONS` that imports tsx. That happens when a root `claude` or `copilot` script started it, and it makes a cold `pnpm install` die with `Cannot find package 'tsx'` and `pnpmfile worker exited`. The warning says to start installs with `NODE_OPTIONS=` and to begin the launch script with `NODE_OPTIONS=` too.

## Documentation

* The workspace-wiring, plugin and upgrade pages say to write a root `claude` or `copilot` script as `NODE_OPTIONS= claude …`, so an agent session does not hand the workspace's `--import=tsx` to every install it runs.
