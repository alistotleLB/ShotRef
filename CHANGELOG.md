# Changelog

Developer notes on each milestone, newest first. What users see after an update comes from `electron/whats-new.json`, written at release time (the `release` skill), which also raises the version in `package.json`.

## Unreleased (next: 1.12.0)

### The assistant's test set (2026-12-08)
- `scripts/ai-bench.cjs`: 12 fixed requests run through the real assistant, quietly, with a side-by-side report of two runs (problems left, rounds, looks, tokens, dollars, time).
- Two made-up, AI-generated sample photos for the photo-match requests (`test/fixtures/bench/`).
