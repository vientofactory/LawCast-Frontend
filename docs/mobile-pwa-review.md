# Mobile PWA review

## Behavior and data boundaries

List filters stay URL-owned. SvelteKit 3 snapshots preserve each independent
history entry, including identical URLs. Capture occurs before the loading track
changes layout. Restoration establishes compact-header density, waits for its
transition, then restores exact history coordinates or the explicit return link's
reading anchor. Bounded session metadata is only a new-detail-entry fallback.
Native modified clicks and same-origin return validation remain intact.

One app-shell observer owns visual-viewport height/offset, keyboard state and
installed mode. Safe-area gutters and measured bottom-navigation height reserve
space for content, consent and notifications. Installed-mobile navigation reuses
the header's routes and focus trap and hides while editing. Ordinary browsers and
desktops keep existing navigation.

Offline saving is opt-in for each bill. `lawcast-saved-notices-v1` contains only
number, title, proposal-reason/original text, revision and save time. It excludes
discussions, authors and queued requests. Invalid/oversized records and quota
failures do not claim success. The offline reader uses text insertion, explicit
removal and a canonical online link. Browser data clearing may remove saves.
Static worker cache v10 preserves the manual-save namespace during activation;
arbitrary pages and API responses remain uncached. Connection changes preserve
entered text. Updates offer refresh only after explicit confirmation.

## Approval and source review

On 2026-12-07 the owner explicitly approved the eight changed/new Svelte sources'
design review and MCP snapshot/package refresh. All eight complete sources have
zero static errors. Six require allowances for dynamic/custom layout; the two new
controls pass without allowances. Unrelated allowances and checker rules remain
unchanged. Exact source/finding hashes pin this approval in the frontend baseline
and MCP trusted inventory. MCP 0.3.13 carries the refreshed snapshot.

## Focused verification

- `npm run lint`, `npm run check`: pass; zero Svelte errors/warnings, with both
  TypeScript compilers checking the first-party tests.
- `npm run test:unit`: 77 pass, including viewport geometry, bounded positions,
  manual-save schema and byte-size rejection.
- Chromium: 34 pass. Four complete 40-case responsive matrices cover ordinary
  home plus installed home/list/detail (160 combinations, breakpoint neighbors,
  landscape and 200% text).
- Firefox/WebKit mobile-PWA configuration: 46 pass. Exact coordinate assertions,
  independent history entries, native modified clicks, dialog geometry, focus
  return and connection-change input preservation remain covered.
- Full production Node PWA suite: 54 pass. Full Cloudflare/workerd PWA suite:
  54 pass. These cover explicit save/read/remove, unselected bill fallback, quota
  failure, escaped markup, cache-upgrade preservation and update confirmation.
- Representative light/dark 390/768/1440 screenshots were inspected for installed
  home/list/detail and the genuinely offline reader. Automated geometry is not a
  claim of manual inspection of every screenshot in the 160-case matrix.
- The exact-source mandatory full commit gate is recorded separately in the PR;
  none of these focused checks replaces it. Earlier failure logs are retained.

## Full-gate regression diagnosis

The first mandatory gate passed 706 of 712 default-suite cases and rejected six
browser-navigation checks before any commit. Their unscoped `aria-controls`
selector matched both the browser header toggle and the hidden installed-app
more button. The tests now select the owning header region; existing visibility,
menu navigation, focus and text-wrap assertions remain unchanged. The responsive
helper also explicitly verifies that installed navigation is hidden in ordinary
browser mode. The entire gate is rerun from the beginning after this correction.

The next run passed all 712 default cases and preceding dedicated suites, then
exposed a WebKit history-test readiness race. A URL expectation alone did not
establish that the restored list had painted before the next full-document back
traversal. The test now requires the list region and settled header before the
second traversal; the independent-entry/final-link assertions remain unchanged.
That test passed 20 consecutive WebKit runs without retries (48.0 seconds).
The entire mandatory gate is restarted again after this test-only correction.

The isolated run later found a Firefox revision-link click occurring during the
native disclosure's opening animation. Traces show the disclosure still opening
and scroll anchoring moving the viewport during the click. The context-return
test now waits for that disclosure and scroll-triggered header geometry to settle
before clicking. Its revision URL, comparison selections and reload return-context
assertions are unchanged; no product code or timeout is modified.

A Cloudflare comparison-return regression also sampled a pre-paint selection
layout: the status row temporarily narrowed from 358 to 332 px, adding a line
and shifting records by 16 px. After two animation frames it returned to 358 px
and the action returned exactly to its original position at unchanged scroll.
The test now auto-waits for both original 3 px assertions after focus restoration,
so style invalidation and deferred rendering can finish. A fixed two-frame wait
alone was not deterministic. The focused-action assertion, delayed-font fault
injection and overall test timeout remain intact; no product source changes.

## Limits and recovery

Standalone/viewport fixtures do not certify physical iOS/Android installation or
hardware keyboards. Actual-backend integration is distinct from mock-data checks.
Frontend version 4.1.0 and MCP 0.3.13 prepare new features; no merge, deployment,
tag, release or root-pointer change is authorized here. Navigation PR235 and MCP
PR11 are prior publication boundaries; follow-up drafts disclose that dependency.

Reverse source, package and lockfile changes together to restore navigation-only
behavior. Independent-copy reverse-patch verification preserves baseline hashes.
Source rollback does not delete device-local saved data.
