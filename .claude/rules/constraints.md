# Constraints

- Frozen files — never modify: `sdk.js`, `context.js`, `detector.js`,
  `logging.js`, `semconv.js`, `bundle.js`, `index.js`, `version.js`
- `rrweb` is bundled internally — `import {record, pack} from 'rrweb'`
  Add `"rrweb": "^2.0.0"` to `package.json` dependencies.
  No `--external:rrweb`. No `globalThis.rrweb`. One script tag for users.
- No new npm deps beyond `rrweb` and existing `@opentelemetry/*` packages
- ES modules only. JSDoc types only. No TypeScript.
- All new `lib/` files combined: ≤ 6000 lines
- `startBrowserSdk()` must be called unchanged internally
