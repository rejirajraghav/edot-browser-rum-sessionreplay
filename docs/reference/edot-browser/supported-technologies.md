---
navigation_title: Supported technologies
description: Supported browsers and instrumentations in EDOT Browser.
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

# Supported technologies

This page lists supported browser versions, bundlers, included instrumentations, and known limitations.

---

## Browser requirements [browser-requirements]

At a minimum, the runtime environment must support:

- ES2022 (the SDK bundle targets this version)
- `fetch` API
- `Promise`
- `Performance` and `PerformanceObserver` APIs
- `crypto.randomUUID()` (used for session ID generation; available in all modern browsers and localhost — the SDK falls back to a `Math.random`-based UUID v4 in non-secure HTTP contexts)
- `sessionStorage` (used for session and user persistence)

### Supported browsers [supported-browsers]

| Browser | Minimum version |
|---|---|
| Chrome | 94+ |
| Edge | 94+ |
| Firefox | 93+ |
| Safari | 15.4+ |

> Internet Explorer is not supported.

If your application targets older browsers, you may need to downlevel the bundle with a transpiler and provide polyfills. EDOT Browser does not include built-in polyfills.

### Session replay browser support

Session replay (`startBrowserSdkWithReplay`) uses rrweb and relies on `MutationObserver`. This is supported in all browsers listed above. Firefox does not support the `PerformanceLongTaskTiming` API — long task spans are skipped on Firefox.

### Synthetics guard

Recording never starts when:
- `navigator.webdriver === true` — indicates a browser-controlled environment (Playwright, Selenium, WebDriver)
- `globalThis.syntheticsRunId` is defined — indicates Elastic Synthetics

This prevents synthetic monitoring runs from polluting session replay data.

---

## Bundlers [bundlers]

When installed as an npm package, EDOT Browser is built with your application bundler.

| Bundler | Notes |
|---|---|
| Webpack 4 | Supported. See [sample config](https://github.com/elastic/elastic-otel-rum-js/blob/main/packages/opentelemetry-browser/test/bundle/webpack4/webpack.config.mjs). |
| Webpack 5 | Supported. See [sample config](https://github.com/elastic/elastic-otel-rum-js/blob/main/packages/opentelemetry-browser/test/bundle/webpack5/webpack.config.mjs). |
| Rollup | Supported. See [sample config](https://github.com/elastic/elastic-otel-rum-js/blob/main/packages/opentelemetry-browser/test/bundle/rollup/rollup.config.js). |
| esbuild | Supported. No plugins required. |

The pre-built IIFE bundles (`elastic-otel-browser-rum.min.js`) include all dependencies (including rrweb). Use the IIFE if you do not use a bundler.

---

## TypeScript [typescript]

Usage in TypeScript requires:

- TypeScript 5.0.4 or later
- `"module": "node16"` or `"nodenext"` in `tsconfig.json` to resolve package `exports` entries such as `@opentelemetry/browser-instrumentation/experimental/web-vitals`

JSDoc types are generated from source. TypeScript declaration files (`.d.ts`) are included in the npm package under `types/`.

---

## Included instrumentations [included-instrumentations]

The following OTel JS instrumentations are bundled and enabled by default. Disable any of them via the `instrumentations` config option.

| Instrumentation | Signals | On by default | Notes |
|---|---|---|---|
| Document load | Traces + Logs | Yes | Page load, resource fetch, navigation timing spans. Also emits navigation event log records. |
| Fetch | Traces | Yes | Outgoing `fetch()` calls as `GET`/`POST` etc. spans |
| XMLHttpRequest | Traces | Yes | Outgoing `XMLHttpRequest` calls |
| User interaction | Traces | Yes | `click` spans with `target_element` and `target_xpath` |
| Long tasks | Traces | Yes | Tasks blocking the main thread > 50 ms. **Not supported in Firefox.** |
| Web exceptions | Logs | Yes | `window.onerror` and `unhandledrejection` as ERROR log records |
| Web vitals | Logs | Yes | LCP, FCP, CLS, INP, TTFB as log records with `browser.web_vital.*` attributes. **Emits logs, not metrics.** |

### Additional instrumentations (RUM-with-replay only)

These are not OTel instrumentation plugins — they are built into `startBrowserSdkWithReplay`:

| Feature | Signals | Notes |
|---|---|---|
| Session replay (rrweb) | Logs → `logs-rum.replay-default` | DOM mutations, mouse, scroll, input |
| Console capture | Logs | `console.error` and `console.warn` by default |
| SPA route tracking | Traces | `navigation.route_change` span on `pushState`/`popstate`/`hashchange` |
| Resource timing observer | Traces | Post-load `resource.load` spans via `PerformanceObserver` |
| Custom actions API | Traces | `addAction(name, attrs)` → zero-duration spans |
| Custom metrics API | Metrics | `incrementCounter`, `recordMetric`, `measure` |

---

## Version compatibility [version-compatibility]

| Component | Version |
|---|---|
| OpenTelemetry JS API | ^1.9.0 |
| OpenTelemetry JS Trace SDK | ^2.2.0 |
| OpenTelemetry JS Metrics SDK | ^2.2.0 |
| OpenTelemetry JS Logs SDK | ^0.213.0 |
| rrweb | 1.1.3 |

---

## Known limitations [known-limitations]

| Limitation | Details |
|---|---|
| No WebSocket tracing | WebSocket frames do not produce automatic spans. |
| No Canvas recording | Canvas content is not captured by default (`recordCanvas: false`). Enabling it significantly increases payload size. |
| No cross-origin iframe capture | rrweb cannot access cross-origin iframes. They appear blank in replay. |
| No Server-Sent Events (EventSource) tracing | EventSource connections do not produce spans. |
| No Beacon API tracing | `navigator.sendBeacon` calls are not instrumented. |
| Firefox: no long tasks | `PerformanceLongTaskTiming` is not supported in Firefox. Long task spans are skipped. |
| No `async/await` context propagation without transpilation | The OTel context manager cannot propagate across `await` without transpiling to Promise chains. |
| Single-page session metrics | Metrics are per-client. There is no browser-side aggregation across users. |
| Tab-close data loss | Data flushed on `pagehide` may not reach the collector if the OS kills the process immediately. |
| No offline buffering | If the OTLP endpoint is unreachable, batched telemetry is dropped after the retry limit. IndexedDB offline buffering is not implemented. |
| No GDPR consent gate | A consent gate (delay all recording until explicit user consent) is not yet built in. Implement by calling `startBrowserSdkWithReplay` only after consent is granted. |

---

## Next steps [next-steps]

- Refer to [Set up EDOT Browser](setup.md) and [Install the agent](install-agent.md) to get started.
- Refer to [Metrics, traces, and logs](telemetry.md) for what each signal emits.
- Review [Configuration](configuration.md) to customise behaviour.
- Refer to [Troubleshooting](troubleshooting.md) for EDOT Browser-specific guidance.
