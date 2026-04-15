# Config — `startBrowserSdkWithReplay(cfg)`

Extends the base `startBrowserSdk` config shape with camelCase keys.
No env-var prefixes. One `replay` object groups all replay options.

```js
startBrowserSdkWithReplay({
    // ── inherited from base SDK ──────────────────────────────────
    serviceName:        'my-app',          // required
    otlpEndpoint:       'http://…:4318',   // required
    serviceVersion:     '1.0.0',
    logLevel:           'warn',
    sampleRate:         1,
    resourceAttributes: {},
    exportHeaders:      {},
    instrumentations:   {},

    // ── new top-level keys ───────────────────────────────────────
    kibanaUrl:          null,   // enables getSessionUrl() on return object

    // ── replay (all optional, sensible defaults) ─────────────────
    replay: {
        samplingRate:      100,   // % of sessions to record
        errorSamplingRate: 100,   // % to activate if error fires
        privacy: {
            maskAllInputs:    true,
            maskAllText:      false,
            maskTextSelector: undefined,  // CSS selector
            blockSelector:    undefined,  // CSS selector
            blockClass:       'rum-block',
            ignoreClass:      'rum-ignore',
            maskInputOptions: undefined,  // {password:true, email:true}
            maskInputFn:      undefined,  // (text, element) => string
        },
        quality: {
            inlineStylesheet: true,
            collectFonts:     false,
            slimDOM:          true,
            packEvents:       false,
            recordCanvas:     false,
        },
    },

    // ── network ──────────────────────────────────────────────────
    ignoreUrls:              [],    // string|RegExp — suppress tracing
    tracePropagationTargets: [],    // string|RegExp — add trace headers
    advancedNetworkCapture:  false, // capture req/resp bodies (opt-in)
})
```

`resolveConfig(cfg)` in `sdk-with-replay.js` deep-merges this with defaults.
All keys are optional. Minimum required: `serviceName` + `otlpEndpoint`.

## Build scripts — add to `package.json`
```json
"build:rum":     "esbuild ./lib/bundle-with-replay.js --bundle --conditions=esnext,module --sourcemap --platform=browser --target=es2022 --outfile=build/elastic-otel-browser-rum.js",
"build:rum:min": "esbuild ./lib/bundle-with-replay.js --bundle --conditions=esnext,module --minify --sourcemap --platform=browser --target=es2022 --outfile=build/elastic-otel-browser-rum.min.js"
```
No `--external:rrweb`.
