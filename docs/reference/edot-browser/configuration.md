---
navigation_title: Configuration
description: Configure the Elastic Distribution of OpenTelemetry Browser (EDOT Browser).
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

# Configure EDOT Browser

This page explains how to configure EDOT Browser. Two entry points are available:

| Entry point | Purpose |
|---|---|
| `startBrowserSdk(cfg)` | Base SDK — traces, metrics, and logs via standard OTel instrumentations |
| `startBrowserSdkWithReplay(cfg)` | Full RUM SDK — adds session replay, console capture, SPA routing, user identity, custom actions, and web vitals on top of the base SDK |

EDOT Browser does not read `OTEL_*` environment variables. Configuration is passed explicitly at initialization.

## Configuration model [configuration-model]

EDOT Browser runs in users' browsers. Configuration values are visible in browser source code and runtime, so **do not embed API keys or secrets in browser configuration**. Use a reverse proxy to inject authorization headers server-side.

## Minimal required configuration [minimal-required-configuration]

```js
// Base SDK
import { startBrowserSdk } from '@elastic/opentelemetry-browser';

startBrowserSdk({
  serviceName: 'my-web-app',
  otlpEndpoint: 'https://telemetry.example.com',
});
```

```js
// Full RUM with session replay
import { startBrowserSdkWithReplay } from '@elastic/opentelemetry-browser';

const sdk = startBrowserSdkWithReplay({
  serviceName: 'my-web-app',
  otlpEndpoint: 'https://telemetry.example.com',
  replay: { samplingRate: 100 },
});
```

## Base SDK options [base-sdk-options]

These options are accepted by both `startBrowserSdk` and `startBrowserSdkWithReplay`.

| Option | Type | Default | Description |
|---|---|---|---|
| `serviceName` | `string` | `"unknown_service:web"` | Logical name of the frontend service. Shown in Kibana service maps. |
| `serviceVersion` | `string` | `undefined` | Application version string. Attached to all telemetry as `service.version`. |
| `otlpEndpoint` | `string` | `"http://localhost:4318"` | Base URL of the OTLP export endpoint (reverse proxy). **Do not** include `/v1/traces` or similar paths. |
| `logLevel` | `string` | `"info"` | OTel diagnostic log level: `error`, `warn`, `info`, `debug`, `verbose`. |
| `sampleRate` | `number` | `1` | Trace sampling ratio 0–1. `1` = 100%, `0.1` = 10%. |
| `resourceAttributes` | `Record<string, any>` | `{}` | Extra OTel resource attributes attached to all signals (e.g. `{ 'deployment.environment.name': 'production' }`). |
| `exportHeaders` | `Record<string, string>` | `{}` | HTTP headers sent with every export request. The reverse proxy typically injects `Authorization`; avoid embedding API keys here. |
| `disabled` | `boolean` | `false` | If `true`, the SDK does not initialise at all. |
| `instrumentations` | `Record<string, Object>` | `{}` | Per-instrumentation config. Set `{ enabled: false }` to disable a specific instrumentation. |

## RUM-with-replay additional options [rum-with-replay-options]

These options are specific to `startBrowserSdkWithReplay`.

### Top-level keys

| Option | Type | Default | Description |
|---|---|---|---|
| `kibanaUrl` | `string` | `null` | Base URL of your Kibana instance. Enables `sdk.getSessionUrl()` to return a Kibana Discover deep-link for the current session. |
| `persistSession` | `boolean` | `false` | When `false` (default), session ID is stored in `sessionStorage` (tab-scoped). When `true`, stored in a first-party cookie (`elastic.rum.sid`, `SameSite=Strict`, `max-age=1800 s`, refreshed on activity) so sessions survive tab close. **GDPR note**: requires cookie consent declaration when enabled. |
| `ignoreUrls` | `(string \| RegExp)[]` | `[]` | URLs matching these patterns produce no fetch/XHR spans. The SDK's own OTLP endpoint is always ignored automatically. |
| `tracePropagationTargets` | `(string \| RegExp)[]` | `[]` | URLs matching these patterns receive W3C `traceparent`/`tracestate` headers. Defaults to same-origin only when empty. |
| `advancedNetworkCapture` | `boolean` | `false` | If `true`, attaches `http.request.body` and `http.response.body` (truncated to 10 KB) as span attributes. Automatically redacts credit-card numbers, passwords, email addresses, phone numbers, SSNs, and Bearer/Basic auth tokens. **Opt-in** — captures potentially sensitive data. |

### `replay` object

All keys are optional. Sensible defaults are applied.

```js
replay: {
  samplingRate:      100,   // % of sessions to record
  errorSamplingRate: 100,   // % to activate retrospectively on first error

  privacy: {
    maskAllInputs:    true,           // mask all form inputs
    maskAllText:      false,          // mask all visible text
    maskTextSelector: undefined,      // CSS selector — matched elements are masked
    blockSelector:    undefined,      // CSS selector — matched elements are entirely dropped
    blockClass:       'rum-block',    // class name — elements are dropped
    ignoreClass:      'rum-ignore',   // class name — elements are not recorded
    maskInputOptions: undefined,      // { password: true, email: true, ... }
    maskInputFn:      undefined,      // (text, element) => string — custom masking function
  },

  quality: {
    inlineStylesheet: true,   // inline CSS so replays render behind VPN/firewall
    collectFonts:     false,  // inline web fonts
    slimDOM:          true,   // strip script/link/meta nodes for smaller payloads
    packEvents:       false,  // msgpack-encode events (smaller payload, requires decoder)
    recordCanvas:     false,  // capture <canvas> content (high payload cost)
  },
}
```

#### Sampling behaviour

- **`samplingRate`** — evaluated once at startup: `_live = Math.random() * 100 < samplingRate`. A session is either fully recorded or not at all.
- **`errorSamplingRate`** — if `_live = false` and a JS error fires, replay is activated immediately and buffered pre-error events are flushed retrospectively. Set to `0` to disable this behaviour.
- **Synthetics guard** — replay never starts when `navigator.webdriver` or `globalThis.syntheticsRunId` is detected.

### Privacy defaults

By default, all form inputs are masked (`maskAllInputs: true`). No text is masked unless `maskAllText: true` or `maskTextSelector` is set. Sensitive input types (password, credit card) are always masked regardless of settings.

## `instrumentations` details [instrumentations-details]

| Instrumentation | Config key | On by default |
|---|---|---|
| Document load | `@opentelemetry/instrumentation-document-load` | Yes |
| Fetch | `@opentelemetry/instrumentation-fetch` | Yes |
| XMLHttpRequest | `@opentelemetry/instrumentation-xml-http-request` | Yes |
| User interaction | `@opentelemetry/instrumentation-user-interaction` | Yes |
| Long tasks | `@opentelemetry/instrumentation-long-task` | Yes |
| Web exceptions | `@opentelemetry/instrumentation-web-exception` | Yes |
| Web vitals | `@opentelemetry/instrumentation-web-vitals` | Yes |

Disable an instrumentation:

```js
startBrowserSdkWithReplay({
  serviceName: 'my-app',
  otlpEndpoint: 'https://telemetry.example.com',
  instrumentations: {
    '@opentelemetry/instrumentation-long-task': { enabled: false },
  },
});
```

## Public API returned by `startBrowserSdkWithReplay` [public-api]

`startBrowserSdkWithReplay` returns an SDK object with the following methods:

| Method | Description |
|---|---|
| `sdk.setUser({ id, email, name })` | Tag all subsequent telemetry with user identity (`user.id`, `user.email`, `user.name` resource attributes). Persisted across SPA navigations in `sessionStorage`. |
| `sdk.getUser()` | Returns the currently set user object, or `null`. |
| `sdk.addAction(name, attrs)` | Emit a zero-duration span (custom event) with the given name and attributes. Use for business events like `cart.add_item`. |
| `sdk.recordException(error, attrs)` | Record a JS error as a span with `exception.*` attributes and the current breadcrumb trail. |
| `sdk.addBreadcrumb(category, message, data)` | Push an entry to the circular breadcrumb buffer (50 entries). Breadcrumbs are attached to the next `recordException` call. |
| `sdk.setErrorHandler(fn)` | Register a callback invoked before every `recordException`. Return `false` to suppress the error; return an object to merge extra attributes. |
| `sdk.attachToErrorBoundary(Class)` | Patch a React error boundary class to automatically call `recordException` from `componentDidCatch`. |
| `sdk.pauseReplay()` | Pause rrweb recording without stopping the SDK. |
| `sdk.resumeReplay()` | Resume recording and take a full DOM snapshot. |
| `sdk.addRelease(name, version)` | Set `release.name` and `release.version` as global span attributes. |
| `sdk.setGlobalAttributes(attrs)` | Merge additional attributes onto every subsequent span. |
| `sdk.getGlobalAttributes()` | Returns shallow copy of current global attributes. |
| `sdk.recordMetric(name, value, attrs)` | Record a value on an UpDownCounter metric. |
| `sdk.incrementCounter(name, attrs)` | Increment a Counter metric by 1. |
| `sdk.measure(name, { start, end, attrs })` | Record a duration on a Histogram. `start`/`end` accept ms timestamps or `PerformanceMark` instances. |
| `sdk.wrapLogger(obj, method, opts)` | Wrap a third-party logger method to also emit OTel log records. Returns `{ unwrap() }`. |
| `sdk.getSessionUrl(fromMs, toMs)` | Returns a Kibana Discover URL scoped to this session (requires `kibanaUrl` config). |
| `sdk.forceFlush()` | Force immediate flush of all pending trace, log, and metric batches. |
| `sdk.shutdown()` | `Promise<void>` — Stops replay, route tracking, flushes all providers, closes `BroadcastChannel`, resets SDK state. Use in SPA frameworks that unmount/remount the SDK. |

## Export endpoint configuration [export-endpoint-configuration]

Set `otlpEndpoint` to the base URL of your reverse proxy. The SDK appends `/v1/traces`, `/v1/metrics`, and `/v1/logs` automatically.

Do not point the endpoint directly at Elasticsearch or the Elastic Cloud managed OTLP endpoint — authentication headers cannot be injected securely from the browser.

Refer to [Proxy and CORS configuration](proxy-cors.md) for setup details.

## Logging and diagnostics [logging-and-diagnostics]

```js
startBrowserSdkWithReplay({
  serviceName: 'my-web-app',
  otlpEndpoint: 'https://telemetry.example.com',
  logLevel: 'debug',
  replay: { samplingRate: 100 },
});
```

Diagnostic logs appear in the browser console. They do not produce OTel log records.

## Next steps [next-steps]

- Refer to [Install the agent](install-agent.md) and [Proxy and CORS](proxy-cors.md) for installation and proxy setup.
- Refer to [Metrics, traces, and logs](telemetry.md) for what each signal emits.
- Refer to [Troubleshooting](troubleshooting.md) for common issues.
