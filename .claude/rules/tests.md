# Smoke tests — `test/smoke/`

Match existing spec style exactly. Use `createCollector` from `test-utils.js`.
Use `<!-- EDOT_PLACEHOLDER (DO NOT REMOVE)-->` in HTML fixtures.
Load `elastic-otel-browser-rum.min.js` via the existing server injection.

## `fixtures/use-rum.html`
Calls `startBrowserSdkWithReplay` with `replay: {samplingRate: 100}`.
Buttons: trigger click, `console.error('test')`, `fetch('/api')`,
`history.pushState({}, '', '/new-page')`.

## Specs

| File | Assert |
|------|--------|
| `session-id.spec.js` | `session.id` present on resource attrs of traces, metrics, replay logs; same UUID across all three |
| `replay.spec.js` | After click + forceFlush, a POST to `/v1/logs` contains scope `elastic-rrweb` with all required attributes |
| `console-capture.spec.js` | `console.error('test')` produces log record with `severityNumber: 17` and body containing `'test'` |
| `route-tracking.spec.js` | `history.pushState` produces span `navigation.route_change` with `page.url.path: '/new-page'` |
| `user.spec.js` | After `sdk.setUser({id:'u1'})` a fetch span has `user.id: 'u1'` |
