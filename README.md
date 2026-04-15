# Elastic Distribution of OpenTelemetry Browser (EDOT Browser)

This repository contains [`@elastic/opentelemetry-browser`](./packages/opentelemetry-browser), the Elastic Distribution of OpenTelemetry for web browsers.

## What this is

EDOT Browser is a production-ready browser observability SDK built on top of the OpenTelemetry JavaScript SDK. It provides two entry points:

| Entry point | Description |
|---|---|
| `startBrowserSdk(cfg)` | Base SDK — automatic traces (page load, fetch, XHR, clicks, long tasks), metrics, and logs |
| `startBrowserSdkWithReplay(cfg)` | Full RUM SDK — adds session replay (rrweb), console capture, SPA route tracking, user identity, custom actions/metrics, and web vitals |

All telemetry is exported via OTLP to an EDOT Collector or Elastic Cloud managed endpoint, and lands in Elasticsearch where it can be explored in Kibana.

## Packages

| npm Package | Description |
|---|---|
| [`@elastic/opentelemetry-browser`](./packages/opentelemetry-browser/) | EDOT Browser SDK |

## Quick start

### Script tag (CDN / pre-built bundle)

```html
<script src="elastic-otel-browser-rum.min.js"></script>
<script>
  const sdk = startBrowserSdkWithReplay({
    serviceName: 'my-web-app',
    otlpEndpoint: 'https://telemetry.example.com',   // your reverse proxy
    replay: { samplingRate: 100 },
  });
</script>
```

### npm package

```bash
npm install @elastic/opentelemetry-browser
```

```js
import { startBrowserSdkWithReplay } from '@elastic/opentelemetry-browser';

const sdk = startBrowserSdkWithReplay({
  serviceName: 'my-web-app',
  otlpEndpoint: 'https://telemetry.example.com',
  serviceVersion: '1.0.0',
  replay: {
    samplingRate: 10,        // record 10% of sessions
    errorSamplingRate: 100,  // record 100% of sessions that have errors
    privacy: {
      maskAllInputs: true,   // default: mask all form inputs
    },
  },
});

// Identify users
sdk.setUser({ id: 'usr_123', email: 'alice@example.com', name: 'Alice' });

// Custom business events
sdk.addAction('cart.add_item', { 'product.id': 'p4', 'product.price': 34.99 });

// Custom metrics
sdk.incrementCounter('orders.placed');
```

## What data is collected

| Signal | Index | Examples |
|---|---|---|
| Traces | `traces-generic.otel-default` | Page load, HTTP calls, clicks, SPA navigations, custom actions |
| Web Vitals | `logs-generic.otel-default` | LCP, FCP, CLS, INP, TTFB |
| JS Exceptions | `logs-generic.otel-default` | Uncaught errors, unhandled rejections |
| Console logs | `logs-generic.otel-default` | `console.error`, `console.warn` |
| Session Replay | `logs-rum.replay-default` | Full DOM recording via rrweb |
| Custom Metrics | `metrics-generic.otel-default` | Application counters, histograms |

For full field schemas and ES|QL queries, refer to [SDK-DATA-REFERENCE.md](./packages/opentelemetry-browser/SDK-DATA-REFERENCE.md).

## Demo app

A full demo environment is included in [`demo/`](./demo/). It runs an ElasticShop e-commerce app instrumented end-to-end with EDOT Browser (frontend) and EDOT Node.js SDKs (backend services).

```bash
cd demo
cp .env.example .env   # add your ES_HOST and ES_KEY
docker compose up -d
open http://localhost:3000   # ElasticShop
open http://localhost:3003   # Session replay player
```

See [demo/MANUAL-TESTING-GUIDE.md](./demo/MANUAL-TESTING-GUIDE.md) for scenario-based testing instructions.

## Documentation

| Document | Description |
|---|---|
| [packages/opentelemetry-browser/CONFIGURATION.md](./packages/opentelemetry-browser/CONFIGURATION.md) | All `startBrowserSdkWithReplay` config options and public API |
| [packages/opentelemetry-browser/SDK-DATA-REFERENCE.md](./packages/opentelemetry-browser/SDK-DATA-REFERENCE.md) | Every signal, index, field schema, and 20 ES|QL queries |
| [packages/opentelemetry-browser/TEST-RESULTS.md](./packages/opentelemetry-browser/TEST-RESULTS.md) | Full smoke test results across all browsers |
| [packages/opentelemetry-browser/TESTING.md](./packages/opentelemetry-browser/TESTING.md) | How to run and write tests |
| [docs/reference/edot-browser/](./docs/reference/edot-browser/) | Setup, configuration, telemetry, supported technologies, troubleshooting |
| [docs/rum-with-replay.md](./docs/rum-with-replay.md) | Architecture and module design guide |
| [infra.md](./infra.md) | EDOT Collector config, ES index template, Docker Compose setup |
| [demo/MANUAL-TESTING-GUIDE.md](./demo/MANUAL-TESTING-GUIDE.md) | 11 end-to-end testing scenarios |

## Development

```bash
# Install dependencies for all packages
npm run ci-all          # runs npm ci in each package

# Build
cd packages/opentelemetry-browser
npm run build           # base SDK bundles
npm run build:rum       # RUM-with-replay bundle (unminified)
npm run build:rum:min   # RUM-with-replay bundle (minified)

# Test
npm run test:unit       # unit tests
npm run test:smoke      # browser smoke tests (requires build first)
npm run test:bundle     # bundler compatibility tests

# Lint
npm run lint            # from repo root
npm run lint:fix        # auto-fix
```

See [CLAUDE.md](./CLAUDE.md) for full build, test, and contribution commands.

## Infrastructure

Refer to [infra.md](./infra.md) for:
- Full EDOT Collector `otel-collector.yml` with replay routing
- Elasticsearch index template for `logs-rum.replay-default`
- Docker Compose service reference and port map

## License

Apache 2.0 — see [LICENSE](./LICENSE).
