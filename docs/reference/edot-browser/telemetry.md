---
navigation_title: Metrics, traces, and logs
description: What EDOT Browser emits for each telemetry signal and known limitations.
applies_to:
  stack: ga
  serverless:
    observability: ga
  product:
    edot_browser: preview
products:
  - id: cloud-serverless
  - id: observability
  - id: edot-sdk
---

# Metrics, traces, and logs

EDOT Browser exports all four OpenTelemetry signals — traces, metrics, logs, and session replay — to Elasticsearch using OTLP.

For complete field schemas, index names, and ES|QL query examples, refer to the [SDK Data Reference](../../../../packages/opentelemetry-browser/SDK-DATA-REFERENCE.md).

---

## Traces [traces]

**Index:** `traces-generic.otel-default`

### Context propagation [traces-context-manager]

EDOT Browser includes a `ContextManager` that patches asynchronous browser APIs to propagate OTel context across async boundaries:

- `setTimeout` / `setImmediate` (≤ 50 ms delay)
- `Promise.then`, `.catch`, `.finally`
- `XMLHttpRequest` event handlers

This ensures trace IDs and span context are preserved across asynchronous operations, enabling accurate distributed traces.

> **Note:** The `async/await` syntax cannot propagate context without the [AsyncContext](https://github.com/tc39/proposal-async-context/) proposal (not yet in browsers). If you need full async/await support, transpile to Promise-based code with Babel.

### Automatic spans [traces-automatic-spans]

The following spans are emitted automatically:

| Span name | Scope | Trigger | Key attributes |
|---|---|---|---|
| `documentLoad` | `@opentelemetry/instrumentation-document-load` | Initial HTML page load | `http.url`, `transaction.duration.us` |
| `documentFetch` | `@opentelemetry/instrumentation-document-load` | HTML document fetch | `http.url`, `http.response_content_length` |
| `resourceFetch` | `@opentelemetry/instrumentation-document-load` | Each static asset (JS, CSS, images) | `http.url`, `http.response_content_length` |
| `GET` / `POST` / `PUT` etc. | `@opentelemetry/instrumentation-fetch` | Every `fetch()` call | `url.full`, `http.request.method`, `http.response.status_code`, `server.address` |
| `GET` / `POST` / `PUT` etc. | `@opentelemetry/instrumentation-xml-http-request` | Every `XMLHttpRequest` call | same as fetch |
| `click` | `@opentelemetry/instrumentation-user-interaction` | User click events | `event_type`, `target_element`, `target_xpath`, `http.url` |
| `longtask` | `@opentelemetry/instrumentation-long-task` | Main-thread task > 50 ms | `longtask.duration`, `longtask.attribution.*` |
| `resource.load` | `elastic.rum.resources` | Post-load assets (PerformanceObserver) | `url.full`, `resource.duration.ms`, `resource.initiator_type` |

### RUM-with-replay additional spans [traces-rum-spans]

These spans are emitted by `startBrowserSdkWithReplay` only:

| Span name | Scope | Trigger | Key attributes |
|---|---|---|---|
| `navigation.route_change` | `elastic.rum` | `history.pushState`, `replaceState`, `popstate`, `hashchange` | `page.url`, `page.url.path`, `navigation.type`, `navigation.previous_url` |
| `page.view` | `elastic.rum.actions` | Every SPA route arrival | `page.name`, `page.url`, `page.url.path` |
| `exception` | `elastic.rum.actions` | `sdk.recordException()` or React error boundary | `exception.type`, `exception.message`, `exception.stacktrace`, `breadcrumbs` (JSON) |
| `<custom>` | `elastic.rum.actions` | `sdk.addAction(name, attrs)` | All attrs passed by caller + `page.url`, `session.id` |

### Distributed tracing [traces-distributed]

When a fetch/XHR URL matches `tracePropagationTargets`, EDOT Browser injects W3C `traceparent` and `tracestate` headers. The backend span and the browser span share the same `trace_id`, giving end-to-end visibility in Kibana Service Maps and Discover.

### Known limitations [traces-limitations]

- Frontend-to-backend trace linking requires the backend to also be instrumented with OTel and to read the `traceparent` header.
- WebSocket frames, EventSource, and Beacon API calls do not produce automatic spans.
- Sampling is applied in the browser. High traffic requires careful sampling configuration.

---

## Logs [logs]

**Index:** `logs-generic.otel-default`

### Web Vitals [logs-web-vitals]

**Scope:** `@opentelemetry/instrumentation-web-vitals`

Core Web Vitals are emitted as OTel log records (not metrics) once per page load.

| Vital | Attribute | Unit | Good threshold |
|---|---|---|---|
| LCP — Largest Contentful Paint | `attributes.browser.web_vital.name = "lcp"` | ms | < 2500 ms |
| FCP — First Contentful Paint | `attributes.browser.web_vital.name = "fcp"` | ms | < 1800 ms |
| CLS — Cumulative Layout Shift | `attributes.browser.web_vital.name = "cls"` | unitless | < 0.1 |
| INP — Interaction to Next Paint | `attributes.browser.web_vital.name = "inp"` | ms | < 200 ms |
| TTFB — Time to First Byte | `attributes.browser.web_vital.name = "ttfb"` | ms | < 800 ms |

Each log record has `attributes.browser.web_vital.value` (the raw numeric value) and `attributes.browser.web_vital.rating` (`"good"`, `"needs-improvement"`, or `"poor"`).

### JS Exceptions [logs-exceptions]

**Scope:** `@opentelemetry/instrumentation-web-exception`

Uncaught errors and unhandled Promise rejections are captured automatically as ERROR log records.

| Attribute | Description |
|---|---|
| `event_name` | `"exception"` |
| `attributes.exception.type` | Error constructor name (e.g. `"TypeError"`) |
| `attributes.exception.message` | Error message string |
| `attributes.exception.stacktrace` | Full stack trace |
| `severity_number` | `17` (ERROR) |

### Console capture [logs-console]

**Scope:** `elastic.rum.console` — available with `startBrowserSdkWithReplay`

`console.error` and `console.warn` calls are intercepted and emitted as OTel log records. The original `console.*` method is still called so DevTools output is unaffected.

| `console.*` | `severity_number` | `severity_text` |
|---|---|---|
| `console.debug` | `5` | `DEBUG` |
| `console.info` | `9` | `INFO` |
| `console.warn` | `13` | `WARN` |
| `console.error` | `17` | `ERROR` |

Additional attributes: `attributes.log.level`, `attributes.page.url`, `attributes.page.url.path`.

Configure captured levels via `cfg.levels` (default: `['error', 'warn']`).

### Known limitations [logs-limitations]

- Logs are buffered in the browser and sent on the export cycle. High volume can increase memory use and export payload size.
- Logs that are not flushed before the user closes the tab may be lost. EDOT Browser calls `forceFlush()` on `visibilitychange:hidden` and `pagehide` to minimise data loss, but it is not guaranteed in all cases (e.g. immediate process kill).
- Console capture does not apply to logs emitted by third-party scripts loaded before the SDK.

---

## Session Replay [session-replay]

**Index:** `logs-rum.replay-default`
**Scope:** `elastic-rrweb`
**Available with:** `startBrowserSdkWithReplay` only

Session replay uses [rrweb](https://github.com/rrweb-io/rrweb) to capture DOM mutations and user interactions as a stream of structured events. Events are serialised as OTel log records and routed to a dedicated index by the EDOT Collector.

### What is recorded

- Full DOM snapshot on session start and on tab re-focus
- Incremental DOM mutations (attribute changes, node additions/removals, text changes)
- Mouse movements, clicks, and scrolls
- Form input values (masked by default — see privacy settings)
- Viewport resizes and media queries

### What is NOT recorded by default

- Canvas content (`recordCanvas: false`)
- File inputs
- Cross-origin iframes
- Inputs matching `maskAllInputs: true` (values replaced with `***`)

### Sampling and activation

| Scenario | Behaviour |
|---|---|
| `samplingRate: 100` | Every session is recorded |
| `samplingRate: 10` | ~10% of sessions are recorded at random |
| `errorSamplingRate: 100` | If a session is NOT sampled and a JS error fires, recording activates immediately and retroactively flushes buffered pre-error events |
| `navigator.webdriver == true` | Recording never starts (synthetics guard) |

### Privacy by default

- All form inputs are masked (`maskAllInputs: true`)
- Password and credit card inputs are always masked
- Use `blockSelector` or `blockClass: 'rum-block'` to entirely exclude DOM nodes from the recording

For full schema and ES|QL queries for replay data, refer to [SDK Data Reference](../../../../packages/opentelemetry-browser/SDK-DATA-REFERENCE.md#5-session-replay).

---

## Metrics [metrics]

**Index:** `metrics-generic.otel-default`
**Scope:** `elastic.rum`

> **Important:** Web Vitals are emitted as **log records** (see above), not metrics. The `metrics-generic` index contains custom application metrics only.

### What is emitted automatically

EDOT Browser configures a `MeterProvider` and exports via OTLP to `/v1/metrics`. No automatic metrics are emitted by the SDK itself — all metrics come from the `metrics-api.js` SDK layer or your application code.

### Custom metrics via the SDK API

Available with `startBrowserSdkWithReplay`:

| API | Instrument type | Use case |
|---|---|---|
| `sdk.incrementCounter(name, attrs)` | Counter (monotonic) | Count events (page views, button clicks) |
| `sdk.recordMetric(name, value, attrs)` | UpDownCounter | Track current values (cart items, active users) |
| `sdk.measure(name, { start, end, attrs })` | Histogram | Record durations (checkout time, render time) |

Example:

```js
const sdk = startBrowserSdkWithReplay({ ... });

// Count orders
sdk.incrementCounter('orders.placed', { 'payment.method': 'card' });

// Measure checkout duration
const start = performance.now();
// ... user completes checkout ...
sdk.measure('checkout.duration', { start, end: performance.now() });
```

Metrics are stored under `metrics.<name>` in the metrics index (e.g. `metrics.orders.placed`).

### Known limitations [metrics-limitations]

- Metrics reflect a single client session. There is no browser-side aggregation across users.
- High-cardinality attributes (e.g. user IDs, dynamic URLs) on metrics should be avoided.
- The metrics export interval is controlled by the OTel SDK (default: 60 s). Metrics may be lost if the tab is closed before the next export cycle. The SDK calls `forceFlush()` on page hide to mitigate this.

---

## Lifecycle and data reliability [lifecycle]

EDOT Browser attaches handlers to `visibilitychange` (when `document.hidden` becomes `true`) and `pagehide` to flush all pending batches before the page is unloaded. A `navigator.sendBeacon` keepalive is sent to the logs endpoint as a fallback.

This means telemetry generated just before a tab close is likely (but not guaranteed) to reach the collector.

---

## Next steps [next-steps]

- Refer to [SDK Data Reference](../../../../packages/opentelemetry-browser/SDK-DATA-REFERENCE.md) for full field schemas and ES|QL queries.
- Refer to [Configuration](configuration.md) to customise replay, privacy, and network settings.
- Refer to [Supported technologies](supported-technologies.md) for browser and instrumentation support details.
- Refer to [Troubleshooting](troubleshooting.md) if telemetry does not appear.
