# Async and offline UI source review

## Candidate

Frontend 4.1.2 includes the pending local network feedback, offline-save panel, offline reader and Shared UI font/matrix repairs. MCP 0.3.16 bundles the exact Svelte/CSS source hashes and owner-reviewed findings. Backend source remains in PR 265; no backend API contract is changed here.

## Owner review

On 2026-12-08 the owner explicitly approved updating the loading/offline UI review inventory and MCP package, conditional on browser, complete responsive and whole-screen verification. Only changed exact-source hashes and findings are refreshed; nonwaivable errors and review rules remain intact. New loading primitives pass without allowances.

## Evidence and commit condition

Earlier focused source validation is retained separately from the final complete commit gate:

- Async feedback: 144 consumer cases, 70 semantic cases, 89 UI regressions, 26 cross-engine cases and 720 complete ready-state responsive cases. Evidence: `/private/tmp/lawcast-network-loading/VERIFICATION.txt`.
- Offline-save panel: current and revision views each ran the canonical 40-case matrix, with complete light/dark phone/tablet/desktop screenshots. Evidence: `/private/tmp/lawcast-offline-panel/VERIFICATION.txt`.
- Offline reader: Node and Cloudflare PWA runtime coverage, canonical logo and online/offline navigation. Evidence: `/private/tmp/lawcast-offline-reader/VERIFICATION.txt`.
- Shared UI CI repair: original Pretendard 1.3.9 bytes are served locally with OFL and checksums; the 14 full template audits remain required in their own suite. No assertions or cases are removed.

These selected runs are not final commit authorization. Before committing, the tracked hook must pass `npm run test:e2e:all` on the complete unchanged staged source, with the real backend API target recorded. Any failure or subsequent source edit requires a fresh complete run. Final commit SHA, full-gate result and remote checks belong in the publication evidence, not an inferred success in this document.

## Release coupling

Keep the frontend vendored tarball, lockfile, MCP snapshot and protected review digests aligned. Merge supporting MCP PRs before consuming frontend releases. Ship backend rate-window changes through a separate root-pointer PR and verify its push deployment before frontend production integration. Keep unrelated dependency upgrades out of this release train.
