---
navigation_title: Troubleshooting
description: Troubleshoot EDOT Browser telemetry export and common issues.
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

# Troubleshooting EDOT Browser

---

## General telemetry not appearing [no-telemetry]

**Check the OTLP endpoint**
- `otlpEndpoint` must point to your reverse proxy, not directly to Elasticsearch.
- Do not include signal paths (`/v1/traces`). The SDK appends them automatically.
- Test with `curl`: `curl -v -X POST https://your-proxy/v1/traces -H "Content-Type: application/json" -d '{}'` — you should get a 200 or 400, not a connection error.

**Check CORS**
- Open the browser DevTools Network tab and look for failed preflight (`OPTIONS`) requests.
- Your proxy must respond with `Access-Control-Allow-Origin`, `Access-Control-Allow-Headers: content-type,traceparent,tracestate`, and `Access-Control-Allow-Methods: POST`.

**Enable debug logging**

```js
startBrowserSdkWithReplay({
  serviceName: 'my-app',
  otlpEndpoint: 'https://telemetry.example.com',
  logLevel: 'debug',
});
```

OTel diagnostic messages appear in the browser console and show export attempts, errors, and dropped spans.

**Check Content Security Policy**
- If your app uses a CSP, ensure the proxy domain is in `connect-src`.

**Check the EDOT Collector logs**
- Run `docker logs demo-otel-collector-1 2>&1 | grep -i error` (or equivalent).
- Common causes: wrong `ES_HOST`, wrong `ES_API_KEY`, TLS certificate issues.

---

## Session replay not recording [replay-not-recording]

**Sampling rate is 0 or too low**
- Verify `replay.samplingRate` is > 0. Default is `100`.
- Check the browser console for: `RUM replay: not sampled (rate=X)`.
- The `errorSamplingRate` only activates replay when an error fires, not on every page load.

**Synthetics guard activated**
- Recording is suppressed when `navigator.webdriver === true` or `globalThis.syntheticsRunId` is set.
- This is intentional — do not record synthetic monitoring runs.

**rrweb not bundled**
- If using the package version (`import`), ensure the build was done with `npm run build:rum` or `build:rum:min`. The IIFE bundle includes rrweb; the package build does not polyfill it separately.

**No replay events in Elasticsearch**
- Query `logs-rum.replay-default` directly: `GET logs-rum.replay-default/_count`. If it returns 0, the issue is in the pipeline or routing, not the SDK.
- Check the EDOT Collector routing rule — replay events must be routed by `instrumentation_scope.name == "elastic-rrweb"`.

**Replay appears blank or broken in the Player**
- The page origin must be accessible from the Player's browser. If your app is behind a VPN, enable `inlineStylesheet: true` and `collectFonts: true`.
- Cross-origin iframes cannot be captured — they appear blank by design.

---

## Web vitals missing [web-vitals-missing]

Web vitals are emitted as **log records** in `logs-generic.otel-default`, not as metrics in `metrics-generic`. Querying the wrong index returns no results.

Correct ES|QL:

```esql
FROM logs-generic.otel-default
| WHERE `scope.name` == "@opentelemetry/instrumentation-web-vitals"
| STATS count = COUNT(*) BY `attributes.browser.web_vital.name`
```

LCP is only emitted after the page has "stabilised" (user interaction or page hide). In short-lived test sessions, LCP may not be emitted before the tab is closed. INP requires at least one user interaction.

---

## Console logs not captured [console-not-captured]

Console capture is only available with `startBrowserSdkWithReplay`. It is not part of the base `startBrowserSdk`.

- Default levels captured: `error`, `warn`. To capture `info` and `debug`, configure the SDK (not yet a public config key — submit an issue).
- Console logs emitted **before** the SDK initialises are not captured.
- Third-party scripts that call `console.*` before the SDK patches the methods are not captured.

---

## Custom actions / `addAction` not appearing [actions-missing]

- Custom action spans land in `traces-generic.otel-default` with `scope.name = "elastic.rum.actions"`.
- Spans are zero-duration and have `kind = "Internal"`. They may be filtered out by views that show only root spans or long-duration spans.
- Check: `FROM traces-generic.otel-default | WHERE scope.name == "elastic.rum.actions"`.

---

## User identity not attached [user-identity-missing]

- `setUser()` must be called **after** `startBrowserSdkWithReplay`. Calls before init are silently dropped.
- User identity is stored in `sessionStorage`. Spans created before `setUser()` is called will not carry `user.*` resource attributes.
- Verify: `sdk.getUser()` — if it returns `null`, the call did not persist.

---

## Distributed traces not linking frontend and backend [distributed-tracing-broken]

- Add the backend origin to `tracePropagationTargets`:
  ```js
  tracePropagationTargets: ['https://api.example.com', /localhost:\d+/]
  ```
- Without a matching entry, `traceparent` headers are not injected and the backend span starts a new trace.
- Check the outgoing request in DevTools — confirm `traceparent` is present in request headers.
- The backend service must read `traceparent` and propagate the trace context. Verify with your backend SDK's documentation.

---

## Spans appear with wrong service name [wrong-service-name]

- `serviceName` is set once at SDK init and cannot be changed at runtime.
- The value must not contain special characters that would cause Elasticsearch mapping issues.
- Check: `FROM traces-generic.otel-default | STATS count = COUNT(*) BY resource.attributes.service.name`.

---

## `forceFlush` not sending all data [force-flush]

- `forceFlush()` returns a Promise. Await it before navigating:
  ```js
  await sdk.forceFlush();
  window.location.href = '/next-page';
  ```
- Lifecycle handlers call `forceFlush` automatically on `visibilitychange:hidden` and `pagehide`. If the user kills the tab directly (force quit), data may be lost.

---

## Get in touch [get-in-touch]

If the troubleshooting steps above don't resolve your issue, reach the team through:

- [Elastic discuss forum](https://discuss.elastic.co/tags/c/observability/apm/58/rum)
- [GitHub Issues — EDOT Browser](https://github.com/elastic/elastic-otel-rum-js/issues/new) — for SDK-specific bugs, configuration questions, or feature requests
- [GitHub Issues — OTel JS](https://github.com/open-telemetry/opentelemetry-js/issues/new) or [JS contrib](https://github.com/open-telemetry/opentelemetry-js-contrib/issues/new) — for upstream instrumentation bugs

## Next steps [next-steps]

- Refer to [Known limitations](supported-technologies.md#known-limitations) for what is not yet supported.
- Refer to [Configuration](configuration.md) for all config options including replay, privacy, and network settings.
- Refer to [SDK Data Reference](../../../../packages/opentelemetry-browser/SDK-DATA-REFERENCE.md) for index names, field schemas, and ES|QL queries to verify data is arriving.
