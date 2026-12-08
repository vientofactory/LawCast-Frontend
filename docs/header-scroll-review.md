# Scroll-density header review

## Ownership and behavior

The shared `Header.svelte` keeps sticky positioning. It enters compact mode above
160 px and expands below 48 px; the gap prevents height changes from toggling the
state repeatedly. Its local styles collapse the supporting caption, reduce the
logo to 2 rem and keep a 4 rem minimum row. Wide menus retain labels while folding
icons. Narrow layouts preserve their existing menu and accessible names.

## Explicit review approval

On 2026-12-07, the owner explicitly approved the changed header's review findings
and the accompanying MCP snapshot/package refresh after reviewing the reported
browser and screenshot evidence. Only the header allowance changes; unrelated
allowances and checker rules remain unchanged.

The dynamic classes preserve active-route indicators, theme controls and the
mobile menu. The custom styles reuse existing semantic colors and responsive
container boundaries. Sticky positioning, labels, 44 px navigation hit areas and
mobile menu focus restoration remain covered by the browser tests. The grid,
logo and icon transitions last 220 ms; reduced motion disables them, including an
otherwise inherited caption visibility transition.

## Browser evidence

The final focused command is:

```sh
PLAYWRIGHT_BASE_URL=http://localhost:5185 npx playwright test --config playwright-configs/playwright.config.ts e2e/header-scroll.spec.ts e2e/brand-animation.spec.ts e2e/hard-reload-styles.spec.ts e2e/readability-actions.spec.ts e2e/revision-workspace.spec.ts
```

The unchanged final candidate passed 43 cases on Chromium. Coverage includes
390/768/1440 px in both themes, sticky geometry, compact/expanded states,
hysteresis, keyboard menu closure/focus return, interrupted transitions,
reduced motion and restored scroll after reload. The existing symbol-only hover
animation suite remains intact and passes.

The shared responsive runner also passes all 40 mandatory combinations on the
home route, including breakpoint neighbors, landscape and 200% root text.
Rendered layout audits pass in all six compact width/theme states. Complete
full-page screenshots and viewport screenshots were inspected for those six
states. These checks do not claim physical-device, cross-engine or production
backend certification.

The dedicated production-build open-layout accessibility scan also passes all
eight width/theme cases across its complete 15-route list, without changing its
axe assertions.

The first full gate exposed an initial-style contract regression: menu links must
retain only background/color transitions. Link hit areas now stay constant;
icon width/margin and the header own density motion instead. All four existing
hard-reload style tests pass without changing their assertions.

The second full gate passed 697 of 699 default-suite cases and exposed two
verification assumptions. The caption now collapses geometrically without fading its text, preserving
full contrast throughout the transition instead of depending on audit timing. The revision-reader
check retains its three-pixel tolerance while accounting for the header height
delta, and additionally checks the focused action's unchanged viewport position.
Its delayed-font fault injection, comparison selection and return-focus
assertions remain intact. The changed revision suite joins dual-compiler strict checks.

The full commit gate is independently enforced by `.githooks/pre-commit`; this
focused evidence does not replace it. Detailed local logs, source hashes and
independent-copy rollback proof are retained in
`/private/tmp/lawcast-compact-header/VERIFICATION.txt`.
