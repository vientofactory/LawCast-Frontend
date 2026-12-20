# Rich-result metadata review

## Behavior and ownership

Bill detail pages describe an archival WebPage with a Legislation mainEntity instead of an Article whose author was incorrectly inferred from a collective proposer label. The proposed-bill label remains explicit. BreadcrumbList, canonical query handling, robots policy, primary-content SSR, archived source line breaks and share images are retained. WebPage/Legislation is not a Google law-specific rich-result feature; BreadcrumbList remains the supported rich-result target.

Descriptions prefer nonblank enabled AI summaries, then nonblank source excerpts, then known bill facts and an explicit missing-source statement. The home retains WebSite name/url and drops the retired SearchAction. No article representative image or unverified author list is invented.

## Independent review

A reviewer separate from the patch author inspected the complete changed source, validated all120 responsive case records and screenshot hashes, and manually inspected18 full-page home/detail/comparison images across both themes and phone/tablet/desktop. Fresh existing regressions passed150 desktop/mobile interaction cases and28 selected keyboard/accessibility/contrast cases; the reviewer independently parsed every actual result. Six helper unit cases also passed. No blocking patch-introduced finding was identified.

One LOW nonblocking recommendation remains: budget the missing-source fallback description so a long title/proposer does not push its qualifier outside a displayed snippet. This is not a Google hard length limit or a schema requirement. The optional change is deferred to preserve the exact independently reviewed source.

## Reviewed source and registration

| Source                                  | Raw SHA256                                                         | Normalized review subject                                          |
| --------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `src/routes/+page.svelte`               | `2b3a6f067edf2f4b87ac7ea7d68a0d892d8fc586baddaca95954d1e0e8ddf6a2` | `906b330f3fe4fe3dae901243d1ccc484aca679991adfda4b9f7b8dc37419e2e0` |
| `src/routes/notices/[num]/+page.svelte` | `c10b7d0a75b8bbbacaeab80785ecad1a927fc347295dde7dcb0bc021ac4ca7f1` | `2776be44b9176ff08c1687024c51ad86b5857106d8a25ce931fbcd2fce0e5800` |

MCP0.7.5 explicitly registers these two metadata subjects and the focus-repair subject below, retaining all prior subjects and diagnostic budgets. Its packaged `docs/reviews/frontend-rich-results-2026-12-16.md` records the independent assessment, evidence boundaries and registration. Neither local evidence submissions nor a project-local baseline can approve arbitrary source. No validator, allowance, snapshot or CSS-debt budget is relaxed.

The full frontend pre-commit gate, real-backend integration, protected PR review and exact-source CI are separate requirements. The selected Chromium cases and18-image manual sample are not complete cross-engine/accessibility or production Google eligibility certification. This review does not authorize a merge or deployment.

## Mandatory-gate focus repair

The initial complete commit gate passed22 suites, then exposed one existing WebKit focus-visibility failure at320x568 with200% text. The focused comparison disclosure was covered by the floating navigation even though its164px reservation was already correct. The failed strict hit-test, screenshot and trace are retained; no assertion, viewport, text scale or timeout was weakened.

The owning NoticeChangeTimeline focus handler now rechecks exposed geometry until two unchanged frames, bounded to12 measurements. A new focus, user input or component destruction cancels the pending job. Existing actual scroll-owner isolation and in-flight pagination suppression are retained. The one-shot handler deterministically fails both new delayed-native-scroll cases; the repair passes30 repeated WebKit cases and all144 Firefox/WebKit desktop/touch theme cases with no skips/retries. The final complete commit gate is rerun from the beginning after this repair.

This is a focused gate-discovered reader repair, not a claim that SEO metadata caused the issue. No visible markup, typography or CSS policy was changed. The additional exact NoticeChangeTimeline subject is registered only after its independent source/browser review; prior subjects and diagnostic budgets are retained.

Reviewed focus-repair source SHA256: `e069271ebfc5f39556daf565be9d18f2f6bb0896016695f7d4e11e8bc33a512d`; normalized subject: `d52be1ec8f84dd75d0d06f58c9d3b06a145aeafa8b5cda13b8928d4272ba936d`. A separate reviewer accepted this exact subject after independently checking all144 actual theme results and all80 responsive records/PNG hashes, plus9 focused/representative screenshots.
