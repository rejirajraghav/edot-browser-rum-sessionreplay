/*
 * Copyright Elasticsearch B.V. and contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {test, expect} from '@playwright/test';
import {createCollector} from './test-utils.js';

test('OTLP /v1/* requests are not traced (buildIgnoreUrlsMatcher)', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // forceFlush triggers actual /v1/traces, /v1/logs, /v1/metrics requests.
    // These should NOT generate their own fetch spans.
    await page.evaluate(() => globalThis.edotBrowser.forceFlush());
    const spans = await collector.getSpans({flush: false});

    // No span should have a url.full pointing at /v1/ endpoints
    const otlpSpans = spans.filter((s) => {
        const url = String(s.attributes?.['url.full'] ?? s.attributes?.['http.url'] ?? '');
        return url.includes('/v1/traces') ||
               url.includes('/v1/logs') ||
               url.includes('/v1/metrics');
    });
    expect(otlpSpans.length).toBe(0);
});

test('fetch to non-OTLP same-origin path IS traced', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // /api is same origin, not /v1/ — should produce a fetch span
    await page.click('#btn-fetch');
    // Wait for OTel's 300ms span-end setTimeout (OBSERVER_WAIT_TIME_MS) + margin
    await page.waitForTimeout(600);
    const spans = await collector.getSpans({flush: true});

    // Filter by the fetch instrumentation scope — resource.load spans (INTERNAL) from
    // startResourceTimingObserver also carry url.full=/api but use a different scope.
    const fetchSpan = spans.find((s) =>
        s.scope?.name === '@opentelemetry/instrumentation-fetch' &&
        (s.attributes?.['url.full'] ?? s.attributes?.['http.url'] ?? '').includes('/api')
    );
    expect(fetchSpan).toBeTruthy();
    expect(fetchSpan.kind).toBe('SPAN_KIND_CLIENT');
});

test('span-enrichment: every span has page.url and page.url.path from PageContextSpanProcessor', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    // addAction uses PageContextSpanProcessor (via globalAttrs) AND directly sets page.url
    await page.evaluate(() => window.__rumSdk.addAction('enrichment-check', {}));
    const spans = await collector.getSpans({flush: true});

    const actionSpan = spans.find((s) => s.name === 'enrichment-check');
    expect(actionSpan).toBeTruthy();
    expect(actionSpan.attributes?.['page.url']).toContain('localhost:3099');
    expect(actionSpan.attributes?.['page.url.path']).toBeTruthy();
});

test('ignoreUrls: custom pattern suppresses span for matched URL', async ({page}) => {
    const collector = createCollector(page);
    // ignoreUrls includes /ignored-path → clicking btn-ignored should NOT produce a span
    const cfg = encodeURIComponent(JSON.stringify({ignoreUrls: ['/ignored-path']}));
    await page.goto(`/fixtures/use-rum-configurable.html?cfg=${cfg}`);

    await page.click('#btn-ignored');
    await page.waitForTimeout(600);
    const spans = await collector.getSpans({flush: true});

    const ignoredSpan = spans.find((s) =>
        s.scope?.name === '@opentelemetry/instrumentation-fetch' &&
        String(s.attributes?.['url.full'] ?? s.attributes?.['http.url'] ?? '').includes('/ignored-path')
    );
    expect(ignoredSpan).toBeUndefined();
});

test('ignoreUrls: unmatched URL is still traced', async ({page}) => {
    const collector = createCollector(page);
    // ignoreUrls blocks /ignored-path but NOT /api
    const cfg = encodeURIComponent(JSON.stringify({ignoreUrls: ['/ignored-path']}));
    await page.goto(`/fixtures/use-rum-configurable.html?cfg=${cfg}`);

    await page.click('#btn-fetch');  // fetches /api
    await page.waitForTimeout(600);
    const spans = await collector.getSpans({flush: true});

    const apiSpan = spans.find((s) =>
        s.scope?.name === '@opentelemetry/instrumentation-fetch' &&
        String(s.attributes?.['url.full'] ?? s.attributes?.['http.url'] ?? '').includes('/api')
    );
    expect(apiSpan).toBeTruthy();
    expect(apiSpan.kind).toBe('SPAN_KIND_CLIENT');
});

test('tracePropagationTargets: same-origin (default) — traceparent header injected for same-origin fetch', async ({page}) => {
    const capturedHeaders = {};
    // Intercept /api to capture headers
    await page.route('**/api', async (route, req) => {
        Object.assign(capturedHeaders, req.headers());
        await route.fulfill({status: 200, body: 'ok'});
    });

    await page.goto('/fixtures/use-rum-configurable.html');
    await page.click('#btn-fetch');
    await page.waitForTimeout(600);

    // Same-origin fetch should always have traceparent injected (OTel default)
    expect(capturedHeaders['traceparent']).toBeDefined();
    expect(capturedHeaders['traceparent']).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/);
});

test('tracePropagationTargets: empty array (default) — cross-origin fetch does NOT get traceparent', async ({page}) => {
    const capturedHeaders = {};
    // Intercept a cross-origin URL to capture headers
    await page.route('https://www.example.com/**', async (route, req) => {
        Object.assign(capturedHeaders, req.headers());
        await route.fulfill({status: 200, body: 'ok'});
    });

    // Default config: tracePropagationTargets not set → same-origin only
    await page.goto('/fixtures/use-rum-configurable.html');
    await page.evaluate(() => fetch('https://www.example.com/test'));
    await page.waitForTimeout(400);

    // Cross-origin requests should NOT receive traceparent by default
    expect(capturedHeaders['traceparent']).toBeUndefined();
});

test('tracePropagationTargets: explicit cross-origin target — traceparent propagated to matched domain', async ({page}) => {
    const capturedHeaders = {};
    await page.route('https://www.example.com/**', async (route, req) => {
        Object.assign(capturedHeaders, req.headers());
        await route.fulfill({status: 200, body: 'ok'});
    });

    // Explicitly allow example.com for trace propagation
    const cfg = encodeURIComponent(JSON.stringify({
        tracePropagationTargets: ['www.example.com'],
    }));
    await page.goto(`/fixtures/use-rum-configurable.html?cfg=${cfg}`);
    await page.evaluate(() => fetch('https://www.example.com/test'));
    await page.waitForTimeout(400);

    // Cross-origin to the allowed target should have traceparent
    expect(capturedHeaders['traceparent']).toBeDefined();
    expect(capturedHeaders['traceparent']).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/);
});

test('setGlobalAttributes merges into all subsequent action spans', async ({page}) => {
    const collector = createCollector(page);
    await page.goto('/fixtures/use-rum.html');

    await page.evaluate(() => {
        window.__rumSdk.setGlobalAttributes({'app.feature': 'checkout', 'app.version': '3'});
        window.__rumSdk.addAction('global-attrs-check', {});
    });

    const spans = await collector.getSpans({flush: true});
    const actionSpan = spans.find((s) => s.name === 'global-attrs-check');
    expect(actionSpan).toBeTruthy();
    expect(actionSpan.attributes?.['app.feature']).toBe('checkout');
    expect(actionSpan.attributes?.['app.version']).toBe('3');
});
