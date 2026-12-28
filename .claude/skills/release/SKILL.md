---
name: release
description: Ship a new ShotRef desktop version to GitHub Releases (version bump, What's new, release notes, full tests, Windows installers, publish, check the update feed). Use when Ali says "release", "publish the release", "ship 1.x.y" or similar. Not for the claude.ai artifact.
---

# Release ShotRef

Ali is not a coder: report in plain words, one line per step. Stop and ask at every **ASK** below. A release is public and can't be taken back quietly.

## 0. Where things stand (no changes yet)

- `git branch --show-current` must be `main`. If the work is on another branch, ASK before merging it.
- Version: `node -p "require('./package.json').version"`. Is it newer than the last tag (`gh release list -L 1`)? If not, propose the next number (fix = x.y.Z+1, features = x.Y+1.0) and **ASK**.
- `git status --short`: list anything uncommitted in plain words, as "release files" or "other work". Other work stays out unless Ali says otherwise.

## 1. Words (one ASK for all three)

- `electron/whats-new.json`: newest entry first, `{"version": "<v>", "items": [...]}`. Items are short, plain sentences about what the user sees (CLAUDE.md voice: sentence case, no code names). Cumulative display is automatic, so cover this version only. Ali's rules (2026-11-30):
  - At most 5 items. Each is `Name: what it does for you`, under about 15 words (the box shows the name in bold).
  - Meaningful = the user notices something new or would do something differently. Everything else is covered by the last line.
  - Name the benefit, not the feature. Say where to find it only when the user would not find it otherwise ("in the gear menu").
  - End with "General performance and stability improvements." when there are also smaller changes. A small or fix-only release has only that line. Keep the exact wording: the box shows it once when several versions are listed.
  - Example (1.9.0): "Still mode: set up still pictures and keep each one on a film strip." / "Car chase demo: a 30-second chase to learn from, in the gear menu." / "See through their eyes: mount the camera on a person, or on a car's dashboard." / "A camera that feels real: natural float, operator lag and motion blur." / "General performance and stability improvements."
- `docs/RELEASE-NOTES-<v>.md`: the same points for GitHub readers, plus "Download: ShotRef-Setup-<v>.exe (installer) or ShotRef-<v>-portable.exe. Unsigned: Windows may warn; choose More info, Run anyway."
- Screenshots in `docs/img/` only if the look changed. Say which ones changed.
- README download button and install steps name the installer with its version (`ShotRef-Setup-<v>.exe`, two places): change them to the new version, or the button breaks once the release is out. README screenshots are made with the app in quiet mode and a stand-in for the AI (`node scripts/readme-shots.cjs . docs/img`, after `npm run build`).

Show Ali the What's new items and **ASK**: "Ship with these words?"

- Nothing personal (Ali's rule, 2026-12-04): no personal files (his footage, photos, projects, documents) and no personal email addresses in the installers, release files, README, screenshots, notes or commits. Check `build.files` in package.json, `git log --format=%ae | sort -u` (only the GitHub no-reply address), and `git grep -i -E "@(gmail|outlook|hotmail|yahoo|icloud)\."` prints nothing.

## 2. Clean install, then tests (full suite, the one time it is required)

- Clean install that matches the lockfile, so the installers ship exactly what was tested: `npm ci`. If `node_modules/electron/dist` is missing afterwards, run `node node_modules/electron/install.js`.
- Confirm Find a model's Poly Pizza key is there: `electron/polypizza-key.txt` must exist and be one line (it is git-ignored, so a fresh clone has none; Ali has the key). Without it the installed app can search only with a person's own key. Stop and ask Ali if it is missing. (`npm run dist:win` checks that it is inside the packaged app and `publish:win` refuses without it.)
- Confirm the AI assistant's runtime dependency is there: `node -e "require.resolve('@anthropic-ai/sdk')"` must print nothing and exit 0 (otherwise the shipped app can't reach Anthropic). Stop and report if it fails.
- `npm run build && npm test` (about 9 min, run in the background), then `npm run test:desktop`.
- Afterwards `tasklist | grep -ci electron` must print 0.
- Any failure: stop. Fix it or report it with the check's name. Never release on a failing test.

## 3. Commit and push (ASK)

- Commit only the release files (version, What's new, notes, screenshots, and fixes from step 2): `release: <v>`.
- **ASK** before `git push origin main`. `publish:win` refuses to run with uncommitted or unpushed work, by design.

## 4. Build and publish (ASK)

- `npm run dist:win` (about 3 min), after the last commit: it writes `release/build.json`, the record of this one run (commit, clean folder, hashes). Any commit, `npm run build` or edit after it that changes those files or the commit means running it again; `publish:win` checks the record, the files and `latest.yml` and refuses otherwise. It must end without a "Missing" or "uncommitted" line. Check that `release/` has `ShotRef-Setup-<v>.exe`, `.blockmap`, `ShotRef-<v>-portable.exe`, that `latest.yml` says `version: <v>`, and that `dist/version.json` does too.
- **ASK**: "Publish <v> to GitHub now? Installed copies will offer the update, and the web page changes to it." On yes: `npm run publish:win` (about 230 MB, a few minutes). At its end it updates the web page by itself (`scripts/publish-web.mjs`). If only that part fails, the release is fine: `npm run publish:web` tries again. Use `-- --draft` if Ali wants to look first; the web page then waits for `npm run publish:web` after the draft is published.

## 5. Check the update feed

- `gh release view v<v> --json assets -q ".assets[].name"` lists all 7 files (`latest.yml`, the installer, its blockmap, the portable exe, `ShotRef.html`, `version.json`, `build.json`).
- `latest.yml` on the release says `version: <v>`.
- If time allows, launch the previous installed version and confirm it offers <v>. Otherwise mark that "not checked".

## 6. Record and hand over

- PROJECT.md: rewrite Current state (`<v> RELEASED <date> (<release URL>)`) and append one Log line (tests with numbers, file sizes, what wasn't checked).
- Give Ali the release link and a short checklist:
  ```
  Build: <v>, <release URL>
  1. Open your installed ShotRef -> it offers <v> -> install it
  2. After the restart -> What's new lists the <v> items
  Reply with the numbers that didn't work.
  ```
- claude.ai page (Ali's rule, 2026-12-04: always, no extra ask): `npm run build`, check `dist/ShotRef.html` contains `<v>`, Artifact `read` of https://claude.ai/artifact/6uRy4QMBjvK9Rn5PLedSUq, then `publish` `dist/ShotRef.html` to that `url` with label `ShotRef <v>` (omit `capabilities`; it keeps `downloads`). Give Ali the link in the hand-over.

- Public web page (https://alistotlelb.github.io/ShotRef/, GitHub Pages): step 4 updated it and checked that the live page is the released file, byte for byte. Open it once, check About says `<v>`, and give Ali the link in the hand-over. Never push an unreleased `dist/` there.

## Traps already met

- Never `dialog.showMessageBox` in Electron code. Use `electron/popup.cjs` (CLAUDE.md).
- `three` and `mp4-muxer` stay devDependencies; only `electron-updater` and `@anthropic-ai/sdk` are runtime dependencies. Build the installers only after the `npm ci` of step 2, never from a hand-patched `node_modules`.
- A silent failed build makes old results look new: check that the `release/` file times are newer than the last commit.
