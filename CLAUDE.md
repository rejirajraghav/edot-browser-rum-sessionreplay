# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Overview

**EDOT Browser RUM SDK** (`@elastic/opentelemetry-browser`) — an Elastic Distribution of
OpenTelemetry for web browsers, extended with full session replay, user identity, SPA
routing, console capture, advanced network capture, and error tracking.

GitHub: https://github.com/rejirajraghav/edot-browser-rum-sessionreplay
Sister project (Kibana plugin): `../kibana-rum-plugin`

---

## Current Status — COMPLETE (as of April 2026)

All planned features are implemented and production-ready. Do **not** re-implement
anything listed below — it already exists. Read the relevant `lib/` file before
making any change.

### What is built

| Module | File | Status |
|--------|------|--------|
| Core SDK (base) | `lib/sdk.js` | ✅ Frozen — do not modify |
| Session replay (rrweb 1.1.3) | `lib/replay.js` | ✅ Complete |
| Session management | `lib/session.js` | ✅ Complete (cookie + sessionStorage) |
| User identity | `lib/user.js` | ✅ Complete |
| SPA route tracking | `lib/route-tracker.js` | ✅ Complete |
| Console capture | `lib/console-capture.js` | ✅ Complete |
| Page context span processor | `lib/span-enrichment.js` | ✅ Complete |
| Lifecycle handlers | `lib/lifecycle.js` | ✅ Complete |
| Actions / recordException | `lib/actions.js` | ✅ Complete |
| Error utils + breadcrumbs | `lib/error-utils.js` | ✅ Complete |
| Metrics API | `lib/metrics-api.js` | ✅ Complete |
| Network config (ignore/propagation) | `lib/network-config.js` | ✅ Complete |
| Advanced network capture + PII redaction | `lib/network-advanced.js` | ✅ Complete |
| Main entry point | `lib/sdk-with-replay.js` | ✅ Complete |
| IIFE bundle entry | `lib/bundle-with-replay.js` | ✅ Complete |
| Ecommerce demo (Docker) | `demo/` | ✅ Running |
| Session player UI | `demo/player/` | ✅ Running |

### Key implementation decisions (do not reverse without good reason)

- **rrweb `1.1.3` (stable)** — locked. Do not upgrade to v2 alpha. Bundle: 244 KB minified.
- **One LogRecord per rrweb event** — no chunking. BatchLogRecordProcessor silently drops
  large payloads; direct OTLP transport is used for FullSnapshot events.
- **`maskAllText` → `maskTextSelector: '*'`** — rrweb v1 doesn't support `maskAllText` option.
- **`persistSession: false` default** — opt-in cookie session. Requires cookie consent
  declaration when enabled. Default uses `sessionStorage`.
- **PII redaction covers**: credit cards, passwords/secrets, emails, US phones, US SSNs,
  Bearer/Basic auth tokens in request/response bodies.
- **Frozen files** — never modify: `sdk.js`, `context.js`, `detector.js`, `logging.js`,
  `semconv.js`, `bundle.js`, `index.js`, `version.js`

---

## Public API (`startBrowserSdkWithReplay`)

Entry point: `lib/sdk-with-replay.js`
Bundle: `build/elastic-otel-browser-rum.min.js`

```js
const sdk = startBrowserSdkWithReplay({
    serviceName: 'my-app',
    otlpEndpoint: 'http://localhost:4318',
    replay: { samplingRate: 100, errorSamplingRate: 100 },
    persistSession: false,           // opt-in cookie session
    advancedNetworkCapture: false,   // capture req/resp bodies
    kibanaUrl: null,                 // enables getSessionUrl()
});

// Returns:
sdk.sessionId          // current session UUID
sdk.setUser({id, email, name})
sdk.getUser()
sdk.clearUser()
sdk.addAction(name, attrs)
sdk.recordException(error, attrs)
sdk.addRelease(name, version)
sdk.setGlobalAttributes(attrs)
sdk.getGlobalAttributes()
sdk.pauseReplay()
sdk.resumeReplay()
sdk.setErrorHandler(fn)
sdk.addBreadcrumb(category, message, data)
sdk.getBreadcrumbs()
sdk.attachToErrorBoundary(ErrorBoundaryClass)
sdk.recordMetric(name, value, attrs)
sdk.incrementCounter(name, attrs)
sdk.measure(name, {start, end, attrs})
sdk.wrapLogger(obj, methodName, {level, attrs})
sdk.getSessionUrl(fromMs, toMs)   // Kibana Discover URL if kibanaUrl set
sdk.forceFlush()                  // returns Promise
sdk.shutdown()                    // stops all recording, flushes, cleans up
```

---

## Elasticsearch Indices

| Signal | Index |
|--------|-------|
| Replay (rrweb events) | `logs-rum.replay-default` |
| Traces | `traces-generic.otel-default` |
| Logs / console | `logs-generic.otel-default` |
| Metrics | `metrics-generic.otel-default` |

Replay events are routed in the EDOT Collector by instrumentation scope name:
```yaml
statement: route() where instrumentation_scope.name == "elastic-rrweb"
```

---

## Demo Stack (`demo/`)

Five Docker services managed via `docker-compose.yml`:

| Service | Port | Description |
|---------|------|-------------|
| `frontend` | 3000 | Ecommerce UI instrumented with RUM SDK |
| `catalog-service` | 3001 | Node.js backend (EDOT Node SDK) |
| `orders-service` | 3002 | Node.js backend (EDOT Node SDK) |
| `otel-collector` | 4318 / 4321 | EDOT Collector — routes to Elastic Cloud |
| `player` | 3003 | Session list + rrweb replay player |

```bash
# From demo/
docker compose up -d          # start all services
docker compose down           # stop
docker compose build --no-cache  # rebuild after code changes
make logs                     # tail all service logs
```

The demo frontend exercises: PII blocking, user capture, JS errors, console errors,
network capture, SPA navigation, session replay, and Web Vitals.

Credentials are in `demo/.env` — **never commit this file**.

---

## Local Dev Stack (Elasticsearch + Kibana)

For session replay testing, a local Elasticsearch container and a locally-cloned Kibana
dev server are used. **Do not recreate these — they already exist with data.**

### Elasticsearch (Docker)

Container name: `elasticsearch-local` — image `9.4.0`, data persisted in Docker volume.

```bash
docker start elasticsearch-local      # start (keeps existing data)
docker stop elasticsearch-local       # stop
curl http://localhost:9200/_cluster/health   # verify (expect green/yellow)
```

### Kibana (local dev server)

Full Kibana source at `../kibana-rum-plugin/kibana/` (v9.5.0).
The RUM session replay plugin is installed there.
Kibana requires **Node.js v24.14.1** but v24.15.0 also works with the env var below.
Node binary location: `/opt/homebrew/Cellar/node@24/24.15.0/bin/node`

```bash
cd /Users/rajirajnoonhiyil/Documents/MyArea/sessionReplay-Updated/kibana-rum-plugin/kibana
UNSAFE_DISABLE_NODE_VERSION_VALIDATION=true \
  /opt/homebrew/Cellar/node@24/24.15.0/bin/node scripts/kibana --dev \
  > /tmp/kibana-dev.log 2>&1 &
```

Kibana starts with a random basepath in dev mode — check the log for the URL:
```bash
grep "basepath proxy server running" /tmp/kibana-dev.log
# Example output: basepath proxy server running at http://localhost:5601/meu
```

Access Kibana at `http://localhost:5601/<basepath>` (basepath changes each restart).

**`node_modules` are already installed** — do not run `yarn install` again.

---

## What Is NOT Yet Built (future work)

| Feature | Priority | Notes |
|---------|----------|-------|
| WebSocket tracing | Medium | Patch `WebSocket.send` / `onmessage` to emit spans |
| GDPR consent gate | Low | `browser_consent_mode` — delay all telemetry until `consent.grant()` |
| OTLP backoff/retry on 429 | Low | OTel SDK handles basic retry; custom Retry-After not implemented |
| MicroFrontend (MFE) iframe timings | Low | Not implemented |
| Stack trace line/col parsing | Low | OTel `recordException` covers basics; Sentry-style parsing not done |

---

## Commands

All commands below are run from the **package directory** (`packages/opentelemetry-browser/`) unless noted.

### Build
```bash
npm run build            # Full build (base SDK): clean → version → IIFE → minified
npm run build:rum        # RUM bundle (with replay): elastic-otel-browser-rum.js
npm run build:rum:min    # RUM bundle minified: elastic-otel-browser-rum.min.js
npm run build:iife       # Base IIFE unminified
npm run build:min        # Base IIFE minified
npm run gen:types        # Regenerate TypeScript declarations
```

### Test
```bash
npm run test:unit                                  # All unit tests (Node.js --test)
node --test test/unit/detector.spec.js             # Single unit test file

npm run test:smoke                                 # All Playwright smoke tests (build first)
npx playwright test test/smoke/replay.spec.js      # Single smoke test

npm run test:bundle                                # Bundle compat (webpack4, webpack5, rollup)
```

Smoke tests: 196 total across Chromium / Firefox / Mobile Chrome / Google Chrome.
9 expected Firefox skips (synthetics guard — `navigator.webdriver === true` in Firefox).

### Lint
```bash
# From repo root:
npm run lint             # eslint + prettier + licenses + version + types
npm run lint:fix         # Auto-fix eslint + prettier issues
```

---

## Source Layout (`packages/opentelemetry-browser/lib/`)

| File | Role | Editable? |
|------|------|-----------|
| `index.js` | Package entry — re-exports `startBrowserSdk` | ❌ Frozen |
| `bundle.js` | esbuild entry for base IIFE | ❌ Frozen |
| `bundle-with-replay.js` | esbuild entry for RUM IIFE | ✅ |
| `sdk.js` | Core SDK — providers, exporters, instrumentations | ❌ Frozen |
| `sdk-with-replay.js` | RUM entry point — wires all modules | ✅ |
| `session.js` | Session ID, cookie/sessionStorage, rotation, BroadcastChannel | ✅ |
| `user.js` | User identity (id/email/name), persisted to sessionStorage | ✅ |
| `replay.js` | rrweb recording, sampling, token bucket throttle, emit | ✅ |
| `route-tracker.js` | SPA navigation spans (pushState/replaceState/popstate) | ✅ |
| `console-capture.js` | Console wrapping → OTel LogRecords + `wrapLogger` | ✅ |
| `span-enrichment.js` | `PageContextSpanProcessor` + `setGlobalAttributes` | ✅ |
| `lifecycle.js` | `visibilitychange` + `pagehide` → `forceFlush` | ✅ |
| `actions.js` | `addAction`, `recordException`, `addRelease` | ✅ |
| `error-utils.js` | Breadcrumbs, error handler, `attachToErrorBoundary` | ✅ |
| `metrics-api.js` | `recordMetric`, `incrementCounter`, `measure`, resource timing | ✅ |
| `network-config.js` | `ignoreUrls` matcher, `tracePropagationTargets` matcher | ✅ |
| `network-advanced.js` | Fetch/XHR body capture, PII redaction, Server-Timing | ✅ |
| `detector.js` | Browser resource detection | ❌ Frozen |
| `context.js` | AsyncApisContextManager | ❌ Frozen |
| `semconv.js` | Browser semantic convention constants | ❌ Frozen |
| `logging.js` | Diagnostic logger config | ❌ Frozen |
| `version.js` | `EDOT_VERSION` constant | ❌ Frozen |

---

## Code Conventions

- **Plain JavaScript with JSDoc** — no TypeScript source. Declarations are generated artifacts.
- **Apache 2.0 license header** required on every new file (enforced by eslint).
- **ESLint `baseline-js`** — restrict to widely-available browser APIs only.
- **Prettier**: 80-char width, 4-space indent, single quotes, trailing commas (ES5).
- **`diag` from `@opentelemetry/api` only** — never raw `console.*` in lib code.
- **Module-level `let`/`const` state** — no classes unless OTel interface requires one.
- **One boolean guard at module top** to prevent double-init (e.g. `_active`, `_sdkWithReplayStarted`).

---

## Rules

@import .claude/rules/constraints.md
@import .claude/rules/style.md
@import .claude/rules/modules.md
@import .claude/rules/config.md
@import .claude/rules/data-contract.md
@import .claude/rules/tests.md
