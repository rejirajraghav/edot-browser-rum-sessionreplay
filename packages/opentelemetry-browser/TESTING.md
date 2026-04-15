# Testing @elastic/opentelemetry-browser

## Quick start

```bash
# From packages/opentelemetry-browser/
npm ci
npm run test:unit    # Node.js unit tests — no browser, fast
npm run test:smoke   # Playwright smoke tests — requires a prior build
```

---

## Test layers

| Layer | Runner | Command | What it covers |
|---|---|---|---|
| **Unit** | Node.js `--test` | `npm run test:unit` | Individual modules (session, replay, user, console-capture, etc.) |
| **Smoke** | Playwright | `npm run test:smoke` | Full instrumentation in real browsers (Chromium, Firefox, WebKit) |
| **Bundle** | esbuild/webpack/rollup | `npm run test:bundle` | Package can be consumed by each bundler |

---

## Unit tests

Unit tests live in `test/unit/`. They run in Node.js without a browser.

```bash
# Run all unit tests
npm run test:unit

# Run a single file
node --test test/unit/session.spec.js
node --test test/unit/replay.spec.js
```

### What is covered

| File | Module tested |
|---|---|
| `session.spec.js` | `lib/session.js` — session ID generation, rotation, idle timeout |
| `replay.spec.js` | `lib/replay.js` — sampling gate, pack/unpack, chunk splitting |
| `user.spec.js` | `lib/user.js` — setUser persistence, clearUser |
| `console-capture.spec.js` | `lib/console-capture.js` — level mapping, double-init guard |
| `route-tracker.spec.js` | `lib/route-tracker.js` — pushState/popstate wrapping |
| `network-config.spec.js` | `lib/network-config.js` — ignore URL and propagation matchers |
| `detector.spec.js` | `lib/detector.js` — browser brand/version parsing |
| `config-replay.spec.js` | `startBrowserSdkWithReplay` — samplingRate=0, packEvents flags |

---

## Smoke tests

Smoke tests live in `test/smoke/`. They use Playwright to drive real browsers and intercept OTLP exports.

### Prerequisites

```bash
# Build the IIFE bundles first — smoke tests load the built bundle
npm run build && cp build/* ./test/smoke/assets/

# Install Playwright browsers (first time only)
npx playwright install
```

### Run all smoke tests

```bash
npm run test:smoke
```

### Run a single test

```bash
npx playwright test test/smoke/session-id.spec.js --project=chromium
```

### Smoke test inventory

| File | What it asserts |
|---|---|
| `session-id.spec.js` | `session.id` resource attribute is present and identical on traces, metrics, and replay logs |
| `replay.spec.js` | After a click + forceFlush, `/v1/logs` contains scope `elastic-rrweb` with all required attributes (`rr-web.event`, `rrweb.type`, `rrweb.packed`, `session.id`) |
| `console-capture.spec.js` | `console.error('test')` produces a log record with `severityNumber: 17` and body containing `'test'` |
| `route-tracking.spec.js` | `history.pushState({}, '', '/new-page')` produces a `navigation.route_change` span with `page.url.path: '/new-page'` |
| `user.spec.js` | After `sdk.setUser({id:'u1'})`, a fetch span carries `user.id: 'u1'` as a resource attribute |
| `instr-document-load.spec.js` | `documentLoad` span is produced on page load |
| `instr-fetch.spec.js` | `GET` span is produced for a fetch call |
| `instr-user-interaction.spec.js` | `click` span is produced on button click |
| `instr-long-task.spec.js` | Long task span is produced (Chromium only — Firefox skips, no API) |
| `instr-web-exception.spec.js` | Uncaught error produces an ERROR log record |
| `instr-web-vitals.spec.js` | LCP/FCP log record with `browser.web_vital.name` attribute is produced |
| `config-replay.spec.js` | `samplingRate:0` emits no rrweb logs; `packEvents:true/false` sets `rrweb.packed` correctly |
| `network-advanced.spec.js` | With `advancedNetworkCapture:true`, fetch span carries `http.request.body` and `http.response.body` |

### Browser matrix and skip policy

| Browser | Notes |
|---|---|
| Chromium | Full test suite — all 49 tests pass |
| Firefox | Skips: `longtask` (no `PerformanceLongTaskTiming` API), `replay` tests (headless Firefox sets `navigator.webdriver = true` which activates the synthetics guard) |
| WebKit | Skips same as Firefox for replay; long task supported in WebKit |

Firefox replay tests are skipped by design — `navigator.webdriver` is `true` in all headless Firefox environments, which is the same signal used to detect synthetic monitoring runs. This is correct behaviour.

### Test server

Smoke tests start a local HTTP server on port 3000 (see `test/smoke/server.js`). The server serves test HTML fixtures from `test/smoke/fixtures/` and injects the built bundle via the `<!-- EDOT_PLACEHOLDER (DO NOT REMOVE)-->` comment in each fixture.

---

## Bundle tests

```bash
npm run test:bundle
```

Verifies the package can be consumed by Webpack 4, Webpack 5, and Rollup. Each bundler config is in `test/bundle/{webpack4,webpack5,rollup}/`.

---

## Writing new tests

### Unit tests
- Create `test/unit/<module>.spec.js`
- Use Node.js built-in `assert` and `node:test`
- Mock browser globals explicitly — unit tests run in Node.js, not a browser
- Test must be runnable independently: `node --test test/unit/my.spec.js`

### Smoke tests
- Create `test/smoke/<feature>.spec.js`
- Import `createCollector` from `test/smoke/test-utils.js` to intercept OTLP exports
- Add an HTML fixture in `test/smoke/fixtures/` using the `<!-- EDOT_PLACEHOLDER (DO NOT REMOVE)-->` injection point
- Wait at least 600 ms after triggering actions (OTel SDK has a 300 ms `OBSERVER_WAIT_TIME_MS`)
- Filter spans by `scope?.name` to avoid `resource.load` interference

### Style rules
- Match the existing spec style exactly
- No TypeScript in test files — plain JavaScript with JSDoc only
- One `describe` block per spec file

---

## CI

Tests run on every PR via GitHub Actions (`.github/workflows/test-edot.yml`). All tests must pass before merge.

- Latest runs: https://github.com/elastic/elastic-otel-rum-js/actions/workflows/test-edot.yml?query=branch%3Amain

For full test results including pass/skip/fail counts across all browsers, refer to [TEST-RESULTS.md](TEST-RESULTS.md).
