<p align="center"><img src="build/icon.png" width="128" alt="Docket logo: a canary docket slip with a stamp"></p>

# Docket

A keyboard-first Mac app for Jira and Trello that keeps your board in step with the work you actually did.

- **Capture** from any app with a global shortcut: one line, Enter, filed.
- **Focus** on an issue to move it, assign it, and time it from the menu bar.
- **Catch up** once a day: Docket reads your notes, commits and focus time, drafts the updates your board is missing, and files only what you approve.

Works with a Claude, ChatGPT or Gemini API key, or a signed-in Claude Code or Codex session.

## Develop

Requires Node 24 and macOS.

```sh
npm ci
npm run dev        # run the app with hot reload
npm run typecheck
npm test
npm run dist       # build dist/mac-arm64/Docket.app
npm run icons      # re-render the icons after editing assets/*.svg
```

The app opens on a connect screen. Choose "Demo workspace" to try it without credentials.

## Branches and releases

This repository follows [gitflow](https://www.atlassian.com/git/tutorials/comparing-workflows/gitflow-workflow).

| Branch | Purpose | Merges into |
|---|---|---|
| `main` | Released code. Every commit is a release. | |
| `develop` | The next release, integrated. Default branch. | |
| `feature/*`, `bugfix/*` | One change, branched from `develop`. | `develop` |
| `release/x.y.z` | Stabilising a release, branched from `develop`. | `main` |
| `hotfix/x.y.z` | Urgent fix, branched from `main`. | `main` |

Every pull request runs three required checks: branch policy, typecheck/test/build, and a macOS packaging run.

To release:

1. Branch `release/x.y.z` from `develop` and set that version in `package.json`.
2. Open a pull request into `main` and merge it with a merge commit.
3. The release workflow builds the installers, tags `vx.y.z`, publishes a GitHub release, and opens a pull request bringing `main` back into `develop`.

A hotfix is the same from step 1, branched from `main`.

Installers are not code-signed yet, so macOS will ask for confirmation the first time one is opened.
