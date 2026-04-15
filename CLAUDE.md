# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Overview

**EDOT Browser** (`@elastic/opentelemetry-browser`) — an Elastic Distribution of OpenTelemetry for web browsers. Single primary package in a loosely coupled monorepo layout (no npm workspaces; `scripts/oneach.sh` iterates packages manually).

## What you are building
A production browser observability SDK extending `packages/opentelemetry-browser`.
New entry point: `startBrowserSdkWithReplay(cfg)`. Adds session replay, session
identity, SPA routing, console capture, user identity, and reliability on top of
the existing `startBrowserSdk()` without touching any existing file.

. Core Setup, Identity, and Privacy
Session Management: Implement a cookie-based session manager. Generate a unique rum.sessionId. Sessions expire after 4 hours or 30 minutes of inactivity.

User Identity Tracking: Expose an API setUserId(id, email, username). When called, this must update the OTel Resource attributes (enduser.id, enduser.email, enduser.name) so all subsequent Traces, Logs, and Metrics are tagged with the user.

Privacy & Consent Mode: Implement a browser_consent_mode. If cookies_enabled is false, fallback to sessionStorage or memory. Do not start recording telemetry until an explicit consent.grant() API is called if the strict privacy mode is enabled.

OTel Resource Setup: Attach the following to all telemetry: service.name, app.version, browser context (browser.user_agent, location.href), and the rum.sessionId.

Advanced Sampling Strategies
Implement a robust sampling engine before data reaches the OTel Batch Processors:

Trace Sampling: Implement a configurable sampling_rate (e.g., 10%). Drop traces outside this sample.

Session Replay Sampling: Implement two distinct replay sampling rates:

session_replay.sampling_rate: Base rate for capturing normal sessions (e.g., 10%).

session_replay.error_sampling_rate: Override rate (e.g., 100%). If an error occurs in the browser, immediately trigger a retrospective replay capture, bypassing the base sampling rate.

Distributed Tracing & Network Payload Capture
Initialize a WebTracerProvider and instrument fetch and XMLHttpRequest.

Distributed Tracing Headers: Inject W3C traceparent and tracestate headers into outgoing requests. Include an allowed_origins config to prevent injecting headers into third-party APIs.

Network Deny List: Implement an ajax.deny_list (e.g., ["bam.nr-data.net", "analytics.google.com"]). Do not generate spans for these URLs.

Advanced Payload Capture: Implement an ajax.capture_payloads toggle. If enabled, read the HTTP Request and Response bodies and attach them as span attributes (http.request.body, http.response.body). Note: Automatically redact credit cards and passwords before attaching.

WebSockets & Socket.io: Patch WebSocket to emit producer/consumer spans on send and onmessage. Track bytes sent/received.

Error Tracking & Console Logging (Logs Pipeline)
Initialize a LoggerProvider using OTLPLogExporter.

Console Wrapping: Intercept console.log, console.info, console.warn, console.error, and console.debug. Forward these as OTel LogRecords. Apply a rate limit to prevent flooding.

Global Exceptions: Listen to window.onerror and window.unhandledrejection.

Stack Trace Parsing: Implement a stack-trace parser (similar to Sentry's logic) to break down error stacks into readable attributes (filename, line number, column, function name). Send as OTel Spans with the exception event attached.

React Error Boundaries: Expose a utility to wrap React's componentDidCatch to capture React component stacks.

Metrics, Web Vitals & Browser Performance
Initialize a MeterProvider using OTLPMetricExporter.

Core Web Vitals: Map Google's web-vitals library metrics (LCP, FCP, CLS, INP, TTFB) to OTel Histogram instruments.

Navigation & Resource Timings: Capture DNS lookup, TCP connection, TLS handshake, and DOM Interactive timings using the Performance API.

Long Tasks: Use PerformanceObserver to capture longtask entries (tasks blocking the main thread for >50ms). Emit them as OTel Spans.

MicroFrontend (MFE) Support: Allow child applications (if running in iframes or MFE containers) to register and pass their load timings up to the parent tracer.

User Interactions & Soft Navigations (SPA)
Click & Input Tracking: Use @opentelemetry/instrumentation-user-interaction to track clicks and form submissions.

Soft Navigations: Hook into the History API (pushState, replaceState, popstate) and hash changes. Emit a routeChange span to track SPA page transitions, calculating the time it takes for the new DOM to settle.

Session Replay Engine (rrweb via Logs)
Integrate rrweb and pack the output into OTel LogRecords (log.type = "rrweb.event"). Implement the following strict configurations:

Masking & Privacy: Default mask_all_inputs: true. Support a mask_text_selector: '*' to mask all text on the screen by default. Support block_selector to entirely drop specific DOM nodes from the recording .

Asset Inlining: Support configurations for collect_fonts: true, inline_images: false, and inline_stylesheet: true to ensure replays render correctly even if the application is behind a VPN or firewall.

Chunking: Buffer rrweb mutations and export them in chunks via the BatchLogRecordProcessor to prevent blocking the main thread or causing large network payloads.

Lifecycle & Resiliency
Page Hide / Unload: Listen to visibilitychange (when document.hidden === true) and pagehide. Force a final .forceFlush() of the Trace, Log, and Metric processors so telemetry is not lost when the user closes the tab.

Backoff & Retry: Ensure the OTLP exporters handle 429 Too Many Requests by respecting the Retry-After header.

--- it should be an extnestion of the current @elastic/opentelemetry-browser`
--- it should be otel native
--- it should production grade and light weight
--- total lines of codes should be less than  7500
--- if you need an implementation reference, you can checlk the HyperDX.js file, and newrelic.js only for reference, no code copying. 
--- my implementation approach is similar to HyperDX.js, the rum script should send the data to EDOT collector 
--- once rum scrip is ready, you need to setup an EDOT collector, with port 4321, elastic endpoint and api key is shared in the env file,
--- you to build a custom ecommerce portal with front end and back services (minium 2 services in docker), front end app should be instrumeneted with newly cterated rum agent, and back services should instrumeneted with resopective EDOT SDK, 
--- in this app, you should be able to generate scenraio to test all the rum use cases we are builidng, eg: pii blocking, usename capture, js error, console error, network relates capture tec 
--- i should be able to metric, logs, traces, and session data in the elastic cluster
--- you need to build a player as well, -- a proxy should be setup for the seamless flow, -- in the palyer app, i need two page, page 1- all session details, with session id, use, start time, end time, etc, and play icon, when i click play button, it should open the player in the next page, this page alos contain all the information related to that session, including pages navigation, traces, errors,(both front end back end) - on the palyer pane, errors should be highlightes as red color
--- Use all the installed elastic skills for any specific requirments
---


Some of the rules

@import .claude/rules/constraints.md
@import .claude/rules/style.md
@import .claude/rules/modules.md
@import .claude/rules/config.md
@import .claude/rules/data-contract.md
@import .claude/rules/infra.md
@import .claude/rules/tests.md

## Commands

All commands below are run from the **package directory** (`packages/opentelemetry-browser/`) unless noted.

### Build
```bash
npm run build            # Full build: clean → inject version → IIFE bundle → minified bundle
npm run build:iife       # esbuild unminified bundle only
npm run build:min        # esbuild minified bundle only
npm run gen:types        # Regenerate TypeScript declarations via tsc
```

### Test
```bash
npm run test:unit                                  # All unit tests (Node.js --test)
node --test test/unit/detector.spec.js             # Single unit test file

npm run test:smoke                                 # All Playwright smoke tests (requires build first)
npx playwright test test/smoke/instr-document-load.spec.js  # Single smoke test

npm run test:bundle                                # Bundle compatibility tests (webpack4, webpack5, rollup)
```

> Smoke tests require a prior `npm run build` and copy of `build/*` into `test/smoke/assets/`.

### Lint
```bash
# From repo root:
npm run lint             # All checks: eslint, prettier, licenses, version, type declarations
npm run lint:eslint
npm run lint:prettier
npm run lint:fix         # Auto-fix eslint + prettier issues

# From package dir:
npm run lint:version     # Verify lib/version.js matches package.json version
npm run lint:types       # tsc compile check on generated declarations
```

### Install all packages
```bash
# From repo root:
npm run ci-all           # npm ci in every package (uses scripts/oneach.sh)
```

## The current Architecture - this needs to be modified for additional features

### Source layout (`packages/opentelemetry-browser/lib/`)

| File | Role |
|------|------|
| `index.js` | Package entry point — re-exports `startBrowserSdk` |
| `bundle.js` | esbuild entry point for IIFE bundle |
| `sdk.js` | Core SDK init — wires together providers, exporters, and instrumentations |
| `detector.js` | Resource detection: browser brands, platform, user agent parsing |
| `context.js` | `AsyncApisContextManager` — patches `setTimeout`, Promise, XHR, fetch to propagate OTel context across async boundaries (only for timers ≤50ms) |
| `semconv.js` | Browser-specific semantic convention attribute name constants |
| `logging.js` | Diagnostic logger configuration |
| `version.js` | `EDOT_VERSION` constant (injected at build time via `build:version` script) |

### Signal flow

`startBrowserSdk()` → creates trace/metric/log providers → attaches OTLP HTTP exporters → registers instrumentations (document-load, fetch, XHR, long-task, user-interaction, web-exception, web-vitals, browser-instrumentation) → installs `AsyncApisContextManager`. This should be modified to included additional data and session recording - 

### Build outputs (`build/`)
- `elastic-otel-browser.js` — IIFE bundle with source map
- `elastic-otel-browser.min.js` — minified IIFE with source map
- `types/*.d.ts` — TypeScript declarations (generated from JSDoc via tsc)

### Test layers
1. **Unit** (`test/unit/*.spec.js`) — Node.js `--test`, no browser, tests individual modules
2. **Smoke** (`test/smoke/*.spec.js`) — Playwright, spins up a local server (`test/smoke/server.js` on port 3000), exercises full instrumentation in real browsers
3. **Bundle** (`test/bundle/{webpack4,webpack5,rollup}`) — verifies the package can be consumed by each bundler

## Code Conventions

- Source is **plain JavaScript with JSDoc** — no TypeScript source files. TypeScript declarations are generated artifacts.
- All source files require an **Apache 2.0 license header** (enforced by `yet-another-license-header` eslint plugin).
- ESLint uses `baseline-js` rules — restrict to widely-available browser APIs only.
- Prettier: 80-char width, 4-space indent, single quotes, trailing commas (ES5).

## Release Process (summary)

1. Bump version in `packages/opentelemetry-browser/package.json`
2. Run `npm install` in that dir to update lock file
3. Add release notes under `docs/release-notes/`
4. Merge PR, then push a `vx.y.z` tag on `main` — GitHub Actions handles npm publish with provenance

See `RELEASING.md` for the full checklist.
