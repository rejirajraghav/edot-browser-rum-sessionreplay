# EDOT Browser SDK — Complete Data Reference

This document covers every signal the SDK emits, where it lands in Elasticsearch,
the exact field schema, and ready-to-run ES|QL queries.

---

## Table of Contents

1. [Signal Overview](#1-signal-overview)
2. [Common Resource Attributes](#2-common-resource-attributes)
3. [Traces](#3-traces)
   - 3.1 [Page Load — `documentLoad`](#31-page-load--documentload)
   - 3.2 [Resource Fetch — `resourceFetch` / `documentFetch`](#32-resource-fetch--resourcefetch--documentfetch)
   - 3.3 [HTTP Outbound — `GET` / `POST`](#33-http-outbound--get--post)
   - 3.4 [User Click — `click`](#34-user-click--click)
   - 3.5 [SPA Route Change — `navigation.route_change`](#35-spa-route-change--navigationroute_change)
   - 3.6 [Long Task — `longtask`](#36-long-task--longtask)
   - 3.7 [Resource Load — `resource.load`](#37-resource-load--resourceload)
   - 3.8 [Custom Action — `addAction()`](#38-custom-action--addaction)
   - 3.9 [Page View — `page.view`](#39-page-view--pageview)
   - 3.10 [JS Error / Exception — `exception`](#310-js-error--exception--exception)
4. [Logs](#4-logs)
   - 4.1 [Web Vitals](#41-web-vitals)
   - 4.2 [JS Exceptions (window.onerror / unhandledrejection)](#42-js-exceptions-windowonerror--unhandledrejection)
   - 4.3 [Console Capture](#43-console-capture)
   - 4.4 [Navigation Events (document-load scope)](#44-navigation-events-document-load-scope)
5. [Session Replay](#5-session-replay)
6. [Metrics](#6-metrics)
7. [Index Reference](#7-index-reference)
8. [ES|QL Query Cookbook](#8-esql-query-cookbook)

---

## 1. Signal Overview

| Signal Type | Elasticsearch Index | OTel Scope (producer) | Volume |
|---|---|---|---|
| Traces (all span types) | `traces-generic.otel-default` | varies per instrumentation | medium |
| Web Vitals | `logs-generic.otel-default` | `@opentelemetry/instrumentation-web-vitals` | low (5 per page load) |
| JS Exceptions | `logs-generic.otel-default` | `@opentelemetry/instrumentation-web-exception` | on-demand |
| Console Logs | `logs-generic.otel-default` | `elastic.rum.console` | on-demand |
| Navigation Events | `logs-generic.otel-default` | `@opentelemetry/instrumentation-document-load` | low |
| Session Replay | `logs-rum.replay-default` | `elastic-rrweb` | high |
| Custom Metrics | `metrics-generic.otel-default` | `elastic.rum` | low |

> **Routing note:** The EDOT Collector routes replay events by instrumentation scope name
> (`instrumentation_scope.name == "elastic-rrweb"`) to the dedicated `logs-rum.replay-default`
> pipeline. All other signals flow through the standard `logs-generic` / `traces-generic` pipelines.

---

## 2. Common Resource Attributes

Every document — trace, log, metric, or replay — carries these resource attributes on the
`resource.attributes` object. They are set once at SDK init and attached to all signals.

| Field | Example Value | Description |
|---|---|---|
| `resource.attributes.service.name` | `"elasticshop-frontend"` | Set via `serviceName` config |
| `resource.attributes.service.version` | `"2.0.0"` | Set via `serviceVersion` config |
| `resource.attributes.rum.sessionId` | `"3437f1fc-6b61-432b-960c-6ccef912e466"` | UUID generated/persisted in `sessionStorage` |
| `resource.attributes.session.id` | same as `rum.sessionId` | Duplicate — both fields are always set |
| `resource.attributes.browser.name` | `"Chrome"` | Detected from User-Agent |
| `resource.attributes.browser.version` | `"147.0.0.0"` | Major.minor.patch |
| `resource.attributes.browser.brands` | `["Google Chrome 147", ...]` | User-Agent Client Hints brands array |
| `resource.attributes.browser.language` | `"en-US"` | `navigator.language` |
| `resource.attributes.browser.mobile` | `false` | `navigator.userAgentData.mobile` |
| `resource.attributes.browser.platform` | `"macOS"` | UA platform string |
| `resource.attributes.browser.user_agent` | `"Mozilla/5.0 ..."` | Full UA string |
| `resource.attributes.url.full` | `"http://localhost:3000/orders"` | `window.location.href` at emit time |
| `resource.attributes.user_agent.original` | `"Mozilla/5.0 ..."` | Same as `browser.user_agent` |
| `resource.attributes.process.runtime.name` | `"browser"` | Always `"browser"` |
| `resource.attributes.telemetry.sdk.name` | `"opentelemetry"` | |
| `resource.attributes.telemetry.sdk.language` | `"webjs"` | |
| `resource.attributes.telemetry.sdk.version` | `"2.6.0"` | OTel JS SDK version |
| `resource.attributes.telemetry.distro.name` | `"elastic"` | Always `"elastic"` |
| `resource.attributes.telemetry.distro.version` | `"0.1.0"` | EDOT Browser SDK version |
| `resource.attributes.agent.name` | `"opentelemetry/webjs/elastic"` | |
| `resource.attributes.agent.version` | `"0.1.0"` | |
| `resource.attributes.user.id` | `"usr_123"` | Set only after `sdk.setUser()` is called |
| `resource.attributes.user.email` | `"alice@example.com"` | Set only after `sdk.setUser()` is called |
| `resource.attributes.user.name` | `"Alice"` | Set only after `sdk.setUser()` is called |

---

## 3. Traces

**Index:** `traces-generic.otel-default`

All trace documents share these top-level fields alongside the resource attributes above:

| Top-level Field | Type | Description |
|---|---|---|
| `@timestamp` | date | Span end time (ISO 8601) |
| `name` | keyword | Span name (see subsections) |
| `kind` | keyword | `"Internal"`, `"Client"`, `"Server"` |
| `duration` | long | Duration in **nanoseconds** |
| `trace_id` | keyword | 32-hex W3C trace ID |
| `span_id` | keyword | 16-hex span ID |
| `scope.name` | keyword | OTel instrumentation scope |
| `scope.version` | keyword | Instrumentation library version |

---

### 3.1 Page Load — `documentLoad`

**Scope:** `@opentelemetry/instrumentation-document-load`
**Trigger:** Every full page load (not SPA navigation)

| Attribute | Example | Notes |
|---|---|---|
| `attributes.http.url` | `"http://localhost:3000/"` | Full page URL |
| `attributes.http.user_agent` | `"Mozilla/5.0 ..."` | |
| `attributes.transaction.type` | `"request"` | APM back-compat field |
| `attributes.transaction.name` | `"documentLoad"` | |
| `attributes.transaction.duration.us` | `898300` | Duration in microseconds |
| `attributes.event.outcome` | `"success"` | |
| `duration` | `898300000` | In nanoseconds |

---

### 3.2 Resource Fetch — `resourceFetch` / `documentFetch`

**Scope:** `@opentelemetry/instrumentation-document-load`
**Trigger:** Each static asset (script, stylesheet, image) and the initial HTML fetch

| Attribute | Example | Notes |
|---|---|---|
| `attributes.http.url` | `"http://localhost:3000/app.js"` | Asset URL |
| `attributes.http.response_content_length` | `45321` | Bytes |
| `attributes.http.response.status_code` | `200` | |
| `attributes.link.traceId` | — | Parent documentLoad trace ID |
| `duration` | nanoseconds | Timing from PerformanceResourceTiming |

---

### 3.3 HTTP Outbound — `GET` / `POST`

**Scope:** `@opentelemetry/instrumentation-fetch` or `@opentelemetry/instrumentation-xml-http-request`
**Trigger:** Every `fetch()` or `XMLHttpRequest` call not on the deny list

| Attribute | Example | Notes |
|---|---|---|
| `attributes.http.request.method` | `"GET"` | |
| `attributes.url.full` | `"http://localhost:3002/api/products"` | Full request URL |
| `attributes.http.response.status_code` | `200` | |
| `attributes.server.address` | `"localhost"` | Hostname |
| `attributes.server.port` | `3002` | |
| `attributes.span.type` | `"external"` | APM back-compat |
| `attributes.span.subtype` | `"http"` | APM back-compat |
| `attributes.service.target.name` | `"localhost:3002"` | |
| `attributes.span.destination.service.resource` | `"localhost:3002"` | |
| `kind` | `"Client"` | |
| `duration` | nanoseconds | Round-trip time |

> **Distributed tracing:** If the request URL matches `tracePropagationTargets`, the SDK
> injects `traceparent` and `tracestate` W3C headers so the backend span links back to this
> client span with the same `trace_id`.

---

### 3.4 User Click — `click`

**Scope:** `@opentelemetry/instrumentation-user-interaction`
**Trigger:** Any user click on the page

| Attribute | Example | Notes |
|---|---|---|
| `attributes.event_type` | `"click"` | |
| `attributes.http.url` | `"http://localhost:3000/products"` | Page where click occurred |
| `attributes.target_element` | `"BUTTON"` | Tag name of clicked element |
| `attributes.target_xpath` | `"//*[@id='products-grid']/..."` | XPath to element |
| `attributes.transaction.type` | `"request"` | |
| `duration` | `0` | Zero-duration marker span |

---

### 3.5 SPA Route Change — `navigation.route_change`

**Scope:** `elastic.rum`
**Trigger:** `history.pushState`, `history.replaceState`, `popstate`, `hashchange`

| Attribute | Example | Notes |
|---|---|---|
| `attributes.navigation.type` | `"pushState"` | One of `pushState`, `replaceState`, `popstate`, `hashchange` |
| `attributes.page.url` | `"http://localhost:3000/cart"` | URL **after** navigation |
| `attributes.page.url.path` | `"/cart"` | Pathname only |
| `attributes.navigation.previous_url` | `"http://localhost:3000/products"` | URL **before** navigation |
| `duration` | `0` | Zero-duration marker |

---

### 3.6 Long Task — `longtask`

**Scope:** `@opentelemetry/instrumentation-long-task`
**Trigger:** Main-thread task blocking > 50 ms (via `PerformanceObserver`)

| Attribute | Example | Notes |
|---|---|---|
| `attributes.longtask.duration` | `405` | Duration in milliseconds |
| `attributes.longtask.name` | `"self"` | Task attribution name |
| `attributes.longtask.entry_type` | `"longtask"` | |
| `attributes.longtask.attribution.container_type` | `"window"` | |
| `attributes.longtask.attribution.name` | `"unknown"` | |
| `duration` | nanoseconds | Same as `longtask.duration * 1_000_000` |

---

### 3.7 Resource Load — `resource.load`

**Scope:** `elastic.rum.resources`
**Trigger:** Each entry from `PerformanceObserver` type `"resource"` (post-load assets)

| Attribute | Example | Notes |
|---|---|---|
| `attributes.url.full` | `"http://localhost:3000/style.css"` | Resource URL |
| `attributes.http.response_content_length` | `12400` | Bytes transferred |
| `attributes.resource.duration.ms` | `23` | Milliseconds |
| `attributes.resource.initiator_type` | `"link"` | `link`, `script`, `img`, `fetch`, etc. |
| `duration` | `0` | Zero-duration marker |

---

### 3.8 Custom Action — `addAction()`

**Scope:** `elastic.rum.actions`
**Trigger:** Application calls `sdk.addAction(name, attrs)`

| Attribute | Example | Notes |
|---|---|---|
| `name` | `"cart.add_item"` | The name passed to `addAction()` |
| `attributes.session.id` | `"3437f1fc-..."` | Session UUID |
| `attributes.page.url` | `"http://localhost:3000/products"` | Current URL |
| `attributes.page.url.path` | `"/products"` | |
| `attributes.*` | `{"product.id":"p4","product.price":34.99}` | All attrs passed by the caller |
| `duration` | `0` | Zero-duration marker |

**Common actions emitted by the demo app:**

| Action Name | Key Custom Attributes |
|---|---|
| `page.view` | `page.name`, `page.url` |
| `cart.add_item` | `product.id`, `product.name`, `product.price` |
| `order.placed` | `order.id`, `order.total`, `order.item_count` |
| `product.view` | `product.id`, `product.name`, `product.category` |
| `product.search` | `search.query`, `search.results`, `search.category_filter` |
| `product.filter` | `filter.category`, `filter.results` |
| `user.login` | `user.method` |
| `user.logout` | — |

---

### 3.9 Page View — `page.view`

**Scope:** `elastic.rum.actions`
**Trigger:** Emitted on every SPA route arrival (pushState + popstate + hashchange)

| Attribute | Example | Notes |
|---|---|---|
| `attributes.page.name` | `"checkout"` | Route-level label |
| `attributes.page.url` | `"http://localhost:3000/checkout"` | |
| `attributes.page.url.path` | `"/checkout"` | |
| `attributes.session.id` | UUID | |

---

### 3.10 JS Error / Exception — `exception`

**Scope:** `elastic.rum.actions`
**Trigger:** Application calls `sdk.recordException(error, attrs)` or `attachToErrorBoundary`

| Attribute | Example | Notes |
|---|---|---|
| `attributes.exception.type` | `"TypeError"` | `error.name` |
| `attributes.exception.message` | `"Cannot read..."` | `error.message` |
| `attributes.exception.stacktrace` | `"TypeError: ...\n  at ..."` | Parsed stack |
| `attributes.breadcrumbs` | JSON string array | Last 50 breadcrumbs before the error |
| `attributes.session.id` | UUID | |
| `attributes.page.url` | URL | Current page |
| `attributes.event.outcome` | `"failure"` | |
| `attributes.*` | any | Extra attrs passed by caller |

---

## 4. Logs

**Index:** `logs-generic.otel-default`

All log documents share these top-level fields:

| Field | Type | Description |
|---|---|---|
| `@timestamp` | date | Emit time |
| `severity_number` | integer | OTel severity: 5=DEBUG, 9=INFO, 13=WARN, 17=ERROR |
| `severity_text` | keyword | `"DEBUG"`, `"INFO"`, `"WARN"`, `"ERROR"` |
| `body.text` | text | Log message body |
| `event_name` | keyword | Set for structured events (e.g. `"browser.web_vital"`, `"exception"`) |
| `scope.name` | keyword | OTel instrumentation scope |

---

### 4.1 Web Vitals

**Scope:** `@opentelemetry/instrumentation-web-vitals`
**Trigger:** Automatically, once per page load, for each of LCP, FCP, CLS, INP, TTFB

| Attribute | Example | Notes |
|---|---|---|
| `event_name` | `"browser.web_vital"` | Always this value |
| `attributes.browser.web_vital.name` | `"lcp"` | One of: `lcp`, `fcp`, `cls`, `inp`, `ttfb` |
| `attributes.browser.web_vital.value` | `256.0` | Raw metric value (ms for timing, unitless for CLS) |
| `attributes.browser.web_vital.delta` | `256.0` | Change since last update |
| `attributes.browser.web_vital.rating` | `"good"` | `good`, `needs-improvement`, `poor` |
| `attributes.browser.web_vital.id` | `"v5-1776175702170-..."` | Unique ID for deduplication |
| `attributes.browser.web_vital.navigation_type` | `"navigate"` | `navigate`, `reload`, `back-forward` |
| `severity_number` | `9` | INFO |

**Thresholds (Google web.dev):**

| Vital | Good | Needs Improvement | Poor |
|---|---|---|---|
| LCP | < 2500 ms | 2500–4000 ms | > 4000 ms |
| FCP | < 1800 ms | 1800–3000 ms | > 3000 ms |
| CLS | < 0.1 | 0.1–0.25 | > 0.25 |
| INP | < 200 ms | 200–500 ms | > 500 ms |
| TTFB | < 800 ms | 800–1800 ms | > 1800 ms |

---

### 4.2 JS Exceptions (window.onerror / unhandledrejection)

**Scope:** `@opentelemetry/instrumentation-web-exception`
**Trigger:** Uncaught JS errors and unhandled Promise rejections

| Attribute | Example | Notes |
|---|---|---|
| `event_name` | `"exception"` | |
| `attributes.exception.type` | `"Error"` | Error constructor name |
| `attributes.exception.message` | `"Unhandled rejection test"` | |
| `attributes.exception.stacktrace` | `"Error: ...\n  at ..."` | Full stack string |
| `severity_number` | `17` | ERROR |

---

### 4.3 Console Capture

**Scope:** `elastic.rum.console`
**Trigger:** `console.error()` or `console.warn()` calls (configurable via `cfg.levels`)

| Attribute | Example | Notes |
|---|---|---|
| `body.text` | `"Payment failed: invalid card"` | Original log message |
| `attributes.log.level` | `"warn"` | Lowercase level name |
| `attributes.page.url` | URL | Current page |
| `attributes.page.url.path` | Pathname | |
| `severity_number` | `13` (WARN) or `17` (ERROR) | Mapped from console level |
| `severity_text` | `"WARN"` or `"ERROR"` | |

**Severity mapping:**

| `console.*` | `severity_number` | `severity_text` |
|---|---|---|
| `console.debug` | `5` | `DEBUG` |
| `console.info` | `9` | `INFO` |
| `console.warn` | `13` | `WARN` |
| `console.error` | `17` | `ERROR` |

---

### 4.4 Navigation Events (document-load scope)

**Scope:** `@opentelemetry/instrumentation-document-load`
**Trigger:** Performance timing events during page load

These are timing marks (First Paint, First Contentful Paint pre-vitals) attached as log
events to the document-load timeline. They have `scope.name == "@opentelemetry/instrumentation-document-load"`
and contain navigation performance attributes.

---

## 5. Session Replay

**Index:** `logs-rum.replay-default`
**Scope:** `elastic-rrweb`

Each rrweb DOM mutation is serialised into one or more OTel log records. Large events are
split into chunks; small events are one record each.

### 5.1 Schema

| Field | Type | Example | Notes |
|---|---|---|---|
| `attributes.rr-web.event` | long | `5` | Monotonic counter — primary sort key |
| `attributes.rr-web.offset` | long | `5` | Same as `rr-web.event` |
| `attributes.rr-web.chunk` | short | `1` | 1-based chunk index |
| `attributes.rr-web.total-chunks` | short | `1` | Total chunks for this event |
| `attributes.rrweb.type` | byte | `3` | rrweb EventType |
| `attributes.rrweb.packed` | byte | `0` | `1` = msgpack encoded, `0` = raw JSON |
| `attributes.rum.sessionId` | keyword | UUID | Session identifier |
| `attributes.session.id` | keyword | UUID | Same as `rum.sessionId` |
| `attributes.http.url` | keyword | URL | Page URL at emit time |
| `attributes.page.url` | keyword | URL | Same |
| `attributes.page.url.path` | keyword | `"/cart"` | Pathname only |
| `attributes.user.id` | keyword | `"usr_123"` | Only when `setUser()` called |
| `attributes.user.email` | keyword | | Only when `setUser()` called |
| `attributes.user.name` | keyword | | Only when `setUser()` called |
| `body.text` | text | JSON string | `JSON.stringify(rrwebEvent)` or msgpack string |

### 5.2 rrweb EventType values

| `rrweb.type` | Name | Description |
|---|---|---|
| `0` | DomContentLoaded | DOM ready |
| `1` | Load | Page load complete |
| `2` | FullSnapshot | Full DOM capture (on start, tab re-focus) |
| `3` | IncrementalSnapshot | DOM mutation, mouse move, scroll, input |
| `4` | Meta | Page metadata (width, height, href) |
| `5` | Custom | User-defined events |
| `99` | Startup Marker | Internal SDK diagnostic (replay started) |

### 5.3 Sampling behaviour

- **Base rate:** `replay.samplingRate` (default 100%) — set at SDK start; `_live = Math.random() * 100 < samplingRate`
- **Error override:** If `_live = false` and an error fires, `_live` is set to `true` and buffered events are flushed retrospectively (`replay.errorSamplingRate`)
- **Synthetics guard:** Recording never starts if `navigator.webdriver` or `globalThis.syntheticsRunId` is detected

---

## 6. Metrics

**Index:** `metrics-generic.otel-default`
**Scope:** `elastic.rum`

Custom metrics emitted by the application via the SDK's metrics API (`incrementCounter`,
`recordMetric`, `measure`). Note: web vitals are **logs**, not metrics (see §4.1).

### 6.1 Schema

| Field | Type | Example | Notes |
|---|---|---|---|
| `@timestamp` | date | | End of aggregation window |
| `start_timestamp` | date | | Start of aggregation window |
| `metrics.<name>` | double | `1.0` | Metric value, flat map under `metrics.*` |
| `_metric_names_hash` | keyword | `"d26d1676..."` | Internal ES metric grouping hash |
| `scope.name` | keyword | `"elastic.rum"` | |
| `resource.attributes.*` | | | Same common attrs as traces |

### 6.2 Custom metrics emitted by demo app

| Metric Name | Instrument | Description |
|---|---|---|
| `metrics.orders.placed` | UpDownCounter | Incremented on every order placement |

---

## 7. Index Reference

| Index Pattern | Signal Type | Retention | Notes |
|---|---|---|---|
| `traces-generic.otel-default` | All trace spans | Default ILM | Standard OTel traces mapping |
| `logs-generic.otel-default` | Web vitals, exceptions, console, nav events | Default ILM | |
| `logs-rum.replay-default` | Session replay (rrweb events) | Default ILM | Routed by collector scope `elastic-rrweb` |
| `metrics-generic.otel-default` | Custom metrics (UpDownCounter, Histogram) | Default ILM | Web vitals NOT here — they're in logs |

### EDOT Collector routing rule (from `otel-collector.yml`)

```yaml
# Replay events routed by instrumentation scope name
connectors:
  router/rum:
    table:
      - statement: route() where instrumentation_scope.name == "elastic-rrweb"
        pipelines: [logs/replay]
    default_pipelines: [logs/general]
```

---

## 8. ES|QL Query Cookbook

All queries target a 24-hour window for `elasticshop-frontend`. Adjust the `WHERE` clauses
as needed.

---

### 8.1 Active sessions in the last hour

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 1 HOUR
  AND `resource.attributes.service.name` == "elasticshop-frontend"
| STATS session_count = COUNT_DISTINCT(`resource.attributes.rum.sessionId`)
```

---

### 8.2 All span types and counts

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
| STATS count = COUNT(*) BY name
| SORT count DESC
```

---

### 8.3 Slowest HTTP calls (p95 latency)

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND `scope.name` == "@opentelemetry/instrumentation-fetch"
| EVAL duration_ms = duration / 1000000
| STATS
    p50 = PERCENTILE(duration_ms, 50),
    p95 = PERCENTILE(duration_ms, 95),
    p99 = PERCENTILE(duration_ms, 99),
    calls = COUNT(*)
    BY `attributes.url.full`
| SORT p95 DESC
| LIMIT 20
```

---

### 8.4 SPA page navigation funnel

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND name == "page.view"
| STATS visits = COUNT(*) BY `attributes.page.url.path`
| SORT visits DESC
```

---

### 8.5 Error rate by page

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
| EVAL is_error = CASE(`attributes.event.outcome` == "failure", 1, 0)
| STATS
    total = COUNT(*),
    errors = SUM(is_error)
    BY `attributes.page.url.path`
| EVAL error_rate_pct = ROUND(errors * 100.0 / total, 2)
| WHERE total > 5
| SORT error_rate_pct DESC
```

---

### 8.6 Web Vitals percentiles across all sessions

```esql
FROM logs-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND `scope.name` == "@opentelemetry/instrumentation-web-vitals"
| STATS
    p50 = PERCENTILE(`attributes.browser.web_vital.value`, 50),
    p75 = PERCENTILE(`attributes.browser.web_vital.value`, 75),
    p95 = PERCENTILE(`attributes.browser.web_vital.value`, 95),
    samples = COUNT(*)
    BY `attributes.browser.web_vital.name`
| SORT `attributes.browser.web_vital.name`
```

---

### 8.7 Web Vitals rating distribution (good / needs-improvement / poor)

```esql
FROM logs-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND `scope.name` == "@opentelemetry/instrumentation-web-vitals"
| STATS count = COUNT(*) BY `attributes.browser.web_vital.name`, `attributes.browser.web_vital.rating`
| SORT `attributes.browser.web_vital.name`, count DESC
```

---

### 8.8 JS errors — top exception messages

```esql
FROM logs-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND `scope.name` == "@opentelemetry/instrumentation-web-exception"
| STATS count = COUNT(*) BY `attributes.exception.message`, `attributes.exception.type`
| SORT count DESC
| LIMIT 20
```

---

### 8.9 Console errors and warnings per page

```esql
FROM logs-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `scope.name` == "elastic.rum.console"
  AND severity_number >= 13
| STATS count = COUNT(*) BY `attributes.page.url.path`, severity_text
| SORT count DESC
```

---

### 8.10 Long tasks — sessions with jank

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND name == "longtask"
| EVAL duration_ms = `attributes.longtask.duration`
| STATS
    total_longtasks = COUNT(*),
    max_block_ms = MAX(duration_ms),
    avg_block_ms = ROUND(AVG(duration_ms), 1)
    BY `resource.attributes.rum.sessionId`
| WHERE total_longtasks > 2
| SORT max_block_ms DESC
| LIMIT 25
```

---

### 8.11 Session replay — events per session

```esql
FROM logs-rum.replay-default
| WHERE @timestamp >= NOW() - 24 HOURS
| STATS
    event_count = COUNT(*),
    first_event = MIN(@timestamp),
    last_event  = MAX(@timestamp)
    BY `attributes.rum.sessionId`
| EVAL duration_min = ROUND(DATE_DIFF("minute", first_event, last_event), 1)
| SORT event_count DESC
| LIMIT 25
```

---

### 8.12 Sessions with replay AND errors (correlated)

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND name == "exception"
| STATS error_count = COUNT(*) BY session_id = `resource.attributes.rum.sessionId`
| WHERE error_count > 0
```
> Then use the returned `session_id` values to query `logs-rum.replay-default`
> for the replay events of those sessions.

---

### 8.13 User journey — full activity for a single session

```esql
FROM traces-generic.otel-default
| WHERE `resource.attributes.rum.sessionId` == "<SESSION-UUID>"
| KEEP @timestamp, name, `attributes.page.url.path`, duration, `attributes.event.outcome`
| SORT @timestamp ASC
```

---

### 8.14 Distributed trace — link browser span to backend span

```esql
FROM traces-generic.otel-default
| WHERE trace_id == "<TRACE-ID>"
| KEEP @timestamp, name, `resource.attributes.service.name`, span_id, duration, `attributes.event.outcome`
| SORT @timestamp ASC
```

---

### 8.15 Custom actions — order funnel

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND name IN ("page.view", "cart.add_item", "order.placed")
| STATS count = COUNT(*) BY name
| SORT count DESC
```

---

### 8.16 Orders placed (custom metric)

```esql
FROM metrics-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
| STATS total_orders = SUM(`metrics.orders.placed`)
```

---

### 8.17 User identity — sessions by logged-in user

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND `resource.attributes.user.id` IS NOT NULL
| STATS
    session_count = COUNT_DISTINCT(`resource.attributes.rum.sessionId`),
    span_count = COUNT(*)
    BY `resource.attributes.user.id`, `resource.attributes.user.name`
| SORT session_count DESC
```

---

### 8.18 Browser breakdown

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 7 DAYS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND name == "documentLoad"
| STATS sessions = COUNT_DISTINCT(`resource.attributes.rum.sessionId`)
    BY browser = `resource.attributes.browser.name`,
       version = `resource.attributes.browser.version`
| SORT sessions DESC
```

---

### 8.19 Slowest resource loads (images, scripts)

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 24 HOURS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND name == "resource.load"
| STATS
    avg_ms = ROUND(AVG(`attributes.resource.duration.ms`), 1),
    p95_ms = PERCENTILE(`attributes.resource.duration.ms`, 95),
    hits   = COUNT(*)
    BY `attributes.url.full`, `attributes.resource.initiator_type`
| WHERE hits > 3
| SORT p95_ms DESC
| LIMIT 20
```

---

### 8.20 Mobile vs desktop sessions

```esql
FROM traces-generic.otel-default
| WHERE @timestamp >= NOW() - 7 DAYS
  AND `resource.attributes.service.name` == "elasticshop-frontend"
  AND name == "documentLoad"
| EVAL device = CASE(`resource.attributes.browser.mobile` == true, "mobile", "desktop")
| STATS sessions = COUNT_DISTINCT(`resource.attributes.rum.sessionId`) BY device
```
