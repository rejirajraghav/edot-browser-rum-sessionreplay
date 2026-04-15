# Infrastructure Setup

This document covers the infrastructure components required to run the EDOT Browser SDK stack end-to-end: the EDOT Collector, the Elasticsearch index template for session replay, and the demo Docker Compose environment.

---

## Components

```
Browser (EDOT Browser SDK)
    │
    │ OTLP/HTTP :4318 (or proxy on :4321 in demo)
    ▼
EDOT Collector
    ├── traces  → traces-generic.otel-default
    ├── metrics → metrics-generic.otel-default
    ├── logs    → logs-generic.otel-default
    └── replay  → logs-rum.replay-default   (routed by scope name)
```

---

## EDOT Collector configuration

The collector listens on port 4320 (internal) / 4321 (exposed in demo). It routes signals to Elasticsearch using the OTel mapping mode.

### Key routing rule

Replay events are identified by `instrumentation_scope.name == "elastic-rrweb"` and routed to a dedicated pipeline. **Do not** route on attribute values (e.g. `rr-web.event`) — those fields are integers and `IsMatch()` requires a string.

### Full `otel-collector.yml`

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: "0.0.0.0:4320"
        cors:
          allowed_origins: ["*"]
          allowed_headers: ["*"]

processors:
  memory_limiter:
    check_interval: 1s
    limit_mib: 512
    spike_limit_mib: 128

  batch:
    send_batch_size: 1000
    timeout: 5s

  batch/metrics:
    send_batch_size: 0        # send all on timeout
    timeout: 30s

exporters:
  elasticsearch:
    endpoint: "${ES_ENDPOINT}"
    api_key: "${ES_API_KEY}"
    logs_index: "logs-generic.otel-default"
    mapping:
      mode: otel

  elasticsearch/replay:
    endpoint: "${ES_ENDPOINT}"
    api_key: "${ES_API_KEY}"
    logs_index: "logs-rum.replay-default"
    mapping:
      mode: otel

connectors:
  router/rum:
    table:
      - statement: route() where instrumentation_scope.name == "elastic-rrweb"
        pipelines: [logs/replay]
    default_pipelines: [logs/general]

service:
  pipelines:

    traces:
      receivers:  [otlp]
      processors: [memory_limiter, batch]
      exporters:  [elasticsearch]

    metrics:
      receivers:  [otlp]
      processors: [memory_limiter, batch/metrics]
      exporters:  [elasticsearch]

    logs/in:
      receivers:  [otlp]
      processors: [memory_limiter, batch]
      exporters:  [router/rum]

    logs/general:
      receivers:  [router/rum]
      processors: []
      exporters:  [elasticsearch]

    logs/replay:
      receivers:  [router/rum]
      processors: []
      exporters:  [elasticsearch/replay]
```

### Environment variables

| Variable | Description |
|---|---|
| `ES_ENDPOINT` | Full HTTPS URL of your Elasticsearch cluster, e.g. `https://my-cluster.es.io:443` |
| `ES_API_KEY` | Base64-encoded API key with write access to `traces-*`, `logs-*`, and `metrics-*` |

These are loaded from the demo `.env` file in `demo/.env`:

```env
ES_HOST=my-cluster.es.io:443
ES_KEY=<base64-encoded-api-key>
```

---

## Elasticsearch index template for session replay

The `logs-rum.replay-default` index requires explicit field mappings to ensure `rr-web.event` is stored as a long integer (for sorting) and session fields are keyword-typed.

### Apply the component template

```bash
curl -X PUT "https://${ES_HOST}/_component_template/rum-replay-mappings" \
  -H "Authorization: ApiKey ${ES_KEY}" \
  -H "Content-Type: application/json" \
  -d '{
    "template": {
      "settings": {
        "index.mode": "logsdb",
        "index.codec": "best_compression"
      },
      "mappings": {
        "properties": {
          "attributes": {
            "properties": {
              "rr-web": {
                "properties": {
                  "event":        { "type": "long" },
                  "offset":       { "type": "long" },
                  "chunk":        { "type": "short" },
                  "total-chunks": { "type": "short" }
                }
              },
              "rrweb": {
                "properties": {
                  "type":   { "type": "byte" },
                  "packed": { "type": "byte" }
                }
              },
              "rum": {
                "properties": {
                  "sessionId": { "type": "keyword" }
                }
              },
              "session": {
                "properties": {
                  "id": { "type": "keyword" }
                }
              },
              "page": {
                "properties": {
                  "url":      { "type": "keyword" },
                  "url_path": { "type": "keyword" }
                }
              },
              "user": {
                "properties": {
                  "id":    { "type": "keyword" },
                  "email": { "type": "keyword" },
                  "name":  { "type": "keyword" }
                }
              }
            }
          }
        }
      }
    }
  }'
```

### Apply the index template

```bash
curl -X PUT "https://${ES_HOST}/_index_template/rum-replay" \
  -H "Authorization: ApiKey ${ES_KEY}" \
  -H "Content-Type: application/json" \
  -d '{
    "index_patterns": ["logs-rum.replay-*"],
    "composed_of": ["rum-replay-mappings"],
    "priority": 200
  }'
```

---

## Demo Docker Compose environment

The demo stack is defined in `demo/docker-compose.yml`.

### Services

| Service | Port | Description |
|---|---|---|
| `frontend` | 3000 | ElasticShop React SPA instrumented with EDOT Browser RUM SDK |
| `catalog-service` | 3001 | Node.js product catalog API (EDOT Node.js SDK) |
| `orders-service` | 3002 | Node.js orders API (EDOT Node.js SDK) |
| `otel-collector` | 4321 → 4320 | EDOT Collector — receives OTLP, routes to ES |
| `player` | 3003 | Session replay player — queries ES, renders rrweb |

### Start the full stack

```bash
cd demo

# Create the env file (copy from template)
cp .env.example .env
# Edit .env with your ES_HOST and ES_KEY

# Start all services
docker compose up -d

# Check logs
docker compose logs -f otel-collector
```

### Rebuild after code changes

```bash
# Rebuild a specific service (e.g. after editing player/server.js)
docker compose build player && docker compose up -d player

# Rebuild everything
docker compose build && docker compose up -d
```

### Environment file (`demo/.env`)

```env
# Elasticsearch
ES_HOST=your-cluster.es.io:443
ES_KEY=your-base64-api-key

# Optional: Kibana base URL (enables getSessionUrl() in SDK)
KIBANA_URL=https://your-cluster.kb.io
```

> **Security:** Never commit the `.env` file. It contains your API key. The `.gitignore` excludes it by default.

---

## Data flow verification

After starting the stack, verify data flows correctly:

```bash
# 1. Check collector is receiving data
docker logs demo-otel-collector-1 2>&1 | grep -i "sent\|error" | tail -20

# 2. Check traces are arriving
curl -s "https://${ES_HOST}/traces-generic.otel-default/_count" \
  -H "Authorization: ApiKey ${ES_KEY}" | python3 -m json.tool

# 3. Check replay events are arriving in the right index
curl -s "https://${ES_HOST}/logs-rum.replay-default/_count" \
  -H "Authorization: ApiKey ${ES_KEY}" | python3 -m json.tool

# 4. Check web vitals are in logs (NOT metrics)
curl -s "https://${ES_HOST}/logs-generic.otel-default/_count?q=scope.name:@opentelemetry/instrumentation-web-vitals" \
  -H "Authorization: ApiKey ${ES_KEY}" | python3 -m json.tool
```

---

## Port reference

| Port | Service | Protocol |
|---|---|---|
| 3000 | Frontend (ElasticShop) | HTTP |
| 3001 | Catalog service API | HTTP |
| 3002 | Orders service API | HTTP |
| 3003 | Session replay player | HTTP |
| 4320 | EDOT Collector (internal) | OTLP/HTTP |
| 4321 | EDOT Collector (host-exposed) | OTLP/HTTP |
