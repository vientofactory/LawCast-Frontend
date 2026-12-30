# Playwright CI execution

## Ownership and budgets

`scripts/playwright-matrix.ts` owns both inventories. `--list` retains every local suite, including real-backend integration. `--list-ci` expands only `default` into the native Playwright partitions `1/2` and `2/2`; it retains every other mock/contract suite and the existing exclusion of live integration from GitHub CI.

Each CI job keeps one worker and its 25-minute budget. Separate runners own their fixture ports, generated environment and browser processes. Do not run the two shards concurrently on one machine: they deliberately use the same strict-port mock fixture. Full-page revision audits belong to the existing `templates` suite and also run under the Cloudflare framework configuration.

## Completeness and failure propagation

Each default shard first discovers the complete unsharded configuration into `expected.json`, then executes its native partition with the unchanged required-test reporter. Outputs and artifact names include the partition ID. A compact artifact contains only the JSON discovery and execution reports; normal screenshots/traces remain in the existing evidence artifact.

The `Shared UI (default)` summary runs `scripts/check-default-shards.ts` using Node only, without another dependency/browser installation. It requires both artifacts, identical full discovery, successful single-attempt execution, and an exact disjoint union. Missing, extra, duplicate, skipped, retried, expected-failure and malformed results fail the check. `Frontend required checks` still requires every shared-UI job and now also requires this coverage summary. Branch protection is unchanged.

## Reporter probe isolation

The real Playwright subprocess in `scripts/playwright-gate.test.ts` is a skipped-case reporter probe, not a browser suite. Its generated config owns only `./artifacts` beneath its temporary config directory. Omitting `outputDir` lets Playwright clean the caller's default `test-results` tree, deleting retained reports and traces from other runs. The regression checks both failure propagation and preservation of the probe source; keep both assertions.

## Local validation

The normal `npm run test:e2e:all` command remains complete and unsharded. Neither CI shards nor filtered manual runs replace the pre-commit hook or the actual-backend integration prerequisite.

For diagnostics, run the partitions sequentially:

```sh
node scripts/run-playwright.ts --suite default --shard 1/2
node scripts/run-playwright.ts --suite default --shard 2/2
```

Only partitions declared by the CI matrix are accepted. The strict TypeScript Node suites cover matrix ownership, invalid partitions, report omissions/duplicates/failures and the unchanged commit gate. Compare actual discovery and execution reports before interpreting reduced wall time as preserved coverage.
