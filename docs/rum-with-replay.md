# Elastic RUM Browser SDK with Session Replay

`startBrowserSdkWithReplay` is an extension of the base `startBrowserSdk` that adds session replay, user identity, SPA route tracking, console capture, error breadcrumbs, custom actions, and metrics on top of the existing OpenTelemetry browser instrumentation.

---

## Quick Start

```html
<script src="/elastic-otel-browser-rum.min.js"></script>
<script>
  const sdk = startBrowserSdkWithReplay({
    serviceName:   'my-app',
    otlpEndpoint:  'http://localhost:4321',
    replay: {
      samplingRate: 100,
    },
  });
</script>
```

---

## Configuration Reference

All keys are optional unless marked **required**.

### Base SDK

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `serviceName` | string | `'unknown_service:web'` | **Required.** Identifies your app in traces/logs/metrics. |
| `otlpEndpoint` | string | `'http://localhost:4318'` | **Required.** URL of your EDOT / OTel collector. |
| `serviceVersion` | string | `undefined` | App version — appears as `service.version` resource attr. |
| `logLevel` | string | `'warn'` | OTel diagnostic log level: `'debug'`, `'info'`, `'warn'`, `'error'`. |
| `sampleRate` | number | `1` | Trace sample rate (0–1). `1` = 100 %, `0.1` = 10 %. |
| `resourceAttributes` | object | `{}` | Extra key/value pairs merged into OTel resource attributes on every signal. |
| `exportHeaders` | object | `{}` | HTTP headers sent with every OTLP export. E.g. `{ Authorization: 'ApiKey …' }`. |
| `instrumentations` | object | `{}` | Override config for individual OTel instrumentations (fetch, XHR). |
| `disabled` | boolean | `false` | Set to `true` to skip all init (feature flag / CI guard). |

### Top-level Extras

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `kibanaUrl` | string | `null` | Kibana base URL. Enables `sdk.getSessionUrl()` on the return object. |
| `ignoreUrls` | Array\<string\|RegExp\> | `[]` | URLs that should NOT generate fetch/XHR spans. The SDK's own OTLP endpoint is always ignored automatically. |
| `tracePropagationTargets` | Array\<string\|RegExp\> | `[]` | URLs that receive W3C `traceparent` / `tracestate` headers. Defaults to same-origin only. |
| `advancedNetworkCapture` | boolean | `false` | Opt-in. Captures `http.request.body` and `http.response.body` on every fetch/XHR span. **Caution:** may capture PII. |

### `replay` Object

#### Sampling

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `replay.samplingRate` | number | `100` | Percentage of sessions to record (0–100). `0` disables replay entirely. |
| `replay.errorSamplingRate` | number | `100` | If a session was NOT sampled, and an error fires, retrospectively activate recording and flush the pre-error buffer. |

#### `replay.privacy`

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `maskAllInputs` | boolean | `true` | Replace all `<input>` values with `*` in the recording. |
| `maskAllText` | boolean | `false` | Replace all text nodes with `*`. |
| `maskTextSelector` | string | `undefined` | CSS selector — mask text in matching elements only. |
| `blockSelector` | string | `undefined` | CSS selector — block entire element from recording (appears as blank box). |
| `blockClass` | string | `'rum-block'` | Elements with this class are entirely excluded from the snapshot. |
| `ignoreClass` | string | `'rum-ignore'` | Elements with this class are not recorded (interactions still tracked). |
| `maskInputOptions` | object | `undefined` | Fine-grained masking by input type. E.g. `{ password: true, email: true }`. |
| `maskInputFn` | function | `undefined` | `(text, element) => string` — custom masking function. |

#### `replay.quality`

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `inlineStylesheet` | boolean | `true` | Inline all CSS into the snapshot. Required when the app is behind a VPN or firewall. |
| `collectFonts` | boolean | `false` | Capture `@font-face` declarations so custom fonts render in the player. |
| `slimDOM` | boolean | `true` | Strip `<script>`, `<link rel=preload>`, and HTML comments. Reduces payload by ~30 %. |
| `packEvents` | boolean | `false` | Use rrweb `pack()` compression. Reduces export payload size; requires decoder on the Elastic side. |
| `recordCanvas` | boolean | `false` | Capture `<canvas>` elements. High bandwidth — enable only if needed. |

---

## Return Object (Public API)

```js
const sdk = startBrowserSdkWithReplay({ … });
```

| Member | Signature | Description |
|--------|-----------|-------------|
| `sessionId` | `string` | Current session UUID. Stable for the session lifetime. |
| `sampled` | `boolean` | Always `true`. |
| `forceFlush()` | `() => Promise<void>` | Immediately flush all pending traces, logs, and metrics. Called automatically on page hide/unload. |
| `setUser(user)` | `({id, email, name}) => void` | Tag the session with a user identity. All subsequent spans carry `user.id`, `user.email`, `user.name`. |
| `getUser()` | `() => object` | Returns current user object from session storage. |
| `clearUser()` | `() => void` | Remove user identity for the rest of the session. |
| `addAction(name, attrs)` | `(string, object) => void` | Emit a custom zero-duration span. Use for button clicks, business events, etc. |
| `recordException(error, attrs)` | `(Error, object) => void` | Record an exception with the current breadcrumb trail attached. |
| `addRelease(name, version)` | `(string, string) => void` | Stamp all subsequent telemetry with `release.name` / `release.version`. |
| `setGlobalAttributes(attrs)` | `(object) => void` | Merge extra attributes onto every span for the rest of the session. |
| `getGlobalAttributes()` | `() => object` | Read the current global attribute map. |
| `pauseReplay()` | `() => void` | Pause rrweb recording (events are dropped). |
| `resumeReplay()` | `() => void` | Resume recording and take a fresh full snapshot. |
| `setErrorHandler(fn)` | `(fn) => void` | Register a callback invoked before every `recordException`. Return `false` to suppress. Return an object to merge extra attributes. |
| `addBreadcrumb(cat, msg, data)` | `(string, string, object) => void` | Push an entry to the 50-item breadcrumb ring buffer. |
| `getBreadcrumbs()` | `() => array` | Returns a copy of the current breadcrumb buffer. |
| `attachToErrorBoundary(Class)` | `(Class) => void` | Patches a React `ErrorBoundary` class to auto-call `recordException` from `componentDidCatch`. |
| `recordMetric(name, value, attrs)` | `(string, number, object) => void` | Record a value on an UpDownCounter. |
| `incrementCounter(name, attrs)` | `(string, object) => void` | Increment a Counter by 1. |
| `measure(name, {start, end, attrs})` | `(string, object) => void` | Record a duration on a Histogram. `start`/`end` accept epoch-ms or `PerformanceMark`. |
| `wrapLogger(obj, method, opts)` | `(object, string, object) => {unwrap}` | Wraps a third-party logger method to also emit OTel LogRecords. |
| `getSessionUrl(fromMs, toMs)` | `(number?, number?) => string\|null` | Returns Kibana Discover URL scoped to this session. Requires `kibanaUrl` config. |
| `shutdown()` | `() => Promise<void>` | Stops replay, route tracking, flushes all providers, closes `BroadcastChannel`, resets SDK state. Use in SPA frameworks that unmount/remount the SDK. |

---

## Module Architecture

```
startBrowserSdkWithReplay()          ← sdk-with-replay.js (orchestrator)
│
├── startBrowserSdk()                ← sdk.js (base — unchanged)
│   └── WebTracerProvider
│       ├── OTLPTraceExporter
│       ├── fetch / XHR / doc-load / user-interaction instrumentations
│       └── AsyncApisContextManager
│
├── session.js          UUID generation, idle/max rotation, tab sync
├── user.js             Identity persistence across navigations
├── span-enrichment.js  PageContextSpanProcessor (page.url on every span)
├── network-config.js   ignoreUrls + tracePropagationTargets matchers
├── console-capture.js  console.* → OTel LogRecords
├── route-tracker.js    history API → navigation.route_change spans
├── actions.js          addAction / recordException / addRelease
├── error-utils.js      Breadcrumbs, setErrorHandler, attachToErrorBoundary
├── metrics-api.js      recordMetric / measure / ResourceTimingObserver
├── network-advanced.js req+resp body capture (opt-in)
├── replay.js           rrweb → OTel LogRecords (scope: elastic-rrweb)
├── lifecycle.js        visibilitychange/pagehide → forceFlush + sendBeacon
└── bundle-with-replay.js  esbuild entry → globalThis.startBrowserSdkWithReplay
```

---

## Module Details

### `session.js`

**What it does:** Manages the session lifecycle from first page load until expiry.

Generates a UUID via `crypto.randomUUID()` (with a `Math.random`-based UUID v4 fallback for non-secure HTTP contexts) and persists it to `sessionStorage('elastic.rum.sid')` by default. When `persistSession: true` is set, the session ID is stored in a first-party cookie (`elastic.rum.sid`, `SameSite=Strict`, `max-age=1800 s`, refreshed on activity) so sessions survive tab close and are shared across all tabs of the same origin. Attaches passive listeners (`click`, `keydown`, `scroll`, `touchstart`) to track the last-activity time. Opens a `BroadcastChannel('elastic-rum-session')` so that if one tab rotates the session, all other tabs pick up the new ID immediately.

**Rotation rules:**
- `maxMs: 840_000` (14 min) — rotate if the session has been open longer than this
- `idleMs: 1_800_000` (30 min) — rotate if no user interaction within this window

**Exports:** `initSession(cfg)`, `getSessionId()`, `checkRotation(cfg, onRotateFn)`

**Connected to:** `sdk-with-replay.js` calls `initSession` first, merges the returned UUID into all resource attributes, and passes `getSessionId` + `checkRotation` to `replay.js` and `actions.js`.

---

### `user.js`

**What it does:** Stores user identity (`id`, `email`, `name`) in `sessionStorage('elastic.rum.user')` and propagates it onto every span via `setGlobalAttributes`.

When `setUser({id, email, name})` is called, the values are written under `user.id`, `user.email`, `user.name` keys. Because these flow through `setGlobalAttributes`, the `PageContextSpanProcessor` picks them up and stamps them on every span from that point forward. Identity is restored automatically on page reload via `initUser()`.

**Exports:** `initUser()`, `setUser(user)`, `getUser()`, `clearUser()`

**Connected to:** `span-enrichment.js` (`setGlobalAttributes`), `sdk-with-replay.js` (calls `initUser` at startup, re-exports `setUser/getUser/clearUser`).

---

### `span-enrichment.js`

**What it does:** Implements `PageContextSpanProcessor` — an OTel `SpanProcessor` that runs `onStart` for every span and stamps it with the current page URL and all global attributes.

This ensures that even spans created by auto-instrumentations (fetch, XHR, document-load) carry `page.url`, `page.url.path`, `user.id`, `session.id`, and any custom attributes set via `setGlobalAttributes`.

**Exports:** `createPageContextProcessor()`, `setGlobalAttributes(attrs)`, `getGlobalAttributes()`

**Connected to:** Registered on the `TracerProvider` in `sdk-with-replay.js` via `tp.addSpanProcessor(createPageContextProcessor())`. `user.js`, `route-tracker.js`, and `actions.js` all call `setGlobalAttributes`.

---

### `console-capture.js`

**What it does:** Wraps `console.error`, `warn`, `info`, and `debug`. Each call still reaches the browser DevTools console, but also emits an OTel LogRecord via the shared `LoggerProvider` with scope `elastic.rum.console`.

Severity mapping: `error → 17`, `warn → 13`, `info → 9`, `debug → 5`.

Also exposes `wrapLogger(obj, methodName, opts)` for wrapping any third-party logger (e.g. Winston, Pino browser builds) with the same behaviour.

**Exports:** `startConsoleCapture(cfg)`, `stopConsoleCapture()`, `wrapLogger(obj, method, opts)`

**Connected to:** Called from `sdk-with-replay.js` step 6. Uses `logs.getLogger('elastic.rum.console')` from the OTel API — the LoggerProvider registered by the base SDK delivers the records.

---

### `route-tracker.js`

**What it does:** Patches `history.pushState` and `history.replaceState`, and listens for `popstate` and `hashchange`. Each navigation fires a zero-duration INTERNAL span named `navigation.route_change` with attributes:
- `page.url` — full href after navigation
- `page.url.path` — pathname after navigation
- `navigation.type` — `'pushState'`, `'replaceState'`, `'popstate'`, or `'hashchange'`

**Exports:** `startRouteTracking(tracer)`, `getCurrentRoute()`, `stopRouteTracking()`

**Connected to:** Called from `sdk-with-replay.js` with the `elastic.rum` tracer. Spans are visible in Elastic APM as `navigation.route_change` transaction-like entries and in the session player sidebar as page navigations.

---

### `replay.js`

**What it does:** The session recording engine. Wraps rrweb's `record()` and converts every rrweb event into an OTel LogRecord delivered via a dedicated `LoggerProvider` with scope `elastic-rrweb`.

**Sampling:**
1. At startup, rolls `Math.random() * 100 < samplingRate`. If `_live = false`, events are buffered (up to 200) instead of emitted.
2. If `errorSamplingRate > 0` and a session was not sampled, window `error`/`unhandledrejection` listeners call `_activateFromError()`: flushes the pre-error buffer and sets `_live = true`.

**Mutation throttle:** A token-bucket per DOM node ID (capacity 100, refill 10/sec) prevents high-frequency `IncrementalSnapshot` (type 3) events from flooding the exporter.

**Emit path:** `_onEvent` → (throttle check) → `_emitRecord` → `replayLogger.emit({ body: JSON.stringify(event), attributes: { rum.sessionId, rr-web.event, rrweb.type, … } })`

**Why a separate LoggerProvider?** The base SDK's `detectResource()` adds `browser.brands` as an array-valued attribute. In `@opentelemetry/sdk-logs` v0.213.0, array-valued resource attributes cause silent serialization failures on large log bodies (rrweb FullSnapshot can be 200 KB–1 MB). The replay provider uses `resourceFromAttributes()` with a minimal flat attribute set to avoid this.

**rrweb version:** `1.1.3` (stable). `replay.privacy.maskAllText` is mapped internally to `maskTextSelector: '*'` for rrweb v1 compatibility — behaviour is identical.

**Exports:** `startReplay(cfg)`, `pauseReplay()`, `resumeReplay()`, `stopReplay()`

**Connected to:** `sdk-with-replay.js` passes in `replayLogger`, `getSessionId`, `checkRotation`, and the resolved `privacy`/`quality` config. `error-utils.js` `addBreadcrumb` is called on every rrweb event to maintain a replay breadcrumb trail.

---

### `actions.js`

**What it does:** Provides the user-facing action API built on the OTel tracer.

- `addAction(name, attrs)` — creates a zero-duration INTERNAL span with `page.url`, `session.id`, and any global attributes merged in. Use for business events (button clicks, form submissions, checkout steps).
- `recordException(error, attrs)` — records an `exception` event on either the active span or a new span, sets ERROR status, and adds all passed attributes.
- `addRelease(name, version)` — calls `setGlobalAttributes({ release.name, release.version })` so all subsequent telemetry carries the release tag.

**Exports:** `initActions(getSessionIdFn, getGlobalAttrsFn)`, `addAction`, `recordException`, `addRelease`

**Connected to:** `sdk-with-replay.js` calls `initActions(getSessionId, getGlobalAttributes)` at startup. `error-utils.js` calls `recordException` internally via `recordExceptionWithContext`.

---

### `error-utils.js`

**What it does:** Enriches exception recording with context that raw OTel spans don't carry.

- **Breadcrumb ring buffer** — 50-entry circular buffer. Every rrweb event, navigation, and console message pushes an entry. When an exception is recorded, the buffer is serialised as a JSON string attribute on the exception span.
- **`setErrorHandler(fn)`** — register a filter/transformer. If `fn(error)` returns `false`, the exception is suppressed entirely. If it returns an object, that object is merged as extra attributes.
- **`attachToErrorBoundary(Class)`** — duck-types any React ErrorBoundary class (anything with `componentDidCatch`) and patches it to call `recordExceptionWithContext` automatically.

**Exports:** `initErrorUtils(getSessionIdFn)`, `setErrorHandler`, `addBreadcrumb`, `getBreadcrumbs`, `recordExceptionWithContext`, `attachToErrorBoundary`

**Connected to:** `replay.js` calls `addBreadcrumb('replay', 'rrweb event', {type})` on every event. `sdk-with-replay.js` calls `initErrorUtils(getSessionId)` and re-exports all methods.

---

### `metrics-api.js`

**What it does:** Thin wrappers around OTel metrics API plus a `PerformanceObserver` for automatic resource timing.

- `recordMetric(name, value, attrs)` — records on an UpDownCounter (good for gauges: memory usage, queue depth).
- `incrementCounter(name, attrs)` — increments a monotonic Counter by 1 (good for event counts).
- `measure(name, {start, end, attrs})` — records on a Histogram. Accepts epoch-ms timestamps or `PerformanceMark` instances.
- `startResourceTimingObserver()` — uses `PerformanceObserver` to listen for `resource` entries and emit a zero-duration `resource.load` span for each, with `url.full`, `http.response_content_length`, `resource.duration.ms`, and `resource.initiator_type`. Filters out the SDK's own OTLP endpoint.

**Exports:** `initMetricsApi()`, `recordMetric`, `incrementCounter`, `measure`, `startResourceTimingObserver`

**Connected to:** `sdk-with-replay.js` calls `initMetricsApi()` and `startResourceTimingObserver()`. Metrics flow through the `MeterProvider` and `OTLPMetricExporter` registered by the base SDK.

---

### `network-config.js`

**What it does:** Pure helper functions with no side effects.

- `buildIgnoreUrlsMatcher(ignoreUrls, otlpEndpoint)` — returns a `(url) => boolean` function. Any URL matching an entry in `ignoreUrls` (string substring or RegExp) returns `true`. The SDK's own OTLP endpoint is always added automatically so telemetry exports never generate self-referential spans.
- `buildPropagationMatcher(targets)` — returns the value for `propagateTraceHeaderCorsUrls`. If `targets` is empty, defaults to same-origin only.

**Exports:** `buildIgnoreUrlsMatcher`, `buildPropagationMatcher`

**Connected to:** Called in `sdk-with-replay.js` before `startBrowserSdk()`. The matchers are merged into the fetch and XHR instrumentation configs.

---

### `network-advanced.js`

**What it does:** Opt-in capture of HTTP request and response bodies. Activated only when `advancedNetworkCapture: true`.

Patches the already-registered fetch and XHR instrumentations to additionally read:
- `http.request.body` — request body string, truncated to 10 KB
- `http.response.body` — response body string, truncated to 10 KB
- `http.response.header.server-timing` — raw Server-Timing header
- Parses `Server-Timing` to extract `dur` values and sets `server.timing.total.ms`

PII redaction runs on both bodies before the value is stored as a span attribute. The following patterns are redacted: credit card numbers, passwords/secrets/tokens, email addresses, US phone numbers, US SSNs, and Bearer/Basic auth tokens. Matched content is replaced with `[REDACTED]`.

**Exports:** `enableAdvancedNetworkCapture()`

**Connected to:** Conditionally called from `sdk-with-replay.js` step 9. Should be combined with `ignoreUrls` to exclude auth and payment endpoints.

---

### `lifecycle.js`

**What it does:** Ensures telemetry is not lost when the user closes or backgrounds the tab.

On `visibilitychange` (when `document.hidden === true`): calls the combined `forceFlush()`.
On `pagehide`: calls `forceFlush()` and then `navigator.sendBeacon(logsEndpoint, emptyBlob)` as a keepalive signal.

Attaches once only (guarded by a boolean).

> **Note:** `sendBeacon` does not support custom headers. The proxy / collector must accept unauthenticated beacon pings, or auth is handled at the network layer.

**Exports:** `attachLifecycleHandlers(forceFlushFn, logsEndpoint)`

**Connected to:** Called last in `sdk-with-replay.js` with the combined flush function that drains both the base SDK and the replay `LoggerProvider`.

---

### `sdk-with-replay.js`

**What it does:** The orchestrator. Resolves config, wires all modules together in the correct order, and returns the unified public API.

**Init sequence (in order):**

1. `resolveConfig(cfg)` — deep-merges user config with all defaults
2. `initSession()` + `initUser()` — establish session UUID and restore user identity
3. Merge `session.id` + `rum.sessionId` + `service.name` + `browser.user_agent` + `url.full` into `resourceAttributes`
4. Build `ignoreUrlsMatcher` + `propagationMatcher` via `network-config.js`; merge into fetch/XHR instrumentation configs
5. `startBrowserSdk(resolved)` — starts the base OTel SDK (traces, metrics, logs)
6. `trace.getTracerProvider().addSpanProcessor(createPageContextProcessor())` — every span gets page URL + global attrs
7. Build dedicated replay `LoggerProvider` using `resourceFromAttributes` (minimal, no array attrs) → `OTLPLogExporter` → scope `elastic-rrweb`
8. `startConsoleCapture({ levels: ['error','warn','info','debug'] })`
9. `startRouteTracking(tracer)`
10. `initActions(getSessionId, getGlobalAttributes)` + `initErrorUtils(getSessionId)` + `initMetricsApi()` + `startResourceTimingObserver()`
11. If `advancedNetworkCapture: true` → `enableAdvancedNetworkCapture()`
12. Synthetics guard — skip replay if `navigator.webdriver` or `globalThis.syntheticsRunId`
13. `startReplay({ …privacy, …quality, replayLogger, getSessionId, checkRotation })`
14. Build combined `forceFlush` (base SDK + replay LoggerProvider)
15. `attachLifecycleHandlers(forceFlush, logsEndpoint)`
16. Build `shutdown()` — calls `stopReplay()`, `stopRouteTracking()`, `forceFlush()`, closes `BroadcastChannel`, resets module state
17. Return unified public API object

---

## Data Flow Diagram

```
Browser events
│
├─ DOM mutations / clicks / scroll ──► rrweb record()
│                                          │
│                                     replay.js _onEvent
│                                          │ (sampling + throttle)
│                                     _emitRecord()
│                                          │
│                              replayLogger.emit()  ←─ scope: elastic-rrweb
│                                          │
│                              BatchLogRecordProcessor
│                                          │
│                              OTLPLogExporter → POST /v1/logs
│                                          │
│                                    EDOT Collector
│                                    routing/logs connector
│                                          ├─► logs/replay → logs-rum.replay-default (ES)
│                                          └─► logs/app   → logs-generic.otel-default (ES)
│
├─ fetch / XHR ──────────────────────► OTel fetch/XHR instrumentation
│                                          │
│                              PageContextSpanProcessor (page.url + user.* + global attrs)
│                                          │
│                              BatchSpanProcessor
│                                          │
│                              OTLPTraceExporter → POST /v1/traces
│                                          │
│                                    EDOT Collector → traces-generic.otel-default (ES)
│
├─ console.error / warn ─────────────► console-capture.js
│                                          │
│                              logs.getLogger('elastic.rum.console').emit()
│                                          │
│                              OTLPLogExporter → POST /v1/logs → logs-generic.otel-default
│
├─ Web Vitals / Resource Timing ─────► metrics-api.js / OTel web-vitals instrumentation
│                                          │
│                              OTLPMetricExporter → POST /v1/metrics
│                                          │
│                                    EDOT Collector → metrics-otel-default (ES)
│
└─ page hide / tab close ────────────► lifecycle.js forceFlush() + sendBeacon()
```

---

## Elasticsearch Index Mapping

| Index | Contents | Key fields |
|-------|----------|------------|
| `logs-rum.replay-default` | rrweb session replay events | `attributes.rum.sessionId`, `attributes.rrweb.type`, `attributes.rr-web.event`, `body` |
| `logs-generic.otel-default` | Console logs, errors, app logs | `scope.name`, `attributes.severity_number`, `body` |
| `traces-generic.otel-default` | Spans (fetch, XHR, route_change, custom) | `attributes.user.*`, `attributes.page.url`, `resource.attributes.rum.sessionId` |
| `metrics-otel-default` | Web Vitals, resource timings, custom metrics | `name`, `data_stream.dataset` |

---

## Collector Routing (EDOT Gateway)

```yaml
routing/logs:
  default_pipelines: [logs/app]
  table:
    - context: log
      # Route on scope name — most reliable signal for replay events
      statement: route() where instrumentation_scope.name == "elastic-rrweb"
      pipelines: [logs/replay]
```

All replay logs use scope `elastic-rrweb`. All other logs (console, errors) use scope `elastic.rum.console` and flow to `logs/app`.
