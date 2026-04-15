<!--
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
-->

# EDOT Browser RUM — Smoke Test Results

**Date:** 2026-04-14  
**Package:** `@elastic/opentelemetry-browser` (`packages/opentelemetry-browser`)  
**Test runner:** Playwright  
**Browsers tested:** Chromium, Firefox, Mobile Chrome (Pixel 5), Google Chrome (stable channel)

---

## Summary

| Browser       | Passed | Skipped | Failed | Total |
|---------------|--------|---------|--------|-------|
| Chromium      | 49     | 0       | 0      | 49    |
| Firefox       | 40     | 9       | 0      | 49    |
| Mobile Chrome | 49     | 0       | 0      | 49    |
| Google Chrome | 49     | 0       | 0      | 49    |
| **Total**     | **187**| **9**   | **0**  | **196** |

> Firefox skips are intentional — see [Skip Policy](#skip-policy) below.

---

## Build Artefacts

| Bundle | Size |
|--------|------|
| `elastic-otel-browser-rum.js` | unminified |
| `elastic-otel-browser-rum.min.js` | **244 KB** minified (down from 364 KB; rrweb downgraded from `2.0.0-alpha.20` to `1.1.3` stable) |

---

## Test Spec Files

### `actions.spec.js` — User Action API

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `addAction` creates a named INTERNAL span with custom and session attributes | ✓ | ✓ | ✓ | ✓ |
| 2 | `recordException` creates an error span with exception event | ✓ | ✓ | ✓ | ✓ |
| 3 | `addRelease` tags subsequent spans with release attributes | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `addAction(name, attrs)` creates a zero-duration INTERNAL span with correct name, attributes, `session.id`, and `page.url`. `recordException(error)` creates an error span with an attached OTel exception event. `addRelease(name, version)` propagates release attributes to subsequent spans via `setGlobalAttributes`.

---

### `agent-metadata.spec.js` — SDK Identity

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should export agent metadata default case | ✓ | ✓ | ✓ | ✓ |

**What is tested:** Resource attributes `telemetry.distro.name`, `telemetry.distro.version`, and `telemetry.sdk.name` are present on exported spans, confirming the SDK identifies itself correctly to Elastic backends.

---

### `config-disabled.spec.js` — SDK Enable/Disable Toggle

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should not export if EDOT is disabled via configuration | ✓ | ✓ | ✓ | ✓ |
| 2 | Should export if EDOT is enabled via configuration | ✓ | ✓ | ✓ | ✓ |
| 3 | Should export if EDOT has the default configuration | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `disabled: true` fully suppresses all OTLP export requests. Default config (`disabled` unset) and explicit `disabled: false` both allow normal export.

---

### `config-endpoint.spec.js` — OTLP Endpoint Override

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should send export requests to the configured endpoint | ✓ | ✓ | ✓ | ✓ |

**What is tested:** The `otlpEndpoint` config key is honoured — export requests hit the configured URL, not the default.

---

### `config-export-headers.spec.js` — Custom Export Headers

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should add the configured headers in export requests | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `exportHeaders: {'Authorization': 'Bearer token'}` injects the header into every OTLP HTTP request.

---

### `config-replay.spec.js` — Replay Configuration Parameters (new)

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `replay.samplingRate:0` — no `elastic-rrweb` logs are emitted | ✓ | — (skip) | ✓ | ✓ |
| 2 | `replay.samplingRate:100` — replay logs are emitted on forceFlush | ✓ | — (skip) | ✓ | ✓ |
| 3 | `replay.errorSamplingRate:100` — `unhandledrejection` triggers replay when base rate is 0 | ✓ | — (skip) | ✓ | ✓ |
| 4 | `replay.privacy.maskAllInputs:true` — input text is masked in rrweb body | ✓ | — (skip) | ✓ | ✓ |
| 5 | `replay.privacy.maskAllInputs:false` — input text appears unmasked in rrweb body | ✓ | — (skip) | ✓ | ✓ |
| 6 | `replay.quality.packEvents:true` — `rrweb.packed` attribute is 1 | ✓ | — (skip) | ✓ | ✓ |
| 7 | `replay.quality.packEvents:false` (default) — `rrweb.packed` attribute is 0 and body is parseable JSON | ✓ | — (skip) | ✓ | ✓ |
| 8 | `kibanaUrl` set — `getSessionUrl()` returns a Kibana Discover URL with `session.id` | ✓ | ✓ | ✓ | ✓ |
| 9 | `kibanaUrl` not set — `getSessionUrl()` returns null | ✓ | ✓ | ✓ | ✓ |
| 10 | `getSessionUrl(fromMs, toMs)` — includes `from`/`to` time params | ✓ | ✓ | ✓ | ✓ |

**What is tested:** Comprehensive coverage of the `replay.*` config subtree using the `?cfg=<JSON>` configurable fixture. Verifies sampling control, privacy masking, event packing, and the Kibana session URL helper across all parameter combinations. Firefox skips replay-specific tests (see Skip Policy).

**Bugs fixed to make these pass:**
- `samplingRate:0` was emitting 1 log — startup marker was unconditionally emitted before `_live` flag check. Fixed by gating the startup marker on `_live`.
- `packEvents:true/false` showed `rrweb.packed: undefined` — startup marker log had no `rrweb.packed` attribute. Fixed by adding the attribute to the startup marker.
- `packEvents:false` body parse failed — startup marker `body` was the string `'replay-started'` (not JSON). Fixed by using `JSON.stringify({type:99,...})` for consistency.

---

### `console-capture.spec.js` — Console Log Capture

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `console.error` produces log record with `severityNumber: 17` and matching body | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `startConsoleCapture` intercepts `console.error` and emits an OTel LogRecord with `severityNumber: 17` (ERROR) and a body that includes the original message.

---

### `context-manager.spec.js` — Async Context Propagation

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should carry context on different async operations and functions | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `AsyncApisContextManager` propagates OTel context across `setTimeout`, `Promise`, XHR, and fetch boundaries so child spans are correctly parented.

---

### `error-utils.spec.js` — Error Tracking Utilities

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `addBreadcrumb` stores entries retrievable via `getBreadcrumbs` | ✓ | ✓ | ✓ | ✓ |
| 2 | `setErrorHandler` can suppress `recordException` from emitting a span | ✓ | ✓ | ✓ | ✓ |
| 3 | `setErrorHandler` can add extra attributes to the recorded span | ✓ | ✓ | ✓ | ✓ |
| 4 | `recordException` attaches breadcrumbs as JSON attribute on the span | ✓ | ✓ | ✓ | ✓ |
| 5 | `attachToErrorBoundary` patches `componentDidCatch` on a class | ✓ | ✓ | ✓ | ✓ |

**What is tested:** The full error-utils module: circular breadcrumb buffer (50-entry cap), error handler hook (suppress or augment), breadcrumb serialisation on exception spans, and duck-typed React error boundary patching.

---

### `instr-document-load.spec.js` — Document Load Instrumentation

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should export document load related spans with timing events | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `@opentelemetry/instrumentation-document-load` emits spans for DNS, TCP, request, and DOM interactive timings on page load.

---

### `instr-fetch.spec.js` — Fetch Instrumentation

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should export fetch related spans | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `@opentelemetry/instrumentation-fetch` emits `SPAN_KIND_CLIENT` spans for outgoing `fetch()` calls with correct HTTP attributes (`url.full`, `http.response.status_code`).

---

### `instr-long-task.spec.js` — Long Task Instrumentation

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should export long task related spans | ✓ | — (skip) | ✓ | ✓ |

**What is tested:** `@opentelemetry/instrumentation-long-task` uses `PerformanceObserver` to capture tasks blocking the main thread for >50 ms and emits them as spans. Firefox does not support the Long Tasks API.

---

### `instr-web-vitals.spec.js` — Core Web Vitals

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should export web vitals | ✓ | ✓ | ✓ | ✓ |

**What is tested:** LCP, FCP, CLS, INP, and TTFB metrics are captured from the `web-vitals` library and exported to `/v1/metrics` as OTel Histogram instruments.

---

### `instr-xhr.spec.js` — XHR Instrumentation

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | Should export XMLHttpRequest related spans | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `@opentelemetry/instrumentation-xml-http-request` emits `SPAN_KIND_CLIENT` spans for outgoing XHR calls.

---

### `lifecycle.spec.js` — Page Lifecycle / Flush on Hide

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `visibilitychange` hidden triggers forceFlush — pending spans are exported | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `attachLifecycleHandlers` listens for `visibilitychange` (when `document.hidden === true`) and calls `forceFlush()` so in-flight telemetry is not lost when the user switches tabs or closes the page.

---

### `metrics-api.spec.js` — Metrics Public API

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `recordMetric`, `incrementCounter`, and `measure` export data to `/v1/metrics` | ✓ | ✓ | ✓ | ✓ |
| 2 | `startResourceTimingObserver` emits `resource.load` spans for page resources | ✓ | ✓ | ✓ | ✓ |

**What is tested:** Public metrics API methods (`recordMetric` → UpDownCounter, `incrementCounter` → Counter, `measure` → Histogram) all produce metric data at the OTLP endpoint. `startResourceTimingObserver` emits INTERNAL spans named `resource.load` with `url.full`, `http.response_content_length`, `resource.duration.ms`, and `resource.initiator_type` for every page resource.

---

### `network-advanced.spec.js` — Advanced Network Capture (opt-in)

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `advancedNetworkCapture` attaches request and response body to fetch span | ✓ | ✓ | ✓ | ✓ |
| 2 | `advancedNetworkCapture` redacts passwords and credit cards from captured bodies | ✓ | ✓ | ✓ | ✓ |

**What is tested:** When `advancedNetworkCapture: true`, `http.request.body` and `http.response.body` are added to fetch spans (truncated to 10 KB). PII redaction replaces `password` field values with `[REDACTED]` and credit card numbers (`\d{13,16}`) with `[CARD-REDACTED]` before the body is attached to the span.

**Bugs fixed to make these pass:**
- `spans.find()` was matching `resource.load` spans (from `startResourceTimingObserver`) instead of the actual fetch span — both carry `url.full`. Fixed by filtering on `s.scope?.name === '@opentelemetry/instrumentation-fetch'`.
- Tests ran before OTel's 300 ms `OBSERVER_WAIT_TIME_MS` span-end timeout. Fixed by adding a 600 ms `waitForTimeout` before `getSpans`.

---

### `network-config.spec.js` — Network Configuration (new tests added)

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | OTLP `/v1/*` requests are not traced (`buildIgnoreUrlsMatcher`) | ✓ | ✓ | ✓ | ✓ |
| 2 | `fetch` to non-OTLP same-origin path IS traced | ✓ | ✓ | ✓ | ✓ |
| 3 | Span enrichment: every span has `page.url` and `page.url.path` from `PageContextSpanProcessor` | ✓ | ✓ | ✓ | ✓ |
| 4 | `ignoreUrls`: custom pattern suppresses span for matched URL | ✓ | ✓ | ✓ | ✓ |
| 5 | `ignoreUrls`: unmatched URL is still traced | ✓ | ✓ | ✓ | ✓ |
| 6 | `tracePropagationTargets`: same-origin (default) — `traceparent` header injected for same-origin fetch | ✓ | ✓ | ✓ | ✓ |
| 7 | `tracePropagationTargets`: empty array (default) — cross-origin fetch does NOT get `traceparent` | ✓ | ✓ | ✓ | ✓ |
| 8 | `tracePropagationTargets`: explicit cross-origin target — `traceparent` propagated to matched domain | ✓ | ✓ | ✓ | ✓ |
| 9 | `setGlobalAttributes` merges into all subsequent action spans | ✓ | ✓ | ✓ | ✓ |

**What is tested:**
- **OTLP self-exclusion:** The SDK's own `/v1/traces`, `/v1/logs`, `/v1/metrics` requests produce zero fetch spans, even after `forceFlush()`.
- **`ignoreUrls`:** User-supplied URL patterns (string or RegExp) suppress tracing for matched URLs; unmatched URLs are still traced normally.
- **`tracePropagationTargets`:** Cross-origin requests do not receive W3C `traceparent` headers by default. When an origin is explicitly listed, Playwright route interception confirms the header is injected. Same-origin always receives the header regardless of config.
- **`PageContextSpanProcessor`:** Every span carries `page.url` and `page.url.path`.
- **`setGlobalAttributes`:** Key/value pairs set after SDK init appear on all subsequent action spans.

**Bugs fixed to make these pass:**
- `buildIgnoreUrlsMatcher` was returning a function; OTel's `urlMatches(url, pattern)` calls `url.match(pattern)` — a function is coerced via `.toString()` producing an unreliable regex. Fixed to return `RegExp[]` directly.
- Same-origin `tracePropagationTargets` test was incorrectly designed — `propagateTraceHeaderCorsUrls` only restricts cross-origin. Test redesigned using `https://www.example.com` with Playwright route interception.

---

### `replay.spec.js` — Core Replay Pipeline

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | After click + forceFlush, logs contain `elastic-rrweb` scope with required attributes | ✓ | — (skip) | ✓ | ✓ |

**What is tested:** A user click produces at least one rrweb event exported as an OTel LogRecord with scope `elastic-rrweb`. Required data-contract attributes are present: `session.id`, `rum.sessionId`, `rr-web.event`, `rr-web.chunk`, `rr-web.total-chunks`, `rrweb.type`, `page.url`, `page.url.path`.

**Bugs fixed:** Playwright sets `navigator.webdriver = true`, which triggered the synthetics guard and silently disabled replay. Fixed by adding `--disable-blink-features=AutomationControlled` to all Chromium-based browser configs in `playwright.config.js`.

---

### `route-tracking.spec.js` — SPA Route Change Tracking

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `history.pushState` produces `navigation.route_change` span with correct `page.url.path` | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `startRouteTracking` wraps `history.pushState` and `history.replaceState` and listens for `popstate`/`hashchange`. Each navigation emits a zero-duration INTERNAL span named `navigation.route_change` with the new `page.url.path`.

---

### `session-id.spec.js` — Session Identity

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | `session.id` present on resource attrs of traces, metrics, replay logs and is the same UUID across all | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `initSession()` generates a UUID stored in `sessionStorage`. The same UUID appears as `session.id` on trace resource attributes, metric resource attributes, and replay log resource attributes — confirming cross-signal session correlation.

---

### `user.spec.js` — User Identity API

| # | Test | Chromium | Firefox | Mobile Chrome | Google Chrome |
|---|------|----------|---------|---------------|---------------|
| 1 | After `setUser()`, spans carry `user.id` as a global attribute | ✓ | ✓ | ✓ | ✓ |

**What is tested:** `setUser({id, email, name})` stores identity in `sessionStorage` and calls `setGlobalAttributes` so `user.id`, `user.email`, `user.name` appear on all subsequent spans.

---

## Skip Policy

| Browser | Skipped spec | Reason |
|---------|-------------|--------|
| Firefox | All `config-replay.spec.js` replay tests (7 of 10) | Firefox always sets `navigator.webdriver = true` via automation, even without any override flag. The synthetics guard in `sdk-with-replay.js` detects this and skips replay. Non-replay tests in the same file (kibanaUrl, getSessionUrl) run normally on Firefox. |
| Firefox | `replay.spec.js` | Same synthetics guard reason. |
| Firefox | `instr-long-task.spec.js` | Firefox does not implement the Long Tasks (`PerformanceLongTaskTiming`) API. |

---

## Key Fixes Made During This Test Cycle

| Area | Root Cause | Fix |
|------|------------|-----|
| `network-advanced.spec.js` — `http.request.body` undefined | `spans.find()` returned a `resource.load` span (scope `elastic.rum.resources`) instead of the fetch span — both carry `url.full`. | Filter with `s.scope?.name === '@opentelemetry/instrumentation-fetch'`. |
| `network-advanced.spec.js` — timing race | OTel `OBSERVER_WAIT_TIME_MS = 300` delays `span.end()`. Tests were flushing before spans were completed. | Added `await page.waitForTimeout(600)` before `getSpans`. |
| `network-config.spec.js` — `ignoreUrls` not working | `buildIgnoreUrlsMatcher` returned a `(url) => boolean` function. OTel's `isUrlIgnored` calls `url.match(pattern)` — functions are coerced via `.toString()` producing unreliable regex. | Rewrote to return `RegExp[]`; updated `sdk-with-replay.js` to pass the array directly. |
| `network-config.spec.js` — tracePropagation test design | `propagateTraceHeaderCorsUrls` only restricts cross-origin. Same-origin always gets `traceparent`. Test was checking same-origin. | Redesigned tests to use `https://www.example.com` with Playwright route interception. |
| `replay.spec.js` — failing on Chromium/Mobile Chrome | `navigator.webdriver = true` in Playwright triggered synthetics guard; replay was skipped. | Added `--disable-blink-features=AutomationControlled` to Chromium browser configs in `playwright.config.js`. |
| `config-replay.spec.js` — `samplingRate:0` emitting 1 log | Startup marker in `replay.js` was emitted unconditionally, before `_live` flag check. | Gated startup marker emission on `if (_live)`. |
| `config-replay.spec.js` — `packEvents` attribute `undefined` | Startup marker log had no `rrweb.packed` attribute; `forEach` across all rrweb logs failed. | Added `rrweb.packed: packEvents ? 1 : 0` to the startup marker. |
| `config-replay.spec.js` — `packEvents:false` JSON parse error | Startup marker `body` was `'replay-started'` (not valid JSON); test asserts all bodies parse. | Changed to `JSON.stringify({type: 99, timestamp: ..., data: {name: 'replay-started'}})`. |
