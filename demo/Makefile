# ElasticShop Demo — Makefile

.PHONY: build up down logs rum-build help

help:
	@echo "Usage:"
	@echo "  make build    — build RUM bundle + Docker images"
	@echo "  make up       — start all services (requires .env)"
	@echo "  make down     — stop and remove containers"
	@echo "  make logs     — tail all service logs"
	@echo "  make rum-build — rebuild RUM bundle only"

rum-build:
	@echo "Building RUM bundle…"
	cd ../packages/opentelemetry-browser && npm run build:rum:min
	cp ../packages/opentelemetry-browser/build/elastic-otel-browser-rum.min.js \
	   frontend/public/elastic-otel-browser-rum.min.js
	@echo "RUM bundle copied to frontend/public/"

build: rum-build
	docker compose build

up:
	@test -f .env || (echo "ERROR: .env file missing. Copy .env.example → .env and fill values." && exit 1)
	docker compose up -d
	@echo ""
	@echo "Services running:"
	@echo "  Frontend (shop):  http://localhost:3000"
	@echo "  Replay Player:    http://localhost:3003"
	@echo "  Catalog API:      http://localhost:3001"
	@echo "  Orders API:       http://localhost:3002"
	@echo "  OTLP Collector:   localhost:4321 (browser endpoint)"

down:
	docker compose down

logs:
	docker compose logs -f
