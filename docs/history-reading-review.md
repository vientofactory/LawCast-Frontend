# History reading source review

## Behavior and invariants

Frontend 4.1.4 keeps desktop change navigation inside the bounded comparison reader; mobile and short desktop views retain document scrolling. Focused record, selection and disclosure controls remain outside sticky overlays. Navigation waits for disclosure-owned motion and yields to a newer focus choice. Hit targets remain at least 44 physical pixels without reducing text size.

The offline-save panel follows the original text in current and archived views. API contracts, archive data, authorization, storage format and deployment bindings remain unchanged.

## Exact-source MCP review

The four changed Svelte files have zero static errors. The existing manual finding categories and counts are unchanged: NoticeChangeTimeline 17, RevisionTextDiff 5, detail route 25, SaveNoticeButton 0. Only the three existing nonempty review entries receive new source hashes and line locations; checker policy and nonwaivable error rules are unchanged. MCP 0.3.18 bundles this source snapshot for frontend 4.1.4.

## Browser evidence

On 2026-12-10, `node scripts/run-playwright.ts --suite open-layout` passed all 162 tests. The canonical MCP runner completed all 40 cases for each of the current detail, archived detail and comparison URLs, plus both existing offline-storage URLs: 200 real full-page PNGs with SHA256 reports. All rendered layout audits passed without duplicate section boundaries or horizontal overflow.

Complete light/dark 390px phone, 768px tablet and 1440px desktop screenshots were inspected for all three reading states. Original-text/save-panel ordering, section spacing, line ownership, readable Korean text and desktop split-reader alignment remain coherent. The clipped desktop result area is the intended independently scrollable, keyboard-focusable reader, not a document overflow workaround.

Artifacts are retained under `test-results/gate/open-layout/artifacts/*/responsive/`; the pre-publication copy is `/private/tmp/lawcast-frontend-release/browser-evidence/`. The required theme-state suite passed all 136 Firefox/WebKit desktop/touch tests, including focus, 200% text, motion and newer-focus cancellation. A selected suite or snapshot refresh does not replace the complete unchanged staged `npm run test:e2e:all` commit gate, including real-backend integration at `http://localhost:3001/api`.

## Pagination regression repair

The first complete gate stopped at 739/740 passing tests: retrying an older-history page issued a third request. The failure reproduced in all five focused repetitions. The route intentionally restores the appended load-older button with `focus({preventScroll:true})`; the workspace fallback incorrectly revealed that control, bringing the new sentinel into range.

An initial viewport-position guard preserved pagination but missed some enlarged-text record focus: four of ten repeated1440px/dark/200% tests failed. The final correction tracks the existing page request's lifetime in the UI component and suppresses only its load-button focus restoration. Native focus correction for all other controls remains active, including fully offscreen record controls. The original exact request count, document-scroll invariance, focus restoration and hit-testing assertions remain unchanged.

Both complete pagination and revision-workspace suites passed all171 tests across three repetitions after the final correction (4.2 minutes). The request state is rechecked both when focus arrives and before the scheduled animation-frame scroll, because focus can precede the click that starts loading. The complete gate must restart after this repair. Earlier selected passes and the single isolated sitemap runtime recovery are not complete-gate authorization.

## Post-layout focus timing

The fourth complete gate passed the Cloudflare sitemap runtime but stopped at135/136 theme-state cases: WebKit touch left part of a152px enlarged-text disclosure below the568px viewport. The single case passed15 standalone repetitions, so those repeats did not reproduce the whole-run ordering. Focus correction now runs after the native focus/layout frame and ResizeObserver-driven sticky-offset update rather than measuring in that same frame. The unchanged complete cross-engine theme suite then passed all408 cases across three repetitions (10.4 minutes), with no added test retries, skips or timeout changes.

## Rollback

Restore the prior frontend release through a reviewed, signed revert and the normal Pages main-push deployment. Restore the matching MCP tarball, lockfile, source snapshot and review inventory together. No database or browser-storage migration is required.
