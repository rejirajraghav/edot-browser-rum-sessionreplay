<!--
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
-->

# EDOT Browser RUM — Configuration Reference

All parameters are passed to `startBrowserSdkWithReplay(cfg)`. Every parameter is optional — the SDK has safe defaults for each.

```js
startBrowserSdkWithReplay({
    // SDK identity
    serviceName:             'my-app',
    serviceVersion:          '1.0.0',
    otlpEndpoint:            'http://localhost:4318',
    logLevel:                'warn',
    disabled:                false,

    // Signals
    sampleRate:              1,
    resourceAttributes:      {},
    exportHeaders:           {},
    instrumentations:        {},

    // Session URL helper
    kibanaUrl:               null,

    // Session storage
    persistSession:          false,

    // Network
    ignoreUrls:              [],
    tracePropagationTargets: [],
    advancedNetworkCapture:  false,

    // Session replay
    replay: {
        samplingRate:        100,
        errorSamplingRate:   100,
        privacy: {
            maskAllInputs:    true,
            maskAllText:      false,
            maskTextSelector: undefined,
            blockSelector:    undefined,
            blockClass:       'rum-block',
            ignoreClass:      'rum-ignore',
            maskInputOptions: undefined,
            maskInputFn:      undefined,
        },
        quality: {
            inlineStylesheet: true,
            collectFonts:     false,
            slimDOM:          true,
            packEvents:       false,
            recordCanvas:     false,
        },
    },
})
```

---

## Group 1 — SDK Identity

### `serviceName`
**Default:** `'unknown_service:web'`

Sets the `service.name` resource attribute on every trace, metric, and log exported by this SDK. This is the primary grouping key in Elastic APM and Kibana.

```js
// All telemetry lands under "checkout-frontend" in Kibana
serviceName: 'checkout-frontend'
```

**Where it goes:** merged into `resourceAttributes` before `startBrowserSdk()` is called, so it appears on every signal's resource block.

---

### `serviceVersion`
**Default:** `undefined`

Sets `service.version` on the resource. Useful for correlating errors with deploys.

```js
serviceVersion: '2.4.1'
```

**Where it goes:** passed directly to the base SDK resource. If omitted, the attribute is absent (not set to empty string).

---

### `otlpEndpoint`
**Default:** `'http://localhost:4318'`

The base URL of the OTLP/HTTP collector. The SDK appends signal-specific paths automatically:

| Signal | Path appended |
|--------|--------------|
| Traces | `/v1/traces` |
| Metrics | `/v1/metrics` |
| Logs | `/v1/logs` |
| Replay logs | `/v1/logs` (separate LoggerProvider) |

```js
otlpEndpoint: 'http://my-edot-collector:4318'
```

**Critical side effect:** The origin of this endpoint is stored in `globalThis.__elasticRumOtlpOrigin` and used in two places:
1. `buildIgnoreUrlsMatcher` — adds a RegExp that suppresses tracing of all `/v1/*` requests to this endpoint so the SDK's own export calls don't generate child spans.
2. `startResourceTimingObserver` — filters out resource timing entries matching this origin so OTLP export HTTP requests don't show up as `resource.load` spans.

---

### `logLevel`
**Default:** `'warn'`

Controls OTel's internal diagnostic logger (`diag`). Accepts: `'none'`, `'error'`, `'warn'`, `'info'`, `'debug'`, `'verbose'`.

```js
logLevel: 'debug'  // use during development to see all internal SDK events
```

**What it affects:** only the SDK's own `diag.*` calls — not `console.*` output from your app, and not the OTel LogRecords sent to Elastic.

---

### `disabled`
**Default:** `false`

Master kill switch. When `true`, `startBrowserSdkWithReplay` returns immediately after `resolveConfig` — no providers are created, no network requests are made, no DOM patching occurs.

```js
disabled: process.env.NODE_ENV === 'test'
```

**How it works:**
```js
// sdk-with-replay.js
const resolved = resolveConfig(cfg);
if (resolved.disabled) {
    return;   // nothing else runs
}
```

---

## Group 2 — Signals and Export

### `sampleRate`
**Default:** `1` (100%)

Trace-level sampling rate applied by the base SDK's `TraceIdRatioBasedSampler`. Accepts `0` to `1`.

```js
sampleRate: 0.1   // record 10% of traces
```

**How it works:** The sampler checks the last 8 bytes of the trace ID. A value of `0.1` means traces whose ID hashes below 10% of the ID space are kept; the rest are dropped at the `startSpan` call — no span is created, no memory allocated, no export attempted.

This is **different from `replay.samplingRate`** (which is a percentage 0–100, and controls rrweb recording, not traces).

---

### `resourceAttributes`
**Default:** `{}`

Additional key/value attributes merged onto the OTel Resource for all signals. The SDK automatically adds `service.name`, `service.version`, `session.id`, `rum.sessionId`, `browser.user_agent`, and `url.full` on top of whatever you supply.

```js
resourceAttributes: {
    'deployment.environment': 'production',
    'app.team':               'payments',
}
```

**Merge order:** `resourceAttributes` from config → SDK-injected session/service keys. SDK keys win on conflict.

---

### `exportHeaders`
**Default:** `{}`

HTTP headers added to every OTLP export request. Use for authentication:

```js
exportHeaders: {
    'Authorization': 'ApiKey base64encodedkey==',
}
```

**What it affects:** All four exporters (traces, metrics, logs, replay logs). Each `OTLPTraceExporter`, `OTLPMetricExporter`, `OTLPLogExporter` instance receives this object at construction time.

> Note: `navigator.sendBeacon` (used on `pagehide`) does not support custom headers. The proxy layer must handle auth for beacon requests.

---

### `instrumentations`
**Default:** `{}`

Override configuration for any OTel auto-instrumentation plugin. Keys are the npm package name of the instrumentation.

```js
instrumentations: {
    '@opentelemetry/instrumentation-fetch': {
        // any FetchInstrumentation config key
        propagateTraceHeaderCorsUrls: [/.*/],
    },
}
```

**Merge behaviour:** your overrides are spread last, so they take precedence over the SDK's built-in defaults (like `ignoreUrls` and `propagateTraceHeaderCorsUrls` set by `ignoreUrls` and `tracePropagationTargets`). Use this only if you need fine-grained control not covered by the top-level config keys.

---

### `persistSession`
**Default:** `false`

When `false` (default), the session ID is stored in `sessionStorage` — it is scoped to the current tab and cleared when the tab is closed.

When `true`, the session ID is stored in a first-party cookie (`elastic.rum.sid`, `SameSite=Strict`, `max-age=1800 s`, refreshed on user activity). Sessions survive tab close and are shared across all tabs of the same origin.

> **GDPR note**: setting `persistSession: true` introduces a persistent cookie that must be declared in your cookie policy and consent banner.

---

## Group 3 — Session and User Identity

These are not config keys — they are methods on the object returned by `startBrowserSdkWithReplay`.

### Session (`session.js`)

Sessions are managed automatically with no config required. Key internals:

| Behaviour | Detail |
|-----------|--------|
| Storage | `sessionStorage` key `elastic.rum.sid` |
| ID format | `crypto.randomUUID()` — UUIDv4 |
| Rotation: max age | 14 min (840 000 ms when called from `checkRotation` during replay) |
| Rotation: idle timeout | 30 min (1 800 000 ms) |
| Activity signals | `click`, `keydown`, `scroll`, `touchstart` — passive listeners |
| Cross-tab sync | `BroadcastChannel('elastic-rum-session')` — tabs share the same session ID |

On rotation: a new UUID is generated, stored to `sessionStorage`, and broadcast to all tabs. The new `session.id` appears on all spans from that point forward.

---

### `setUser({id, email, name})`

Sets user identity attributes that attach to every subsequent span.

```js
sdk.setUser({id: 'u-42', email: 'alice@example.com', name: 'Alice'});
```

**How it works:**

```js
// user.js
export function setUser(user) {
    _user = {
        ..._user,
        ...(user.id    != null ? {'user.id':    user.id}    : {}),
        ...(user.email != null ? {'user.email': user.email} : {}),
        ...(user.name  != null ? {'user.name':  user.name}  : {}),
    };
    _applyToGlobalAttrs();                        // immediately active on all future spans
    sessionStorage.setItem(USER_KEY, JSON.stringify(_user));  // survives navigation
}
```

All three fields are partial — you can call `setUser({id: 'u-42'})` without providing email or name. Subsequent `setUser` calls merge, not replace.

**Where the values appear:** `PageContextSpanProcessor.onStart()` stamps every span with the current `_globalAttrs`, which includes `user.id`, `user.email`, `user.name` after `setUser` is called. The replay logger also inherits these via resource attributes on the dedicated `LoggerProvider`.

---

## Group 4 — Network Configuration

### `ignoreUrls`
**Default:** `[]`

An array of strings or RegExp patterns. Any `fetch` or XHR request whose URL matches any pattern will not generate a span.

```js
ignoreUrls: [
    '/health',                   // string — exact substring match
    /analytics\.google\.com/,    // RegExp — full regex match
    'bam.nr-data.net',           // string — third-party analytics
]
```

**How it works:**

```js
// network-config.js
export function buildIgnoreUrlsMatcher(ignoreUrls = [], otlpEndpoint = '') {
    const patterns = [];

    // Always auto-add the SDK's own OTLP endpoint — /v1/* paths are never traced
    if (otlpEndpoint) {
        const prefix = otlpEndpoint.replace(/\/$/, '') + '/v1/';
        patterns.push(new RegExp('^' + escapeRegExp(prefix)));
    }

    for (const pattern of ignoreUrls) {
        patterns.push(
            pattern instanceof RegExp ? pattern : new RegExp(escapeRegExp(pattern))
        );
    }
    return patterns;  // RegExp[] — OTel's isUrlIgnored calls url.match(pattern) per entry
}
```

The resulting `RegExp[]` is passed as `ignoreUrls` to both `FetchInstrumentation` and `XHRInstrumentation`. OTel's internal `isUrlIgnored` iterates the array and calls `url.match(pattern)` — which is why the array must contain RegExp or string values, never functions.

**Important:** string patterns are converted to `new RegExp(escapeRegExp(str))` — they match as substrings, not exact URLs. `/health` matches `http://api.example.com/health` and `http://api.example.com/health-check`.

---

### `tracePropagationTargets`
**Default:** `[]`

Controls which hosts receive W3C `traceparent` and `tracestate` headers on outgoing requests. This enables distributed tracing between the browser and backend services.

```js
tracePropagationTargets: [
    'api.myapp.com',         // string — matched as a regex fragment
    /^https:\/\/internal/,   // RegExp — full control
]
```

**How it works:**

```js
// network-config.js
export function buildPropagationMatcher(targets = []) {
    if (!targets || targets.length === 0) {
        // Default: same-origin only
        return new RegExp(`^${escapeRegExp(window.location.origin)}`);
    }
    return targets.map((t) =>
        t instanceof RegExp ? t : new RegExp(escapeRegExp(t))
    );
}
```

This value is passed as `propagateTraceHeaderCorsUrls` to `FetchInstrumentation` and `XHRInstrumentation`.

**Behaviour table:**

| Config | Same-origin requests | Cross-origin requests |
|--------|---------------------|----------------------|
| `[]` (default) | Always get `traceparent` | Never get `traceparent` |
| `['api.example.com']` | Always get `traceparent` | Only `api.example.com` gets `traceparent` |
| `[/.*/]` | Always get `traceparent` | All cross-origin get `traceparent` |

> `propagateTraceHeaderCorsUrls` only restricts cross-origin requests. Same-origin requests always receive trace headers regardless of this setting — this is an OTel upstream behaviour.

---

### `advancedNetworkCapture`
**Default:** `false`

Opt-in flag that enables request and response body capture on all `fetch` and XHR calls. Disabled by default because it reads raw HTTP payloads.

```js
advancedNetworkCapture: true
```

**What gets captured (per fetch span):**

| Attribute | Source | Limit |
|-----------|--------|-------|
| `http.request.body` | `init.body` (string) | 10 KB |
| `http.response.body` | `response.clone().text()` | 10 KB |
| `http.response.header.server-timing` | `Server-Timing` response header | raw string |
| `server.timing.total.ms` | parsed `dur=` value from `Server-Timing` | float (ms) |

**PII redaction** runs on both request and response bodies before the value is stored as a span attribute. The following patterns are redacted:

- Credit card numbers (13–16 digits)
- Passwords, secrets, and tokens (`password`, `passwd`, `pwd`, `secret`, `token`, `api_key`, `apikey` JSON fields)
- Email addresses
- US phone numbers
- US Social Security Numbers (SSNs)
- Bearer and Basic auth tokens in `Authorization` headers

Matched content is replaced with `[REDACTED]`.

**Call stack when enabled:**
```
user fetch()
  → otelWrapper (FetchInstrumentation)   ← requestHook fires here, sets _pendingSpan
    → ourWrapper (_patchFetch)           ← captures _pendingSpan, reads init.body
      → raw browser fetch
      ← response arrives
    ← clones response, reads body, sets span attributes
  ← span ends
← user gets response
```

> Avoid enabling this for endpoints that handle authentication or payment data. Use `ignoreUrls` to exclude those paths if `advancedNetworkCapture` is on globally.

---

## Group 5 — Replay: Sampling

### `replay.samplingRate`
**Default:** `100` (all sessions recorded)

Percentage of page-load sessions that will have rrweb recording active from the start. Evaluated once at startup with a single `Math.random()` call.

```js
replay: { samplingRate: 10 }  // record 10% of sessions
```

```js
// replay.js
_live = Math.random() * 100 < (cfg.samplingRate ?? 100);
```

When `_live = false`, rrweb still runs internally but events go into `_buffer` (ring buffer, 200 events) instead of being exported. This is intentional — see `errorSamplingRate`.

---

### `replay.errorSamplingRate`
**Default:** `100`

Percentage chance that a session which was **not** selected by `samplingRate` will retroactively start recording when an unhandled error fires.

```js
replay: {
    samplingRate:      5,    // only 5% of sessions recorded normally
    errorSamplingRate: 100,  // but ALL sessions with errors get captured
}
```

**Mechanism:**

```js
// replay.js
if (!_live && cfg.errorSamplingRate > 0) {
    window.addEventListener('error', _activateFromError);
    window.addEventListener('unhandledrejection', _activateFromError);
}

function _activateFromError() {
    if (_live) return;
    for (const evt of _buffer) { _emitRecord(evt); }  // flush pre-error history
    _buffer = [];
    _live = true;   // all future events exported normally
}
```

The pre-error `_buffer` (up to 200 events) gives you the DOM state *before* the crash — the user journey leading to the error, not just what happens after.

---

## Group 6 — Replay: Privacy

### `replay.privacy.maskAllInputs`
**Default:** `true`

When `true`, rrweb replaces all `<input>`, `<textarea>`, and `<select>` values with a fixed-length string of asterisks in the recorded DOM. The actual typed text never leaves the browser.

```js
replay: { privacy: { maskAllInputs: false } }  // show input values in replay
```

**What gets masked:** all `<input>` types including text, email, tel, number, date. Password inputs are always masked by browsers regardless of this setting.

---

### `replay.privacy.maskAllText`
**Default:** `false`

When `true`, all text content in the DOM is replaced with `*` characters of the same length in the recording. Use for maximum privacy but be aware replays become unreadable.

```js
replay: { privacy: { maskAllText: true } }
```

---

### `replay.privacy.maskTextSelector`
**Default:** `undefined`

A CSS selector. Only text nodes inside matching elements are masked. More surgical than `maskAllText`.

```js
replay: { privacy: { maskTextSelector: '.pii, [data-sensitive]' } }
```

---

### `replay.privacy.blockSelector`
**Default:** `undefined`

A CSS selector. Matching DOM elements are **completely excluded** from the recording — replaced with an empty placeholder box. No children, no text, no attributes are captured.

```js
replay: { privacy: { blockSelector: '#payment-frame, .confidential' } }
```

The difference from masking: masked elements appear in the replay as `***`, blocked elements appear as an empty grey rectangle with no content at all.

---

### `replay.privacy.blockClass`
**Default:** `'rum-block'`

A CSS class name (no dot prefix). Any element with this class is blocked from recording, equivalent to `blockSelector` but controlled via HTML rather than config.

```html
<!-- This entire element is excluded from replay -->
<div class="rum-block">
    <input type="text" value="sensitive data" />
</div>
```

---

### `replay.privacy.ignoreClass`
**Default:** `'rum-ignore'`

A CSS class name. Elements with this class are excluded from rrweb's mutation observer — their changes are not recorded at all.

```html
<!-- Changes inside this element produce no rrweb events -->
<div class="rum-ignore">
    <canvas id="animation"></canvas>
</div>
```

The difference from `blockClass`: ignored elements still appear in the initial FullSnapshot, but incremental changes to them are never captured.

---

### `replay.privacy.maskInputOptions`
**Default:** `undefined`

Fine-grained per-type masking. An object where keys are input types and values are `true`/`false`.

```js
replay: {
    privacy: {
        maskAllInputs: false,          // don't mask everything
        maskInputOptions: {
            password: true,            // but always mask passwords
            email:    true,            // and email fields
            number:   false,           // leave numbers visible
        },
    },
}
```

When `maskAllInputs: true`, this option is redundant — all inputs are masked regardless.

---

### `replay.privacy.maskInputFn`
**Default:** `undefined`

A function `(text: string, element: HTMLElement) => string` that replaces the default masking with custom logic. Called per input element.

```js
replay: {
    privacy: {
        maskInputFn: (text, el) => {
            // Keep last 4 digits of card numbers visible
            if (el.dataset.type === 'card') {
                return '*'.repeat(text.length - 4) + text.slice(-4);
            }
            return '*'.repeat(text.length);
        }
    }
}
```

---

## Group 7 — Replay: Quality

### `replay.quality.inlineStylesheet`
**Default:** `true`

When `true`, rrweb inlines the content of external stylesheets into the FullSnapshot. This ensures replays render correctly even if:
- The app is behind a VPN or firewall
- CSS files have since changed or been deleted
- The replay is viewed cross-origin

Set to `false` only if your stylesheets are public, stable, and you want to reduce snapshot size.

---

### `replay.quality.collectFonts`
**Default:** `false`

When `true`, rrweb embeds font files (as base64 data URIs) into the recording. Produces correct typography in replay regardless of font availability, but significantly increases log payload size.

```js
replay: { quality: { collectFonts: true } }  // replays show correct fonts
```

---

### `replay.quality.slimDOM`
**Default:** `true`

When `true`, rrweb strips low-value DOM nodes from the recording to reduce payload size. Removed nodes include:

- `<script>` elements
- `<meta>` elements
- HTML comments
- Certain `<head>` children that don't affect visual rendering

This is safe for almost all replay use cases. Set to `false` only if you need to inspect `<meta>` or `<script>` tags in replays.

---

### `replay.quality.packEvents`
**Default:** `false`

When `true`, the rrweb `pack()` function compresses event data before it is serialised into the LogRecord body. This reduces export payload size but requires decompression on the Elastic side.

```js
replay: { quality: { packEvents: true } }
```

**How the flag is surfaced:** every rrweb LogRecord carries `rrweb.packed: 1` (packed) or `rrweb.packed: 0` (raw JSON). The player and Elastic pipeline read this attribute to choose the correct deserialiser.

**Current status:** `pack()` is available in the bundled rrweb build (v1.1.3). When disabled (default), `body` is `JSON.stringify(event)` — fully human-readable and parseable without any decompression step.

---

### `replay.quality.recordCanvas`
**Default:** `false`

When `true`, rrweb captures `<canvas>` element content at the configured FPS (set internally to 2 FPS via `sampling: {canvas: 2}`). Produces accurate replay of canvas-heavy UIs (games, charts, signature pads) but generates very large payloads.

```js
replay: { quality: { recordCanvas: true } }
```

> Canvas recording is CPU-intensive and can impact page performance. Enable only when canvas interaction is the primary thing being debugged.

---

## Group 8 — Kibana Integration

### `kibanaUrl`
**Default:** `null`

The base URL of your Kibana instance. When set, enables the `getSessionUrl()` method on the returned SDK object.

```js
kibanaUrl: 'https://my-kibana.example.com'
```

---

### `sdk.getSessionUrl(fromMs?, toMs?)`

Returns a pre-built Kibana Discover URL for the current session. Returns `null` if `kibanaUrl` was not set.

```js
const url = sdk.getSessionUrl();
// → 'https://my-kibana.example.com/app/discover#/?query=session.id:"abc-123"'

// With time bounds (epoch ms)
const url = sdk.getSessionUrl(Date.now() - 3600_000, Date.now());
// → '...&from=1714000000000&to=1714003600000'
```

**How it is built:**
```js
// sdk-with-replay.js
getSessionUrl(fromMs, toMs) {
    if (!resolved.kibanaUrl) return null;
    const base = resolved.kibanaUrl.replace(/\/$/, '');
    const params = new URLSearchParams({
        'query': `session.id:"${getSessionId()}"`,
        ...(fromMs ? {'from': fromMs} : {}),
        ...(toMs   ? {'to':   toMs}   : {}),
    });
    return `${base}/app/discover#/?${params}`;
}
```

---

## Group 9 — Public API Methods

These are returned by `startBrowserSdkWithReplay()` and are not config parameters, but are part of the same runtime contract.

### `forceFlush()`
Flushes all in-flight telemetry immediately. Calls `forceFlush()` on the base SDK (traces, metrics, base logs) and on the dedicated replay `LoggerProvider`. Returns a `Promise<void>`.

```js
await sdk.forceFlush();
```

### `addAction(name, attrs)`
Creates a zero-duration INTERNAL span. Use for tracking user actions not covered by auto-instrumentation (button clicks, form submissions, state transitions).

```js
sdk.addAction('cart.add', {'product.id': 'SKU-123', 'cart.size': 3});
```

### `recordException(error, attrs)`
Records an error as an OTel span with an exception event. Attaches breadcrumbs and calls the error handler if registered.

### `addRelease(name, version)`
Calls `setGlobalAttributes({'release': name, 'release.version': version})` so all subsequent spans are tagged with the release.

### `setGlobalAttributes(attrs)` / `getGlobalAttributes()`
Merges attributes into `_globalAttrs`. `PageContextSpanProcessor.onStart()` stamps every new span with the current `_globalAttrs` at the moment the span starts.

### `setUser(user)` / `getUser()` / `clearUser()`
See Group 3 above.

### `setErrorHandler(fn)`
Registers a callback called before every `recordException`. If `fn(error)` returns `false`, the exception is suppressed. If it returns an object, those keys are merged as extra span attributes.

```js
sdk.setErrorHandler((err) => {
    if (err.message.includes('ResizeObserver')) return false;  // suppress noise
    return {'error.custom.severity': 'high'};
});
```

### `addBreadcrumb(category, message, data)` / `getBreadcrumbs()`
Pushes to a 50-entry circular buffer. Buffer is serialised as JSON and attached to every span created by `recordException`.

### `pauseReplay()` / `resumeReplay()`
Sets `_live = false` / `true`. `resumeReplay()` additionally calls `takeFullSnapshot()` so the player gets a fresh DOM baseline.

### `recordMetric(name, value, attrs)` / `incrementCounter(name, attrs)` / `measure(name, opts)`
See `metrics-api.js`. Creates named OTel instruments on first call, then records to them.

### `wrapLogger(obj, methodName, opts)`
Wraps `obj[methodName]` to also emit an OTel LogRecord. Returns `{unwrap()}`.

```js
const {unwrap} = sdk.wrapLogger(myLogger, 'warn', {level: 'warn', attrs: {'logger': 'myLib'}});
```

### `attachToErrorBoundary(Class)`
Patches `Class.prototype.componentDidCatch` to call `recordExceptionWithContext`. Duck-typed — works with any class that has `componentDidCatch`, no React import required.

### `shutdown()`
Stops replay, route tracking, flushes all providers, closes `BroadcastChannel`, and resets SDK state. Returns a `Promise<void>`. Use in SPA frameworks that unmount and remount the SDK.

```js
await sdk.shutdown();
```

---

## Synthetics Guard

The SDK automatically skips replay when it detects a synthetic test environment:

```js
// sdk-with-replay.js
const isSynthetic =
    navigator.webdriver === true ||
    globalThis.syntheticsRunId != null;

if (!isSynthetic) {
    startReplay({ ... });
}
```

| Signal | Meaning |
|--------|---------|
| `navigator.webdriver === true` | Browser controlled by WebDriver (Selenium, Playwright default, Cypress) |
| `globalThis.syntheticsRunId != null` | Elastic Synthetics monitor environment |

This prevents replay from recording and exporting during automated test runs and uptime monitoring, which would pollute session data and waste storage.

> In Playwright smoke tests, `--disable-blink-features=AutomationControlled` is added to Chromium-based browser configs to clear `navigator.webdriver`, allowing replay tests to run. Firefox has no equivalent flag — all replay tests are skipped on Firefox.

---

## Lifecycle Handlers

Not configurable, but part of the contract. `attachLifecycleHandlers(forceFlushFn, logsEndpoint)` runs automatically:

| Event | Action |
|-------|--------|
| `visibilitychange` (hidden) | `forceFlush()` — flushes all pending telemetry when user switches tabs |
| `pagehide` | `forceFlush()` + `navigator.sendBeacon(logsEndpoint, emptyBlob)` as keepalive |

The `sendBeacon` call uses no custom headers (browsers don't allow it). The proxy layer at `logsEndpoint` is expected to add authentication headers for beacon requests.
