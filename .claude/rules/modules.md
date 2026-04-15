# Modules to create — in this order

## `lib/session.js` (~70 lines)
Module state: `_id`, `_startedAt`, `_lastActivity`, `_channel`.

- `initSession(cfg={})` — read or generate UUID via `crypto.randomUUID()`,
  persist to `sessionStorage('elastic.rum.sid')`, attach passive listeners
  on `click keydown scroll touchstart` to track activity, open
  `BroadcastChannel('elastic-rum-session')` in try/catch and sync `_id`
  on `{type:'rotate',id}` messages. Returns session ID.
- `getSessionId()` — returns `_id`
- `checkRotation(cfg={}, onRotateFn)` — rotate if elapsed > `cfg.maxMs`
  (default 14 min) or idle > `cfg.idleMs` (default 30 min); broadcast,
  persist, call `onRotateFn(newId)`. Returns boolean.

## `lib/lifecycle.js` (~40 lines)
- `attachLifecycleHandlers(forceFlushFn, logsEndpoint)` — on
  `visibilitychange:hidden` call flush; on `pagehide` call flush then
  `navigator.sendBeacon(logsEndpoint, emptyBlob)` as keepalive.
  `// NOTE: sendBeacon has no custom header support — proxy handles auth.`
  Attaches once only.

## `lib/span-enrichment.js` (~55 lines)
- `PageContextSpanProcessor` class — `onStart(span)` sets `page.url` and
  `page.url.path` on every span, then all keys from `_globalAttrs`.
- `createPageContextProcessor()` — returns instance; call once from entry point.
- `setGlobalAttributes(attrs)` — merges into `_globalAttrs`
- `getGlobalAttributes()` — returns shallow copy

## `lib/user.js` (~50 lines)
Persists to `sessionStorage('elastic.rum.user')` across navigations.
- `initUser()` — restore from storage on startup
- `setUser({id,email,name})` — store under `user.id/email/name`, call
  `setGlobalAttributes` so keys appear on all spans
- `getUser()` / `clearUser()`

## `lib/console-capture.js` (~55 lines)
- `startConsoleCapture(cfg={})` — `cfg.levels` default `['error','warn']`.
  Wraps each level: calls original (DevTools still gets it) then emits
  OTel LogRecord via `logs.getLogger('elastic.rum.console')`.
  Severity map: error=17, warn=13, info=9, debug=5. Attaches once only.
- `stopConsoleCapture()`

## `lib/route-tracker.js` (~80 lines)
Copy `wrap`/`unwrap` helpers from `context.js` locally.
- `startRouteTracking(tracer)` — wrap `history.pushState` and
  `history.replaceState`; listen for `popstate` and `hashchange`.
  Each fires a zero-duration INTERNAL span named `navigation.route_change`
  with `page.url`, `page.url.path`, `navigation.type`.
- `getCurrentRoute()` / `stopRouteTracking()`

## `lib/replay.js` (~220 lines)
```js
import {record, pack} from 'rrweb';
```
- `startReplay(cfg)` — all config pre-resolved; no key parsing here.
  Sampling: `_live = Math.random() * 100 < cfg.samplingRate`. If not live
  and `errorSamplingRate > 0`, attach error/unhandledrejection listeners;
  on trigger flush `_buffer` and set `_live = true`.
  Mutation throttle: token bucket per node ID (capacity 100, refill 10/sec).
  Drop incremental snapshot events for exhausted nodes.
  `_emitRecord(event)`: checkRotation → throttle → serialise (JSON or pack)
  → TextEncoder → split at `maxChunkBytes` → emit one LogRecord per chunk
  via `cfg.replayLogger` (scope `elastic-rrweb`).
  On `visibilitychange:visible` call `record.takeFullSnapshot()`.
- `pauseReplay()` / `resumeReplay()` (calls `takeFullSnapshot` on resume) /
  `stopReplay()`

## `lib/actions.js` (~70 lines)
- `initActions(getSessionIdFn, getGlobalAttrsFn)` — store refs; call once.
- `addAction(name, attrs={})` — zero-duration INTERNAL span with attrs +
  `page.url` + `session.id` + globalAttrs.
- `recordException(error, attrs={})` — use active span if present, else
  new span. `recordException`, set ERROR status, add attrs.
- `addRelease(name, version)` — calls `setGlobalAttributes`.

## `lib/network-config.js` (~45 lines)
Pure helpers, no side effects.
- `buildIgnoreUrlsMatcher(ignoreUrls=[], otlpEndpoint)` — returns
  `(url)=>boolean`; ignores matches and the SDK's own endpoint.
- `buildPropagationMatcher(targets=[])` — returns value for
  `propagateTraceHeaderCorsUrls`; defaults to same-origin only.

## `lib/sdk-with-replay.js` (~180 lines)
Single entry point. Private `resolveConfig(cfg)` at the bottom handles
all key parsing. See `config.md` for accepted keys and defaults.

Init sequence:
1. `resolveConfig(cfg)` — deep-merges cfg with defaults from `config.md`
2. `initSession({maxMs: 840000, idleMs: 1800000})` + `initUser()`; merge
   `session.id`/`rum.sessionId` into `resourceAttributes`
3. Build network config via `buildIgnoreUrlsMatcher(cfg.ignoreUrls, endpoint)`
   and `buildPropagationMatcher(cfg.tracePropagationTargets)`; merge into
   fetch/XHR instrumentation configs
4. Call `startBrowserSdk({...})` — unchanged
5. Add `PageContextSpanProcessor` via `trace.getTracerProvider().addSpanProcessor`
6. Build dedicated replay `LoggerProvider` → `OTLPLogExporter` → scope `elastic-rrweb`
7. `startConsoleCapture({levels: ['error','warn']})`
8. `startRouteTracking`
9. `initActions` + `initErrorUtils` + `startResourceTimingObserver`
10. Synthetics guard: skip replay if `navigator.webdriver` or `globalThis.syntheticsRunId`
11. `startReplay({...cfg.replay, ...cfg.replay.privacy, ...cfg.replay.quality, replayLogger, getSessionId, checkRotation})`
12. `attachLifecycleHandlers(combinedFlush, endpoint+'/v1/logs')`

Returns: `{sessionId, sampled, forceFlush, setUser, getUser, addAction,
recordException, addRelease, setGlobalAttributes, getGlobalAttributes,
pauseReplay, resumeReplay, setErrorHandler, addBreadcrumb,
attachToErrorBoundary, recordMetric, incrementCounter, measure, wrapLogger,
getSessionUrl}`

## `lib/network-advanced.js` (~70 lines)
Opt-in only. Called from `sdk-with-replay.js` when `cfg.advancedNetworkCapture: true`.

- `enableAdvancedNetworkCapture()` — patches the already-registered Fetch
  and XHR instrumentations to additionally capture:
  - `http.request.body` — request body string, truncated to 10 KB
  - `http.response.body` — response body string, truncated to 10 KB
  - `http.response.header.server-timing` — raw Server-Timing header value
  - Parse Server-Timing header: extract `dur` values and set
    `server.timing.total.ms` attr so FE span links to BE duration
  - `// NOTE: captures potentially sensitive data. User must configure
    `ignoreUrls` to exclude auth/payment endpoints.`

## `lib/error-utils.js` (~80 lines)
- `initErrorUtils(getSessionIdFn)` — stores ref; call once from entry point.
- `setErrorHandler(fn)` — stores callback; called before every
  `recordException`. If `fn(error)` returns `false`, suppress the error.
  If it returns an object, merge as extra attributes.
- `addBreadcrumb(category, message, data={})` — pushes to a circular
  buffer of 50 entries (module-level array). Each entry: `{ts, category,
  message, data}`.
- `getBreadcrumbs()` — returns current buffer copy.
- `recordExceptionWithContext(error, attrs={})` — calls `setErrorHandler`
  check, attaches `breadcrumbs` as JSON string attr, calls
  `recordException` from `actions.js`.
- `attachToErrorBoundary(ErrorBoundaryClass)` — patches
  `ErrorBoundaryClass.prototype.componentDidCatch` to call
  `recordExceptionWithContext` with `{componentStack}` attr. No React
  import — duck-typing only, works with any class that has that method.
- In `replay.js` `_emitRecord`: also call `addBreadcrumb('replay',
  'rrweb event', {type: event.type})` so breadcrumbs trail replay state.

## `lib/metrics-api.js` (~75 lines)
- `initMetricsApi()` — gets OTel meter via `metrics.getMeter('elastic.rum')`.
- `recordMetric(name, value, attrs={})` — records on an UpDownCounter.
- `incrementCounter(name, attrs={})` — increments a Counter by 1.
- `measure(name, {start, end, attrs={}})` — computes duration, records on
  a Histogram named `name`. `start`/`end` accept ms timestamps or
  `PerformanceMark` instances.
- `startResourceTimingObserver()` — creates a `PerformanceObserver` for
  type `'resource'`; for each entry emits a zero-duration span named
  `resource.load` with attrs `url.full`, `http.response_content_length`,
  `resource.duration.ms`, `resource.initiator_type`. Filters out the
  SDK's own OTLP endpoint. Called from `sdk-with-replay.js` init sequence.

## `lib/console-capture.js` — add `wrapLogger`
Add to existing file:
- `wrapLogger(obj, methodName, {level='info', attrs={}} = {})` — replaces
  `obj[methodName]` with a wrapper that calls the original and also emits
  an OTel LogRecord with the appropriate severity and `attrs` merged in.
  Returns an `unwrap()` function. Allows wrapping any third-party logger.

## `lib/sdk-with-replay.js` — additions
Additional init steps (after step 9):
- `startResourceTimingObserver()` from `metrics-api.js`
- `initErrorUtils(getSessionId)`
- If `cfg.advancedNetworkCapture === true`, call `enableAdvancedNetworkCapture()`

Additional return values beyond the main init sequence:
`setErrorHandler`, `addBreadcrumb`, `attachToErrorBoundary`,
`recordMetric`, `incrementCounter`, `measure`, `wrapLogger`,
`getSessionUrl(fromMs, toMs)` — returns Kibana Discover URL if `cfg.kibanaUrl` set, else `null`

## `lib/bundle-with-replay.js` (3 lines)
```js
import {startBrowserSdkWithReplay} from './sdk-with-replay.js';
globalThis['startBrowserSdkWithReplay'] = startBrowserSdkWithReplay;
```

## Out of scope — `// TODO` stubs only
Canvas recording, offline IndexedDB buffering, export retry/backoff,
GDPR consent gate, soft navigation grouping, interaction createTracer API.
