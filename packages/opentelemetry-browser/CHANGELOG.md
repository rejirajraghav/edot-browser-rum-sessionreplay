# @elastic/opentelemetry-browser Changelog

## Unreleased

### Added
- `persistSession` config option — opt-in cookie-based session storage that survives tab close (`false` by default; requires cookie consent declaration when enabled)
- `shutdown()` method on the SDK return object — stops all recording, flushes providers, cleans up listeners, closes `BroadcastChannel`
- `crypto.randomUUID()` fallback for non-secure HTTP contexts (falls back to `Math.random`-based UUID v4)

### Changed
- rrweb dependency updated from `2.0.0-alpha.20` to `1.1.3` (stable) — bundle size reduced from 364 KB to **244 KB** minified
- `replay.privacy.maskAllText` now maps to `maskTextSelector: '*'` internally for rrweb v1 compatibility (behaviour unchanged)
- Extended PII redaction in `advancedNetworkCapture` — now also redacts email addresses, US phone numbers, US SSNs, and Bearer/Basic auth tokens in request/response bodies

### Fixed
- Event listeners (`visibilitychange`, `error`, `unhandledrejection`, `popstate`, `hashchange`) are now properly removed when `stopReplay()`, `stopRouteTracking()`, or `shutdown()` are called
- `_active` guard in `replay.js` now set only after `rrweb.record()` succeeds — prevents SDK being permanently locked after a failed init
- `forceFlush()` failures in lifecycle handlers now logged via `diag.warn` instead of silently swallowed
- Token bucket and replay buffer cleared on `stopReplay()` — prevents stale state on SDK restart
- Instrument caches reset on `initMetricsApi()` re-call
- `BroadcastChannel` properly closed on `shutdown()`

---

The changelog / release notes have been moved to "docs/release-notes/":

- [release notes](https://github.com/elastic/elastic-otel-browser/blob/main/docs/release-notes/index.md)
- [breaking changes](https://github.com/elastic/elastic-otel-browser/blob/main/docs/release-notes/breaking-changes.md)
